/** Locating the log file for a command, and naming files in output. */
import { relative, resolve, sep } from 'node:path';
import { findLogFile } from '../io/discover';
import { FileError } from '../io/errors';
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

/** A path for output: relative to the working directory, with forward slashes. */
export function displayPath(cwd: string, path: string): string {
  const rel = relative(cwd, path);
  return (rel === '' ? path : rel).split(sep).join('/');
}
