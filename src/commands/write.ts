/**
 * The sequence every command that changes the log goes through (docs/spec.md, "Writing the log"):
 * take the lock, refuse a log with errors, compute the new text, verify it, make sure the file did
 * not change meanwhile, and replace it atomically.
 */
import { dirname } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { checkLog } from '../core/check';
import type { CheckResult } from '../core/check';
import { localDate } from '../core/dates';
import { parseLog } from '../core/document';
import { exactCaseExists } from '../io/discover';
import { RefusedError } from '../io/errors';
import { readLogFile, replaceFile } from '../io/files';
import { readBaseVersion } from '../io/git';
import { withLock } from '../io/lock';
import { LayoutError } from '../write/layout';
import { formatDiagnostic, plural } from './check';
import type { CommandContext } from './context';
import { displayPath, locateLogFile } from './paths';

export interface PlannedEdit {
  text: string;
  /** The value the new text must parse to. */
  expected: Record<string, unknown>;
}

export interface EditSession {
  file: string;
  /** The log file as output names it. */
  shown: string;
  today: string;
  /** The checked content of the log before the edit. */
  text: string;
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
  const base = await readBaseVersion(file, 'HEAD', false);
  const pathExists = exactCaseExists(dirname(file));
  const check = (text: string) => checkLog({ text, today, pathExists, base });

  return withLock(file, shown, async () => {
    const text = readLogFile(file, shown);
    const current = check(text);
    if (current.errors > 0) {
      for (const d of current.diagnostics) {
        if (d.severity === 'error') ctx.err(formatDiagnostic(shown, d));
      }
      throw new RefusedError(
        `${shown} has ${plural(current.errors, 'error')}; fix them first ("offscope check" lists them). Nothing was ${verb}.`,
      );
    }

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
    if (!parsed.ok || !isDeepStrictEqual(parsed.value, planned.expected)) {
      throw new RefusedError(
        `cannot edit ${shown} safely: the result would not read back as intended (anchors, aliases and "|+" scalars next to the change are not supported). Make the change by hand and run "offscope check"; nothing was ${verb}.`,
      );
    }
    accept(planned, check(planned.text), session);

    if (readLogFile(file, shown) !== text) {
      throw new RefusedError(
        `${shown} was changed by another program while offscope was editing it. Nothing was ${verb}; run the command again.`,
      );
    }
    await replaceFile(file, planned.text, shown);
    return planned;
  });
}
