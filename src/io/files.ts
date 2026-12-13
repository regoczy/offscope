/** Reading and replacing the log file, and turning file-system errors into one-line messages. */
import { randomBytes } from 'node:crypto';
import {
  chmodSync,
  closeSync,
  fsyncSync,
  openSync,
  readFileSync,
  realpathSync,
  renameSync,
  statSync,
  unlinkSync,
  writeSync,
} from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { FileError } from './errors';

/** Reads the log file; `shown` is how error messages name it. */
export function readLogFile(path: string, shown = path): string {
  try {
    return readFileSync(path, 'utf8');
  } catch (error) {
    throw new FileError(`cannot read ${shown}: ${describeFsError(error)}`);
  }
}

/** Errors a rename on Windows reports while another process (an editor, a scanner) has the file open. */
const TRANSIENT = new Set(['EPERM', 'EBUSY', 'EACCES']);

/**
 * Replaces a file atomically: the content goes to a temporary file in the same directory, which is
 * flushed to disk and then renamed over the file (over its real path, so a symbolic link stays a
 * link). Either the old or the new content is there, never a mix; on failure the temporary file is
 * removed and the original is untouched.
 */
export async function replaceFile(path: string, content: string, shown = path): Promise<void> {
  let target: string;
  let mode: number;
  try {
    target = realpathSync(path);
    mode = statSync(target).mode;
  } catch (error) {
    throw new FileError(`cannot write ${shown}: ${describeFsError(error)}`);
  }
  const temp = join(
    dirname(target),
    `.${basename(target)}.offscope-${process.pid}-${randomBytes(4).toString('hex')}.tmp`,
  );
  try {
    const fd = openSync(temp, 'wx', mode & 0o777);
    try {
      writeSync(fd, content, null, 'utf8');
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    if (process.platform !== 'win32') chmodSync(temp, mode & 0o7777);
    for (let attempt = 0; ; attempt += 1) {
      try {
        renameSync(temp, target);
        return;
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code ?? '';
        if (!TRANSIENT.has(code) || attempt >= 10) throw error;
        await sleep(25 * (attempt + 1));
      }
    }
  } catch (error) {
    try {
      unlinkSync(temp);
    } catch {
      // It was never created, or it is gone already.
    }
    throw new FileError(`cannot write ${shown}: ${describeFsError(error)}; it is unchanged.`);
  }
}

export function describeFsError(error: unknown): string {
  const code = (error as NodeJS.ErrnoException | null)?.code;
  switch (code) {
    case 'ENOENT':
      return 'no such file';
    case 'EISDIR':
      return 'it is a directory';
    case 'EACCES':
    case 'EPERM':
      return 'permission denied';
    case 'EEXIST':
      return 'it already exists';
    case 'EBUSY':
      return 'it is in use by another program';
    default:
      return code ?? (error instanceof Error ? error.message : String(error));
  }
}
