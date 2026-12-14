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

/** A file in `names` whose name differs from `name` only in case, if there is no exact match. */
export function caseVariant(names: readonly string[], name: string): string | null {
  if (names.includes(name)) return null;
  return names.find((n) => n.toLowerCase() === name.toLowerCase()) ?? null;
}

/** The names in a directory; empty when it cannot be listed. */
export function directoryNames(dir: string): string[] {
  return listDir(dir) ?? [];
}

export interface FoundLog {
  path: string;
  exact: boolean;
}

/**
 * The nearest `TODO.yaml` from `start` upwards. The search stops at the first directory that
 * contains `.git` (a directory, or a file in worktrees and submodules). The name must match
 * exactly, also on case-insensitive file systems; a name that differs only in case (`todo.yaml`)
 * is returned with `exact: false`, so that the caller can say so.
 */
export function findLogFile(start: string): FoundLog | null {
  let dir = resolve(start);
  for (;;) {
    const names = listDir(dir) ?? [];
    if (names.includes(LOG_FILE_NAME) && isFile(join(dir, LOG_FILE_NAME))) {
      return { path: join(dir, LOG_FILE_NAME), exact: true };
    }
    const variant = caseVariant(names, LOG_FILE_NAME);
    if (variant !== null && isFile(join(dir, variant))) {
      return { path: join(dir, variant), exact: false };
    }
    if (names.includes('.git')) return null;
    const parent = dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

/**
 * Returns a function that spells a root-relative path (forward slashes) as the file system does,
 * when it names an existing file or directory in another case: on a case-insensitive file system,
 * `SRC/a.ts` for `src/a.ts`. A path that does not exist, or whose spelling is not unique, is
 * returned as given. Directory listings are cached for the lifetime of the function.
 */
export function fileSystemSpelling(root: string): (path: string) => string {
  const cache = new Map<string, string[] | null>();
  const names = (dir: string) => {
    if (!cache.has(dir)) cache.set(dir, listDir(dir));
    return cache.get(dir) ?? null;
  };
  return (path) => {
    if (!exists(join(root, path))) return path;
    const spelled: string[] = [];
    let dir = root;
    for (const segment of path.split('/')) {
      const list = names(dir);
      if (list === null) return path;
      let name = segment;
      if (!list.includes(segment)) {
        const lower = segment.toLowerCase();
        const variants = list.filter((n) => n.toLowerCase() === lower);
        if (variants.length !== 1) return path;
        name = variants[0] ?? segment;
      }
      spelled.push(name);
      dir = join(dir, name);
    }
    return spelled.join('/');
  };
}

function exists(path: string): boolean {
  try {
    statSync(path);
    return true;
  } catch {
    return false;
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
