/** Reading the log file and turning file-system errors into one-line messages. */
import { readFileSync } from 'node:fs';
import { FileError } from './errors';

/** Reads the log file; `shown` is how error messages name it. */
export function readLogFile(path: string, shown = path): string {
  try {
    return readFileSync(path, 'utf8');
  } catch (error) {
    throw new FileError(`cannot read ${shown}: ${describeFsError(error)}`);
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
    default:
      return code ?? (error instanceof Error ? error.message : String(error));
  }
}
