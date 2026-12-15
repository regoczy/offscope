/**
 * `offscope hook`: the entry point of the Claude Code plugin's hooks (docs/spec.md, "hook"). It
 * reads the hook input on stdin and never breaks a session: input it does not act on, a repository
 * without a log, and any internal failure end silently with exit 0. The one exit 2 is deliberate:
 * an edit that left the log with errors, reported to Claude on stderr.
 */
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';
import { checkLog } from '../core/check';
import type { CheckResult } from '../core/check';
import { latestDate } from '../core/dates';
import {
  HOOK_LIST_LIMIT,
  cliCommand,
  looksLikeOffscopeLog,
  noticeKey,
  packageVersion,
  parseHookInput,
  relatedNotice,
  sessionStartText,
} from '../core/hook';
import type { HookInput, NoticeEntry } from '../core/hook';
import { matchFiles } from '../core/match';
import { LOG_FILE_NAME } from '../core/model';
import type { LogFile } from '../core/model';
import { errorCount } from '../core/text';
import { directoryNames, exactCaseExists, fileSystemSpelling, findLogFile } from '../io/discover';
import { decodeUtf8, readLogFile } from '../io/files';
import { readBaseVersion } from '../io/git';
import { fileKey, preparePrivateDirectory, userDirectory } from '../io/userdir';
import { describeCounts } from '../render/text';
import { VERSION } from '../version';
import { formatDiagnostic } from './check';
import type { CommandContext } from './context';
import { displayPath, queryPath } from './paths';

/** Notice records older than this are removed when a session starts. */
const RECORD_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export async function hook(ctx: CommandContext): Promise<number> {
  try {
    const bytes = await ctx.readStdin();
    if (bytes === null) return 0;
    const decoded = decodeUtf8(bytes);
    if (decoded.encoding !== null) return 0;
    const input = parseHookInput(decoded.text);
    if (input === null || !isAbsolute(input.cwd)) return 0;
    if (input.event === 'SessionStart') {
      sessionStart(ctx, input);
      return 0;
    }
    return await postToolUse(ctx, input);
  } catch {
    // A hook must never break the session; nothing useful can be said here.
    return 0;
  }
}

interface FoundLog {
  file: string;
  text: string;
}

/** The nearest offscope log from `dir`, as the CLI finds it, if it looks like one. */
function nearestLog(dir: string): FoundLog | null {
  const found = findLogFile(dir);
  if (!found?.exact) return null;
  return readOffscopeLog(found.path);
}

function readOffscopeLog(file: string): FoundLog | null {
  const content = readLogFile(file);
  if (content.encoding !== null || !looksLikeOffscopeLog(content.text)) return null;
  return { file, text: content.text };
}

/**
 * The edited file as the log, when it is one: named `TODO.yaml`, or – on a case-insensitive file
 * system – another spelling of a file the directory lists as exactly `TODO.yaml`. A file really
 * named `todo.yaml` is not the log, as for discovery.
 */
function editedLogPath(path: string): string | null {
  const name = basename(path);
  if (name === LOG_FILE_NAME) return path;
  if (name.toLowerCase() !== LOG_FILE_NAME.toLowerCase()) return null;
  const names = directoryNames(dirname(path));
  return names.includes(LOG_FILE_NAME) && !names.includes(name)
    ? join(dirname(path), LOG_FILE_NAME)
    : null;
}

function checkWithoutBaseline(ctx: CommandContext, log: FoundLog): CheckResult {
  return checkLog({
    text: log.text,
    encoding: null,
    latestDate: latestDate(ctx.now),
    pathExists: exactCaseExists(dirname(log.file)),
    base: { kind: 'skipped', ref: null, reason: 'not used by the hook' },
  });
}

function sessionStart(ctx: CommandContext, input: HookInput & { event: 'SessionStart' }) {
  const records = recordDirectory();
  if (records !== null && input.source === 'startup') pruneRecords(records, ctx.now);
  if (
    records !== null &&
    input.sessionId !== null &&
    (input.source === 'compact' || input.source === 'clear')
  ) {
    // The context that held the earlier notices is gone: name the entries once more.
    rmSync(recordFile(records, input.sessionId), { force: true });
  }

  const log = nearestLog(input.cwd);
  if (log === null) return;
  const result = checkWithoutBaseline(ctx, log);
  ctx.out(
    `${sessionStartText({
      file: displayPath(input.cwd, log.file),
      command: cliCommand(ctx.script ?? 'offscope'),
      errors: result.errors,
      counts: result.counts === null ? null : describeCounts(result.counts),
      version: VERSION,
      dependency: projectDependency(input.cwd, dirname(log.file)),
    })}\n`,
  );
}

/**
 * The offscope package the project itself installs, as Node resolves it from the log's directory:
 * the nearest `node_modules/offscope/package.json` upwards. A file read, no network (TODO-19).
 */
function projectDependency(cwd: string, from: string): { path: string; version: string } | null {
  for (let dir = from; ; dir = dirname(dir)) {
    const pkg = join(dir, 'node_modules', 'offscope');
    let text: string | null = null;
    try {
      text = readFileSync(join(pkg, 'package.json'), 'utf8');
    } catch {
      // Not installed here; look further up.
    }
    if (text !== null) {
      const version = packageVersion(text);
      return version === null ? null : { path: displayPath(cwd, pkg), version };
    }
    if (dirname(dir) === dir) return null;
  }
}

