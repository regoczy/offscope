/** Locating the log file for a command, and naming files in output. */
import { isAbsolute, relative, resolve, sep } from 'node:path';
import { findLogFile } from '../io/discover';
import { FileError } from '../io/errors';
import { ROOT_PATH } from '../core/match';
import { LOG_FILE_NAME } from '../core/model';

/** The log file: `--file` when given, otherwise the nearest TODO.yaml (see findLogFile). */
export function locateLogFile(cwd: string, file: string | undefined): string {
  if (file !== undefined) return resolve(cwd, file);
  const found = findLogFile(cwd);
  if (found === null) {
    throw new FileError(
      `no ${LOG_FILE_NAME} found in this directory or its parents (up to the repository root). Run "offscope init" to create one, or pass --file <path>.`,
    );
  }
  if (!found.exact) {
    throw new FileError(
      `found ${displayPath(cwd, found.path)}, but the log must be named ${LOG_FILE_NAME} (exact case); rename it.`,
    );
  }
  return found.path;
}

/**
 * A path for output: relative to the working directory, with forward slashes; the working
 * directory itself is `.`.
 */
export function displayPath(cwd: string, path: string): string {
  const rel = relative(cwd, path);
  return rel === '' ? '.' : rel.split(sep).join('/');
}

/**
 * A path given on the command line as a root-relative query path for `related`: relative to the
 * working directory, backslashes read as separators on every platform (paths in the log never
 * contain one), then made relative to the root with forward slashes and spelled as the file system
 * spells it (`spell`, for a path typed in another case on a case-insensitive file system). The
 * root itself is `.`; a path outside the root is null.
 */
export function queryPath(
  cwd: string,
  root: string,
  given: string,
  spell: (path: string) => string = (path) => path,
): string | null {
  const rel = relative(root, resolve(cwd, given.replace(/\\/g, '/')));
  if (rel === '') return ROOT_PATH;
  if (isAbsolute(rel) || rel === '..' || rel.startsWith(`..${sep}`)) return null;
  return spell(rel.split(sep).join('/'));
}
