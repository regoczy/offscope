/** `offscope init`: create an empty v1 log; never overwrite one. */
import { writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { LOG_FILE_NAME } from '../core/model';
import { emptyLog } from '../core/template';
import { FileError } from '../io/errors';
import { caseVariant, directoryNames } from '../io/discover';
import { describeFsError } from '../io/files';
import type { CommandContext, CommandOptions } from './context';
import { displayPath } from './paths';

export function init(ctx: CommandContext, options: CommandOptions): number {
  const target =
    options.file !== undefined ? resolve(ctx.cwd, options.file) : join(ctx.cwd, LOG_FILE_NAME);
  const shown = displayPath(ctx.cwd, target);
  try {
    // 'wx': create exclusively, so an existing file is never overwritten, even in a race.
    writeFileSync(target, emptyLog(), { encoding: 'utf8', flag: 'wx' });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
      // On a case-insensitive file system the existing file may be spelled differently.
      const variant = caseVariant(directoryNames(dirname(target)), basename(target));
      const hint =
        variant === null
          ? ''
          : ` (as ${variant}; the log must be named ${basename(target)} in exact case - rename it)`;
      ctx.err(`offscope: ${shown} already exists${hint}; nothing was changed.\n`);
      return 1;
    }
    throw new FileError(`cannot create ${shown}: ${describeFsError(error)}`);
  }
  ctx.out(`Created ${shown}. Log findings with "offscope add"; validate with "offscope check".\n`);
  return 0;
}