async function postToolUse(
  ctx: CommandContext,
  input: HookInput & { event: 'PostToolUse' },
): Promise<number> {
  const path = resolve(input.cwd, input.path);
  const logPath = editedLogPath(path);
  if (logPath !== null) return await checkEditedLog(ctx, input.cwd, logPath);

  const log = nearestLog(dirname(path));
  if (log === null) return 0;
  const result = checkWithoutBaseline(ctx, log);
  // A log with errors cannot be trusted to name entries; the edit of the log reported them.
  if (result.errors > 0) return 0;
  const root = dirname(log.file);
  const query = queryPath(root, root, path, fileSystemSpelling(root));
  if (query === null) return 0;

  const todos = (result.value as LogFile).todos ?? [];
  const matching = todos.filter(
    (e) => e.status !== 'wontfix' && matchFiles(e.files, [query]).length > 0,
  );
  if (matching.length === 0) return 0;

  const records = recordDirectory();
  const logKey = fileKey(log.file);
  const key = (id: string) => noticeKey(logKey, id, input.agentId);
  const told =
    records === null || input.sessionId === null
      ? new Set<string>()
      : readRecord(records, input.sessionId);
  const fresh = matching.filter((e) => !told.has(key(e.id)));
  if (fresh.length === 0) return 0;

  const entries: NoticeEntry[] = fresh.map((e) => ({
    id: e.id,
    title: e.title,
    status: e.status,
    blocked_by: e.status === 'blocked' ? e.blocked_by : undefined,
  }));
  const notice = relatedNotice(query, displayPath(input.cwd, log.file), entries);
  ctx.out(
    `${JSON.stringify({
      hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: notice },
    })}\n`,
  );
  if (records !== null && input.sessionId !== null) {
    for (const e of fresh) told.add(key(e.id));
    writeRecord(records, input.sessionId, told);
  }
  return 0;
}

/**
 * `check` of an edited log, with the git baseline as `offscope check` runs it. The file is checked
 * when it looks like an offscope log, or when its version at `HEAD` did: an edit that emptied the
 * log or removed both marker keys is reported too. Another tool's `TODO.yaml` stays silent.
 */
async function checkEditedLog(ctx: CommandContext, cwd: string, file: string): Promise<number> {
  const content = readLogFile(file);
  const base = await readBaseVersion(file, 'HEAD', false);
  const marked = content.encoding === null && looksLikeOffscopeLog(content.text);
  if (!marked && !(base.kind === 'text' && looksLikeOffscopeLog(base.text))) return 0;
  const result = checkLog({
    text: content.text,
    encoding: content.encoding,
    latestDate: latestDate(ctx.now),
    pathExists: exactCaseExists(dirname(file)),
    base,
  });
  if (result.errors === 0) return 0;
  const shown = displayPath(cwd, file);
  const errors = result.diagnostics.filter((d) => d.severity === 'error');
  for (const d of errors.slice(0, HOOK_LIST_LIMIT)) ctx.err(formatDiagnostic(shown, d));
  if (errors.length > HOOK_LIST_LIMIT) {
    ctx.err(`... and ${errors.length - HOOK_LIST_LIMIT} more; "offscope check" lists them all.\n`);
  }
  const { errors: count, them } = errorCount(result.errors);
  ctx.err(
    `${shown} has ${count} after this edit. Fix ${them} now; "offscope check" lists ${them} again. Entries are added with "offscope add" and deleted with "offscope resolve", not by hand.\n`,
  );
  return 2;
}

// Which entries a session has been told about: one small JSON file per session, outside the
// repository, in the user's private offscope directory.

/** The directory of the records; null when it cannot be used (notices then repeat). */
function recordDirectory(): string | null {
  const dir = userDirectory('hook');
  try {
    preparePrivateDirectory(dir, 'the hook directory');
    return dir;
  } catch {
    return null;
  }
}

function recordFile(dir: string, sessionId: string): string {
  return join(dir, `${createHash('sha256').update(sessionId).digest('hex').slice(0, 32)}.json`);
}

function readRecord(dir: string, sessionId: string): Set<string> {
  try {
    const value: unknown = JSON.parse(readFileSync(recordFile(dir, sessionId), 'utf8'));
    return new Set(Array.isArray(value) ? value.filter((v) => typeof v === 'string') : []);
  } catch {
    return new Set();
  }
}

function writeRecord(dir: string, sessionId: string, told: Set<string>) {
  const file = recordFile(dir, sessionId);
  const temp = `${file}.${process.pid}.tmp`;
  try {
    writeFileSync(temp, JSON.stringify([...told]));
    renameSync(temp, file);
  } catch {
    // Without a record the entries are named again next time; that is all.
    rmSync(temp, { force: true });
  }
}

function pruneRecords(dir: string, now: Date) {
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    return;
  }
  for (const name of names) {
    const file = join(dir, name);
    try {
      if (now.getTime() - statSync(file).mtimeMs > RECORD_MAX_AGE_MS) rmSync(file, { force: true });
    } catch {
      // Removed by a concurrent session.
    }
  }
}
