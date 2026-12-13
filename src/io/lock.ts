/**
 * A cross-process lock per log file, kept outside the repository (in the OS temp directory), so
 * that concurrent `add` and `resolve` calls take turns. A lock whose owner died, or that is older
 * than any real operation takes, is taken over.
 */
import { createHash, randomUUID } from 'node:crypto';
import {
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { hostname, tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { FileError } from './errors';

export interface LockOptions {
  /** How long to wait for another holder. */
  timeoutMs?: number;
  /** Age after which a lock is stale even if its process seems alive (pid reuse, a hang). */
  staleMs?: number;
  /** Directory of the lock files. */
  dir?: string;
}

interface LockContent {
  pid: number;
  hostname: string;
  created: number;
  token: string;
}

export function lockDirectory(): string {
  return join(tmpdir(), 'offscope', 'locks');
}

/** The lock file for a log file: one per real path, compared case-insensitively. */
export function lockPathFor(file: string, dir = lockDirectory()): string {
  let real = file;
  try {
    real = realpathSync.native(file);
  } catch {
    // The caller reports a missing log file; locking its spelled path is fine.
  }
  const hash = createHash('sha256').update(real.toLowerCase()).digest('hex').slice(0, 32);
  return join(dir, `${hash}.lock`);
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

function processAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // EPERM: the process exists but belongs to someone else.
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

function ageMs(path: string, content: LockContent | null): number | null {
  if (content) return Date.now() - content.created;
  try {
    return Date.now() - statSync(path).mtimeMs;
  } catch {
    return null;
  }
}

function isStale(path: string, content: LockContent | null, staleMs: number): boolean {
  const age = ageMs(path, content);
  if (age === null) return false; // gone already: just retry
  if (age > staleMs) return true;
  // An unreadable lock is being written right now, unless it is old (handled above).
  if (!content) return false;
  return content.hostname === hostname() && !processAlive(content.pid);
}

/**
 * Removes a stale lock without removing a fresh one that replaced it meanwhile: the lock is
 * renamed to a unique name first, and put back if it turns out not to be the stale one.
 */
function takeOver(path: string, stale: LockContent | null) {
  const aside = `${path}.${randomUUID()}.stale`;
  try {
    renameSync(path, aside);
  } catch {
    return; // someone else took it over first
  }
  const moved = readLock(aside);
  if (moved && moved.token !== stale?.token) {
    try {
      writeFileSync(path, JSON.stringify(moved), { flag: 'wx' });
    } catch {
      // Another process created a lock in the meantime; it now owns the file.
    }
  }
  try {
    unlinkSync(aside);
  } catch {
    // best effort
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
  const path = lockPathFor(file, dir);
  const mine: LockContent = {
    pid: process.pid,
    hostname: hostname(),
    created: Date.now(),
    token: randomUUID(),
  };
  try {
    mkdirSync(dir, { recursive: true });
  } catch {
    throw new FileError(`cannot create the lock directory ${dir}.`);
  }

  const deadline = Date.now() + timeoutMs;
  for (let attempt = 0; ; attempt += 1) {
    try {
      mine.created = Date.now();
      writeFileSync(path, JSON.stringify(mine), { flag: 'wx' });
      break;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') {
        throw new FileError(`cannot create the lock file ${path}.`);
      }
    }
    const holder = readLock(path);
    if (isStale(path, holder, staleMs)) {
      takeOver(path, holder);
      continue;
    }
    if (Date.now() > deadline) {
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
    if (readLock(path)?.token === mine.token) {
      try {
        unlinkSync(path);
      } catch {
        // A lock left behind is taken over as stale by the next call.
      }
    }
  }
}
