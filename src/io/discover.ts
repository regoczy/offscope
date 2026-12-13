/** Finding the log file, and checking root-relative paths with exact case. */
import { readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { LOG_FILE_NAME } from '../core/model';

function listDir(dir: string): string[] | null {
  try {
    return readdirSync(dir);
  } catch {
    return null;
  }
}

function isFile(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

/**
 * The nearest `TODO.yaml` from `start` upwards. The search stops at the first directory that
 * contains `.git` (a directory, or a file in worktrees and submodules). The name must match
 * exactly, also on case-insensitive file systems.
 */
export function findLogFile(start: string): string | null {
  let dir = resolve(start);
  for (;;) {
    const names = listDir(dir) ?? [];
    if (names.includes(LOG_FILE_NAME) && isFile(join(dir, LOG_FILE_NAME))) {
      return join(dir, LOG_FILE_NAME);
    }
    if (names.includes('.git')) return null;
    const parent = dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

/**
 * Returns a function that tells whether a root-relative path (forward slashes) exists, comparing
 * every segment with exact case so that Windows and Linux agree. Directory listings are cached
 * for the lifetime of the function.
 */
export function exactCaseExists(root: string): (path: string) => boolean {
  const cache = new Map<string, Set<string> | null>();
  const names = (dir: string) => {
    if (!cache.has(dir)) {
      const list = listDir(dir);
      cache.set(dir, list ? new Set(list) : null);
    }
    return cache.get(dir) ?? null;
  };
  return (path) => {
    let dir = root;
    for (const segment of path.split('/')) {
      if (!names(dir)?.has(segment)) return false;
      dir = join(dir, segment);
    }
    return true;
  };
}
