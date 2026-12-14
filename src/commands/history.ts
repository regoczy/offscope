/**
 * `offscope history`: the resolved entries, read from the git history of the log file
 * (docs/spec.md, "history"), and the history read that `render` and `view` share.
 */
import { buildHistory, newVersionCache, readVersion } from '../core/history';
import type { History, LenientVersion } from '../core/history';
import { ANY_ID_PATTERN } from '../core/model';
import type { HistoryInfo, LenientEntry } from '../core/resolved';
import { show } from '../core/diagnostics';
import { RefusedError, UsageError } from '../io/errors';
import { decodeUtf8, readLogFile } from '../io/files';
import { readGitHistory } from '../io/history';
import { renderHistoryTable, renderIdHistory } from '../render/history';
import { asciiJson } from '../render/text';
import type { CommandContext, CommandOptions } from './context';
import { displayPath, locateLogFile } from './paths';

export type HistoryRead =
  | { ok: true; history: History; info: HistoryInfo }
  | { ok: false; reason: string; info: HistoryInfo };

/** The history of `file`, compared with its current entries. */
export async function readHistory(
  file: string,
  current: LenientVersion | null,
): Promise<HistoryRead> {
  // Each version is parsed as git delivers it; only the entries are kept, never the bytes.
  const versions = new Map<string, LenientVersion | null>();
  const cache = newVersionCache();
  const git = await readGitHistory(file, (blob, bytes) => {
    const decoded = decodeUtf8(bytes);
    versions.set(blob, decoded.encoding === null ? readVersion(decoded.text, cache) : null);
  });
  if (!git.ok) {
    return {
      ok: false,
      reason: git.reason,
      info: {
        available: false,
        reason: git.reason,
        commits: 0,
        skipped: 0,
        missing: 0,
        shallow: false,
        complete: true,
      },
    };
  }
  const history = buildHistory({
    commits: git.history.commits,
    versions,
    missing: git.history.missing,
    head: git.history.head,
    current,
    complete: !git.history.shallow,
  });
  return {
    ok: true,
    history,
    info: {
      available: true,
      reason: null,
      commits: history.commits,
      skipped: history.skipped,
      missing: history.missing,
      shallow: git.history.shallow,
      complete: history.complete,
    },
  };
}

/** The current entries of a log that passed `check`, as the history compares them. */
export function versionOf(entries: readonly LenientEntry[]): LenientVersion {
  return { entries: new Map(entries.map((e) => [e.id, e])) };
}

/** The usage error of a history that was asked for and cannot be read. */
export function historyUnavailable(option: string, reason: string): UsageError {
  return new UsageError(`${option}: ${reason}; resolved entries are read from git history.`);
}

export interface HistoryOptions extends CommandOptions {
  id?: string | undefined;
  json?: boolean | undefined;
}

export async function history(ctx: CommandContext, options: HistoryOptions): Promise<number> {
  const { id } = options;
  if (id !== undefined && !ANY_ID_PATTERN.test(id)) {
    throw new UsageError(`${show(id)} is not an id such as TODO-7.`);
  }
  const file = locateLogFile(ctx.cwd, options.file);
  const shown = displayPath(ctx.cwd, file);
  // Read leniently: the history also works for a log that fails check or predates offscope.
  const content = readLogFile(file, shown);
  const current = content.encoding === null ? readVersion(content.text) : null;
  if (current === null) {
    throw new RefusedError(
      `${shown} cannot be read as a log (it must be UTF-8 YAML with a "todos" list); "offscope check" says why.`,
    );
  }
  const read = await readHistory(file, current);
  if (!read.ok) throw historyUnavailable('history', read.reason);

  if (id === undefined) {
    const resolved = read.history.resolved;
    ctx.out(
      options.json
        ? asciiJson({ file: shown, history: read.info, resolved })
        : renderHistoryTable({ file: shown, info: read.info, resolved }),
    );
    return 0;
  }
  const found = read.history.lookup(id);
  ctx.out(
    options.json
      ? asciiJson({ file: shown, history: read.info, ...found })
      : renderIdHistory({ file: shown, info: read.info, found }),
  );
  return 0;
}
