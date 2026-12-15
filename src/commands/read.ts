/**
 * What the read commands (`list`, `related`, `render`) share: find and read the log, check it, and
 * build the view model. A log with errors is refused like `add` refuses it; warnings do not
 * matter. The git baseline does not run: it says nothing about the content.
 */
import { dirname } from 'node:path';
import { checkLog } from '../core/check';
import { latestDate } from '../core/dates';
import { DEFAULT_ID_PREFIX } from '../core/model';
import type { LogFile } from '../core/model';
import { errorCount } from '../core/text';
import { exactCaseExists } from '../io/discover';
import { RefusedError } from '../io/errors';
import { readLogFile } from '../io/files';
import { buildViewModel } from '../render/model';
import type { ViewModel } from '../render/model';
import { formatDiagnostic } from './check';
import type { CommandContext } from './context';
import { displayPath, locateLogFile } from './paths';

export interface LoadedLog {
  /** The log file's absolute path. */
  file: string;
  /** The directory paths in `files` are relative to. */
  root: string;
  model: ViewModel;
}

export function loadLog(ctx: CommandContext, fileOption: string | undefined): LoadedLog {
  const file = locateLogFile(ctx.cwd, fileOption);
  const shown = displayPath(ctx.cwd, file);
  const root = dirname(file);
  const content = readLogFile(file, shown);
  const pathExists = exactCaseExists(root);
  const result = checkLog({
    text: content.text,
    encoding: content.encoding,
    latestDate: latestDate(ctx.now),
    pathExists,
    base: { kind: 'skipped', ref: null, reason: 'not used by read commands' },
  });
  if (result.errors > 0) {
    for (const d of result.diagnostics) {
      if (d.severity === 'error') ctx.err(formatDiagnostic(shown, d));
    }
    const { errors: count, them } = errorCount(result.errors);
    throw new RefusedError(
      `${shown} has ${count}; fix ${them} first ("offscope check" lists ${them}).`,
    );
  }

  // Without errors, the value is a v1 log.
  const log = result.value as LogFile;
  const model = buildViewModel({
    file: shown,
    log,
    idPrefix: log.id_prefix ?? DEFAULT_ID_PREFIX,
    pathExists,
  });
  return { file, root, model };
}
