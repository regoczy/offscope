/**
 * `offscope init`: create an empty v1 log; never overwrite one. With `--claude`, also wire the
 * repository for Claude Code: the plugin in `.claude/settings.json` and the convention in
 * `.claude/rules/offscope.md`.
 */
import { mkdirSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import {
  CLAUDE_SETTINGS_FILE,
  PLUGIN_ID,
  RULE_FILE,
  pullRequestParagraph,
  ruleFileText,
} from '../core/claude';
import { latestDate } from '../core/dates';
import { looksLikeOffscopeLog } from '../core/hook';
import { LOG_FILE_NAME } from '../core/model';
import { mergeClaudeSettings } from '../core/settings';
import type { SettingsAddition } from '../core/settings';
import { emptyLog } from '../core/template';
import { validateLog } from '../core/validate';
import { FileError, RefusedError, UsageError } from '../io/errors';
import { caseVariant, directoryNames, exactCaseExists, findLogFile } from '../io/discover';
import { createFile, decodeUtf8, describeFsError, readLogFile, replaceFile } from '../io/files';
import { plural } from '../render/text';
import { workTreePlace } from '../io/git';
import type { CommandContext, CommandOptions } from './context';
import { displayPath } from './paths';

export interface InitOptions extends CommandOptions {
  /** Also add the Claude Code wiring next to the log. */
  claude?: boolean | undefined;
}

export async function init(ctx: CommandContext, options: InitOptions): Promise<number> {
  if (options.claude !== true) return createLog(ctx, options.file);
  if (options.file !== undefined) {
    throw new UsageError(
      '--claude and --file exclude each other: Claude Code reads its settings in the directory a session starts in, so the setup goes next to TODO.yaml in the working directory.',
    );
  }
  return initClaude(ctx);
}

/** Plain `init`: create the log, refuse (exit 1) when the file exists. */
function createLog(ctx: CommandContext, file: string | undefined): number {
  const target = file !== undefined ? resolve(ctx.cwd, file) : join(ctx.cwd, LOG_FILE_NAME);
  const shown = displayPath(ctx.cwd, target);
  if (createExclusive(target, emptyLog(), shown) === 'exists') {
    ctx.err(`offscope: ${existsMessage(target, shown)}; nothing was changed.\n`);
    return 1;
  }
  ctx.out(`Created ${shown}. Log findings with "offscope add"; validate with "offscope check".\n`);
  return 0;
}

/**
 * `init --claude`: the log, the settings and the rule file, in this order. Each is reported as
 * created, updated or already in place as soon as it is handled, so a refusal or a failed write
 * later still leaves the list of what was done before the message; running again completes it.
 */
async function initClaude(ctx: CommandContext): Promise<number> {
  let changed = false;

  // The log: created when missing - unless a log above already serves this directory; an
  // existing file must be an offscope log.
  const log = join(ctx.cwd, LOG_FILE_NAME);
  const lower = LOG_FILE_NAME.toLowerCase();
  if (!directoryNames(ctx.cwd).some((n) => n.toLowerCase() === lower)) refuseLogAbove(ctx);
  if (createExclusive(log, emptyLog(), LOG_FILE_NAME) === 'created') {
    ctx.out(`Created ${LOG_FILE_NAME}.\n`);
    changed = true;
  } else {
    if (!directoryNames(ctx.cwd).includes(LOG_FILE_NAME)) {
      throw new RefusedError(`${existsMessage(log, LOG_FILE_NAME)}; nothing was changed.`);
    }
    const content = readLogFile(log, LOG_FILE_NAME);
    const result = validateLog({
      text: content.text,
      encoding: content.encoding,
      latestDate: latestDate(ctx.now),
      pathExists: exactCaseExists(ctx.cwd),
    });
    // Not UTF-8: in the words of `check`, not as "no marker line".
    const problem = result.diagnostics[0];
    if (content.encoding !== null && problem !== undefined) {
      throw new RefusedError(
        `${LOG_FILE_NAME} cannot be read: ${problem.message} ${problem.remedy} Nothing was changed.`,
      );
    }
    if (!looksLikeOffscopeLog(content.text)) {
      throw new RefusedError(
        `${LOG_FILE_NAME} exists but is not an offscope log (it has no top-level "version:" or "next_id:" line); nothing was changed.`,
      );
    }
    ctx.out(`${LOG_FILE_NAME}: already an offscope log.\n`);
    const errors = result.diagnostics.filter((d) => d.severity === 'error').length;
    if (errors > 0) {
      ctx.err(`Note: ${LOG_FILE_NAME} has ${plural(errors, 'error')}; run "offscope check".\n`);
    }
  }

  // The settings: the plugin and its marketplace, added to what the file has.
  const settings = join(ctx.cwd, ...CLAUDE_SETTINGS_FILE.split('/'));
  const current = readOptional(settings);
  if (current?.encoding) {
    throw new RefusedError(settingsRefusal('it is not UTF-8'));
  }
  const merged = mergeClaudeSettings(current === null ? null : current.text);
  const off = ` It switches the offscope plugin off ("${PLUGIN_ID}": false); that is left as it is.`;
  switch (merged.kind) {
    case 'refused':
      throw new RefusedError(settingsRefusal(merged.reason));
    case 'unchanged':
      ctx.out(`${CLAUDE_SETTINGS_FILE}: already set up.${merged.pluginDisabled ? off : ''}\n`);
      break;
    case 'created':
      makeParent(ctx.cwd, settings);
      createExclusive(settings, merged.text, CLAUDE_SETTINGS_FILE, true);
      ctx.out(`Created ${CLAUDE_SETTINGS_FILE}: ${describeAdded(merged.added)}.\n`);
      changed = true;
      break;
    case 'updated':
      await replaceFile(settings, merged.text, CLAUDE_SETTINGS_FILE);
      ctx.out(
        `Updated ${CLAUDE_SETTINGS_FILE}: ${describeAdded(merged.added)}.${merged.pluginDisabled ? off : ''}\n`,
      );
      changed = true;
      break;
  }

  // The rule file: created when missing or empty; any other file is the team's and is left alone.
  const rule = join(ctx.cwd, ...RULE_FILE.split('/'));
  const what = 'the convention for every Claude Code session here';
  switch (ruleFileState(rule)) {
    case 'missing':
      makeParent(ctx.cwd, rule);
      createExclusive(rule, ruleFileText(), RULE_FILE, true);
      ctx.out(`Created ${RULE_FILE}: ${what}.\n`);
      changed = true;
      break;
    case 'empty':
      await replaceFile(rule, ruleFileText(), RULE_FILE);
      ctx.out(`Filled ${RULE_FILE}, which was empty: ${what}.\n`);
      changed = true;
      break;
    case 'file':
      ctx.out(`${RULE_FILE}: exists, left as it is.\n`);
      break;
    case 'other':
      throw new FileError(
        `cannot create ${RULE_FILE}: something that is not a file is in its place; remove it, then run "offscope init --claude" again.`,
      );
  }

  const place = await workTreePlace(ctx.cwd, [CLAUDE_SETTINGS_FILE, RULE_FILE]);
  if (place !== null && place.prefix !== '') {
    ctx.err(
      `Note: this directory is not the top of its git work tree. Claude Code reads ${CLAUDE_SETTINGS_FILE} and .claude/rules/ in the directory a session starts in: start sessions here for this setup to apply.\n`,
    );
  }
  if (place !== null && place.ignored.length > 0) {
    const them = place.ignored.length === 1 ? 'it' : 'them';
    ctx.err(
      `Note: git ignores ${place.ignored.join(' and ')}, so the other developers will not get ${them}. Commit ${them} with "git add --force", or change the ignore rule.\n`,
    );
  }

  if (changed) ctx.out(`\n${pullRequestParagraph()}\n`);
  return 0;
}

function describeAdded(added: readonly SettingsAddition[]): string {
  const parts = added.map((a) =>
    a === 'plugin' ? 'enables the offscope plugin' : 'declares its marketplace',
  );
  return parts.join(' and ');
}

function settingsRefusal(reason: string): string {
  return `${CLAUDE_SETTINGS_FILE} was not changed: ${reason}. Fix it, then run "offscope init --claude" again.`;
}

/**
 * Creates a file atomically; 'exists' when there is one already (never overwritten). With
 * `mustCreate`, an existing file is a failure.
 */
function createExclusive(
  path: string,
  content: string,
  shown: string,
  mustCreate = false,
): 'created' | 'exists' {
  const result = createFile(path, content, shown);
  if (result === 'exists' && mustCreate) {
    throw new FileError(`cannot create ${shown}: it already exists`);
  }
  return result;
}

/**
 * Refuses (exit 1) when the working directory has no log but a directory above it, in the same
 * repository, has an offscope log: the CLI and the hooks use that one here, and a new empty log
 * would hide its entries (review PF, F2). The search is that of every command.
 */
function refuseLogAbove(ctx: CommandContext): void {
  if (directoryNames(ctx.cwd).includes('.git')) return;
  const parent = dirname(ctx.cwd);
  if (parent === ctx.cwd) return;
  const found = findLogFile(parent);
  if (!found?.exact) return;
  let text: string;
  try {
    text = readLogFile(found.path).text;
  } catch {
    return;
  }
  if (!looksLikeOffscopeLog(text)) return;
  const above = displayPath(ctx.cwd, found.path);
  throw new RefusedError(
    `${above} is the log for this directory; nothing was changed. Run "offscope init --claude" in ${displayPath(ctx.cwd, dirname(found.path))} to set up that log, or, for a separate log here, create it with "offscope init" first.`,
  );
}

/** What is at the path of the rule file. */
function ruleFileState(path: string): 'missing' | 'empty' | 'file' | 'other' {
  let stats;
  try {
    stats = statSync(path);
  } catch (error) {
    // A dangling link is "missing" here; creating the file then fails with "it already exists".
    // A parent that is a file is "missing" too (ENOTDIR on Linux, ENOENT on Windows); creating
    // its directory then names it.
    if (isMissing(error)) return 'missing';
    throw new FileError(`cannot read ${RULE_FILE}: ${describeFsError(error)}`);
  }
  if (!stats.isFile()) return 'other';
  let bytes: Buffer;
  try {
    bytes = readFileSync(path);
  } catch (error) {
    throw new FileError(`cannot read ${RULE_FILE}: ${describeFsError(error)}`);
  }
  const content = decodeUtf8(bytes);
  if (content.encoding !== null) return 'file';
  // White space, a byte order mark included (trim removes it), counts as empty.
  return content.text.trim() === '' ? 'empty' : 'file';
}

/** "TODO.yaml already exists", naming a file that differs only in case. */
function existsMessage(target: string, shown: string): string {
  // On a case-insensitive file system the existing file may be spelled differently.
  const variant = caseVariant(directoryNames(dirname(target)), basename(target));
  const hint =
    variant === null
      ? ''
      : ` (as ${variant}; the log must be named ${basename(target)} in exact case - rename it)`;
  return `${shown} already exists${hint}`;
}

/**
 * Creates the directories of `path` below `cwd`. A failure names the directory that could not be
 * created – the first one in the way that is not a directory, when there is one – not the file.
 */
function makeParent(cwd: string, path: string): void {
  const dir = dirname(path);
  try {
    mkdirSync(dir, { recursive: true });
  } catch (error) {
    const steps = displayPath(cwd, dir).split('/');
    for (let i = 1; i <= steps.length; i += 1) {
      const step = steps.slice(0, i).join('/');
      let isDirectory: boolean;
      try {
        isDirectory = statSync(join(cwd, step)).isDirectory();
      } catch {
        break;
      }
      if (!isDirectory) {
        throw new FileError(
          `cannot create the directory ${displayPath(cwd, dir)}: ${step} is a file; move it away, then run "offscope init --claude" again.`,
        );
      }
    }
    throw new FileError(
      `cannot create the directory ${displayPath(cwd, dir)}: ${describeFsError(error)}`,
    );
  }
}

/** A file's content, or null when it does not exist. */
function readOptional(path: string): ReturnType<typeof decodeUtf8> | null {
  let bytes: Buffer;
  try {
    bytes = readFileSync(path);
  } catch (error) {
    if (isMissing(error)) return null;
    throw new FileError(`cannot read ${CLAUDE_SETTINGS_FILE}: ${describeFsError(error)}`);
  }
  return decodeUtf8(bytes);
}

/**
 * Whether a file system error means that nothing is at the path: ENOENT, or ENOTDIR when a parent
 * is a file (Linux reports that case as ENOTDIR, Windows as ENOENT).
 */
function isMissing(error: unknown): boolean {
  const code = (error as NodeJS.ErrnoException).code;
  return code === 'ENOENT' || code === 'ENOTDIR';
}
