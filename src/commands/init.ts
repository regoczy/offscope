/** `offscope init`: create an empty v1 log; never overwrite one. */
import { writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { LOG_FILE_NAME } from '../core/model';
import { emptyLog } from '../core/template';
import { FileError } from '../io/errors';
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
      ctx.err(`offscope: ${shown} already exists; nothing was changed.\n`);
      return 1;
    }
    throw new FileError(`cannot create ${shown}: ${describeFsError(error)}`);
  }
  ctx.out(`Created ${shown}. Log findings with "offscope add"; validate with "offscope check".\n`);
  return 0;
}
