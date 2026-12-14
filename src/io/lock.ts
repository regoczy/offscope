/**
 * A cross-process lock per log file, kept outside the repository (in a per-user directory under
 * the OS temp directory), so that concurrent `add` and `resolve` calls take turns. A lock whose
 * owner died, or that is older than any real operation takes, is taken over.
 */
import { randomUUID } from 'node:crypto';
import { readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { hostname } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { FileError } from './errors';
import { describeFsError } from './files';
import { processAlive } from './process';
import { fileKey, preparePrivateDirectory, userDirectory } from './userdir';

export interface LockOptions {
  /** How long to wait for another holder. */
  timeoutMs?: number;
  /** Age after which a lock is stale even if its process seems alive (pid reuse, a hang). */
  staleMs?: number;
  /** Directory of the lock files. */
  dir?: string;
  /** Creates a file exclusively (a seam for tests); by default `writeFileSync` with flag `wx`. */
  create?: (path: string, content: string) => void;
}

interface LockContent {
  pid: number;
  hostname: string;
  created: number;
  token: string;
}

/** A takeover marker older than this belongs to a process that died while taking over. */
const TAKEOVER_STALE_MS = 5_000;

/**
 * Errors of an exclusive create that can go away by waiting: on Windows, creating a file whose
 * previous instance another process is still deleting fails with a permission error.
 */
const TRANSIENT_CREATE = new Set(['EEXIST', 'EPERM', 'EACCES', 'EBUSY']);

/** `<os temp>/offscope-<user>/locks`: one per user, so that users of one machine do not share locks. */
export function lockDirectory(): string {
  return userDirectory('locks');
}

/** The lock file for a log file: one per real path, compared case-insensitively. */
export function lockPathFor(file: string, dir = lockDirectory()): string {
  return join(dir, `${fileKey(file)}.lock`);
}

function readLock(path: string): LockContent | null {
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8')) as Partial<LockContent>;
    return typeof parsed.pid === 'number' && typeof parsed.token === 'string'
      ? (parsed as LockContent)
      : null;
  } catch {
    return null;
  }
}

function mtimeAgeMs(path: string): number | null {
  try {
    return Date.now() - statSync(path).mtimeMs;
  } catch {
    return null;
  }
}

function isStale(path: string, content: LockContent | null, staleMs: number): boolean {
  const age = content ? Date.now() - content.created : mtimeAgeMs(path);
  if (age === null) return false; // gone already: just retry
  if (age > staleMs) return true;
  // An unreadable lock is being written right now, unless it is old (handled above).
  if (!content) return false;
  return content.hostname === hostname() && !processAlive(content.pid);
}

/**
 * Removes a stale lock. Takeovers are serialised through a second exclusive file,
 * `<lock>.takeover`: whoever holds it reads the lock again and deletes it only if it is still
 * stale – a fresh lock that replaced the stale one meanwhile is never deleted. A marker left by a
 * process that died while taking over is removed after a few seconds. Returns false when another
 * process is taking over right now.
 */
export function takeOver(
  path: string,
  staleMs: number,
  create: (path: string, content: string) => void = createExclusive,
): boolean {
  const marker = `${path}.takeover`;
  try {
    create(marker, String(process.pid));
  } catch {
    const age = mtimeAgeMs(marker);
    if (age !== null && age > TAKEOVER_STALE_MS) removeQuietly(marker);
    return false;
  }
  try {
    if (isStale(path, readLock(path), staleMs)) removeQuietly(path);
  } finally {
    removeQuietly(marker);
  }
  return true;
}

function createExclusive(path: string, content: string) {
  writeFileSync(path, content, { flag: 'wx' });
}

function removeQuietly(path: string) {
  try {
    unlinkSync(path);
  } catch {
    // Gone already.
  }
}

/** Runs `fn` while holding the lock of `file`. */
export async function withLock<T>(
  file: string,
  shown: string,
  fn: () => Promise<T> | T,
  options: LockOptions = {},
): Promise<T> {
  const dir = options.dir ?? lockDirectory();
  const timeoutMs = options.timeoutMs ?? 20_000;
  const staleMs = options.staleMs ?? 30_000;
  const create = options.create ?? createExclusive;
  const path = lockPathFor(file, dir);
  const mine: LockContent = {
    pid: process.pid,
    hostname: hostname(),
    created: Date.now(),
    token: randomUUID(),
  };
  preparePrivateDirectory(dir, 'the lock directory');

  const deadline = Date.now() + timeoutMs;
  for (let attempt = 0; ; attempt += 1) {
    let failure: NodeJS.ErrnoException;
    try {
      mine.created = Date.now();
      create(path, JSON.stringify(mine));
      break;
    } catch (error) {
      failure = error as NodeJS.ErrnoException;
    }
    // Errors that waiting cannot cure (no directory, a full disk) fail at once.
    if (!TRANSIENT_CREATE.has(failure.code ?? '')) {
      throw new FileError(`cannot create the lock file ${path}: ${describeFsError(failure)}.`);
    }
    const holder = failure.code === 'EEXIST' ? readLock(path) : null;
    if (failure.code === 'EEXIST' && isStale(path, holder, staleMs)) {
      if (takeOver(path, staleMs, create)) continue;
    }
    if (Date.now() > deadline) {
      if (failure.code !== 'EEXIST') {
        throw new FileError(`cannot create the lock file ${path}: ${describeFsError(failure)}.`);
      }
      const who = holder ? ` (pid ${holder.pid})` : '';
      throw new FileError(
        `${shown} is locked by another offscope process${who}. If none is running, delete ${path}.`,
      );
    }
    await sleep(Math.min(10 * 2 ** Math.min(attempt, 4), 150) + Math.random() * 20);
  }

  try {
    return await fn();
  } finally {
    if (readLock(path)?.token === mine.token) removeQuietly(path);
  }
}
