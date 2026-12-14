/**
 * The per-user directory under the OS temp directory, `<os temp>/offscope-<user>`, which holds
 * the locks and the pages of `view`. One per user, private (mode 0700), so that users of one
 * machine neither block each other nor read each other's logs.
 */
import { createHash } from 'node:crypto';
import { lstatSync, mkdirSync, realpathSync } from 'node:fs';
import { tmpdir, userInfo } from 'node:os';
import { join } from 'node:path';
import { FileError } from './errors';
import { describeFsError } from './files';

/** The current user, for the directory name: the uid, or the user name on Windows. */
function userTag(): string {
  try {
    const info = userInfo();
    const tag = info.uid >= 0 ? String(info.uid) : info.username;
    return tag.replace(/[^A-Za-z0-9._-]/g, '_') || 'user';
  } catch {
    // No passwd entry (some containers): fall back to the numeric uid where there is one.
    return String(process.getuid?.() ?? 'user');
  }
}

/** `<os temp>/offscope-<user>/<name>`. */
export function userDirectory(name: string): string {
  return join(tmpdir(), `offscope-${userTag()}`, name);
}

/**
 * Creates a directory of `userDirectory()`, private to the user (mode 0700), and makes sure on
 * POSIX systems that the user owns it and its parent: in a shared temp directory another user
 * could have created them first. `what` names it in messages ("the lock directory").
 */
export function preparePrivateDirectory(dir: string, what: string): void {
  try {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
  } catch (error) {
    throw new FileError(`cannot create ${what} ${dir}: ${describeFsError(error)}.`);
  }
  const uid = process.getuid?.();
  if (uid === undefined) return;
  const parent = join(dir, '..');
  for (const path of [parent, dir]) {
    let owner: number;
    try {
      owner = lstatSync(path).uid;
    } catch {
      continue;
    }
    if (owner !== uid) {
      throw new FileError(
        `${what} ${path} belongs to another user; delete it, or set TMPDIR to a private directory.`,
      );
    }
  }
}

/**
 * A key for a file in names under the user directory: a hash of its real path in lower case, so
 * that every spelling of one file (a link, another case on Windows) gets the same key.
 */
export function fileKey(file: string, length = 32): string {
  let real = file;
  try {
    real = realpathSync.native(file);
  } catch {
    // A file that does not exist (yet) is keyed by its spelled path.
  }
  return createHash('sha256').update(real.toLowerCase()).digest('hex').slice(0, length);
}
