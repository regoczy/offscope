/**
 * The sequence every command that changes the log goes through (docs/spec.md, "Writing the log"):
 * take the lock, refuse a log with errors, compute the new text, verify it, make sure the file did
 * not change meanwhile, and replace it atomically.
 */
import { dirname } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { checkLog } from '../core/check';
import type { CheckResult } from '../core/check';
import { latestDate, localDate } from '../core/dates';
import { parseLog } from '../core/document';
import type { PathSegment } from '../core/document';
import { errorCount } from '../core/text';
import { exactCaseExists } from '../io/discover';
import { RefusedError } from '../io/errors';
import { readLogFile, replaceFile } from '../io/files';
import type { FileContent } from '../io/files';
import { readBaseVersion } from '../io/git';
import { withLock } from '../io/lock';
import { LayoutError } from '../write/layout';
import { formatDiagnostic } from './check';
import type { CommandContext } from './context';
import { displayPath, locateLogFile } from './paths';

export interface PlannedEdit {
  text: string;
  /** The value the new text must parse to. */
  expected: Record<string, unknown>;
  /** The position of a new entry in `todos` (add), so that a mismatch there blames the input. */
  index?: number | undefined;
}

export interface EditSession {
  file: string;
  /** The log file as output names it. */
  shown: string;
  /** Today's local date, the date `add` writes. */
  today: string;
  /** The checked content of the log before the edit. */
  text: string;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

/** The path of the first place where two plain values differ, or null when they are equal. */
export function firstDifference(
  a: unknown,
  b: unknown,
  path: PathSegment[] = [],
): PathSegment[] | null {
  if (isDeepStrictEqual(a, b)) return null;
  if (Array.isArray(a) && Array.isArray(b)) {
    for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
      const found = firstDifference(a[i], b[i], [...path, i]);
      if (found) return found;
    }
    return path;
  }
  if (isRecord(a) && isRecord(b) && !Array.isArray(a) && !Array.isArray(b)) {
    for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
      const found = firstDifference(a[key], b[key], [...path, key]);
      if (found) return found;
    }
  }
  return path;
}

/** A value path for a message: `todos[3].finding`. */
export function describePath(path: readonly PathSegment[]): string {
  return (
    path
      .map((s, i) => (typeof s === 'number' ? `[${s}]` : i === 0 ? s : `.${s}`))
      .join('')
      .replace(/[^\x20-\x7e]/g, '?') || 'the whole file'
  );
}

/**
 * Edits the log file. `plan` computes the new text from the current one; `accept` sees the check
 * result of the new text and throws to refuse it. Returns what `plan` returned once the file has
 * been replaced.
 */
export async function editLog<P extends PlannedEdit>(
  ctx: CommandContext,
  fileOption: string | undefined,
  verb: string,
  plan: (session: EditSession) => P,
  accept: (planned: P, result: CheckResult, session: EditSession) => void,
): Promise<P> {
  const file = locateLogFile(ctx.cwd, fileOption);
  const shown = displayPath(ctx.cwd, file);
  const today = localDate(ctx.now);
  const latest = latestDate(ctx.now);
  const base = await readBaseVersion(file, 'HEAD', false);
  const pathExists = exactCaseExists(dirname(file));
  const check = (content: FileContent) =>
    checkLog({
      text: content.text,
      encoding: content.encoding,
      latestDate: latest,
      pathExists,
      base,
    });

  return withLock(file, shown, async () => {
    const content = readLogFile(file, shown);
    const current = check(content);
    if (current.errors > 0) {
      for (const d of current.diagnostics) {
        if (d.severity === 'error') ctx.err(formatDiagnostic(shown, d));
      }
      const { errors: count, them } = errorCount(current.errors);
      throw new RefusedError(
        `${shown} has ${count}; fix ${them} first ("offscope check" lists ${them}). Nothing was ${verb}.`,
      );
    }
    const { text } = content;

    const session = { file, shown, today, text };
    let planned: P;
    try {
      planned = plan(session);
    } catch (error) {
      if (!(error instanceof LayoutError)) throw error;
      throw new RefusedError(
        `cannot edit ${shown} safely: ${error.message}. Make the change by hand and run "offscope check"; nothing was ${verb}.`,
      );
    }

    const parsed = parseLog(planned.text);
    const difference = parsed.ok ? firstDifference(parsed.value, planned.expected) : [];
    if (difference) {
      const [top, index, field] = difference;
      if (top === 'todos' && index === planned.index && typeof field === 'string') {
        throw new RefusedError(
          `cannot add the entry: its field "${field}" cannot be written so that it reads back exactly as given. Change that text (for example remove control characters); ${shown} is unchanged.`,
        );
      }
      const where = parsed.ok
        ? ` (${describePath(difference)} differs)`
        : ' (it is not valid YAML)';
      throw new RefusedError(
        `cannot edit ${shown} safely: the result would not read back as intended${where}; anchors, aliases and "|+" scalars next to the change are not supported. Make the change by hand and run "offscope check"; nothing was ${verb}.`,
      );
    }
    accept(planned, check({ text: planned.text, encoding: null }), session);

    const again = readLogFile(file, shown);
    if (again.encoding || again.text !== text) {
      throw new RefusedError(
        `${shown} was changed by another program while offscope was editing it. Nothing was ${verb}; run the command again.`,
      );
    }
    await replaceFile(file, planned.text, shown);
    return planned;
  });
}
