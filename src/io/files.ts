/** Reading and replacing the log file, and turning file-system errors into one-line messages. */
import { randomBytes } from 'node:crypto';
import {
  chmodSync,
  closeSync,
  fsyncSync,
  openSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import type { EncodingProblem } from '../core/validate';
import { FileError } from './errors';
import { processAlive } from './process';

/** A file's content: its text, or why its bytes are not UTF-8 (then `text` is empty). */
export interface FileContent {
  text: string;
  encoding: EncodingProblem | null;
}

const LINE_FEED = 0x0a;

/**
 * Decodes UTF-8 strictly: a byte sequence that is not UTF-8 is reported, never replaced, so that
 * an edit cannot silently change bytes it does not touch. A byte order mark is kept in the text.
 */
export function decodeUtf8(bytes: Uint8Array): FileContent {
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
  try {
    return { text: decoder.decode(bytes), encoding: null };
  } catch {
    const utf16 =
      (bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff);
    // A line feed byte never occurs inside a multi-byte sequence: decode line by line to find it.
    let line = 1;
    let start = 0;
    for (let i = 0; i <= bytes.length; i += 1) {
      if (i < bytes.length && bytes[i] !== LINE_FEED) continue;
      try {
        decoder.decode(bytes.subarray(start, i));
      } catch {
        return { text: '', encoding: { utf16, line: utf16 ? null : line } };
      }
      line += 1;
      start = i + 1;
    }
    return { text: '', encoding: { utf16, line: null } };
  }
}

function readBytes(path: string, shown: string): Buffer {
  try {
    return readFileSync(path);
  } catch (error) {
    throw new FileError(`cannot read ${shown}: ${describeFsError(error)}`);
  }
}

/** Reads a file as bytes (the input of `add`); `shown` is how error messages name it. */
export function readInputFile(path: string, shown = path): Buffer {
  return readBytes(path, shown);
}

/** Reads the log file; `shown` is how error messages name it. */
export function readLogFile(path: string, shown = path): FileContent {
  return decodeUtf8(readBytes(path, shown));
}

/** The pid in the name of a temporary file of `replaceFile` for the file `name`, or null. */
function tempFilePid(entry: string, name: string): number | null {
  const prefix = `.${name}.offscope-`;
  if (!entry.startsWith(prefix) || !entry.endsWith('.tmp')) return null;
  const match = /^(\d+)-[0-9a-f]{8}$/.exec(entry.slice(prefix.length, -4));
  return match ? Number(match[1]) : null;
}

/**
 * Removes temporary files that an earlier offscope process left next to `target` when it was killed
 * between writing and renaming: those whose process no longer runs. Best effort.
 */
function removeLeftovers(target: string) {
  let names: string[];
  try {
    names = readdirSync(dirname(target));
  } catch {
    return;
  }
  for (const name of names) {
    const pid = tempFilePid(name, basename(target));
    if (pid === null || !Number.isSafeInteger(pid) || pid === process.pid || processAlive(pid)) {
      continue;
    }
    try {
      unlinkSync(join(dirname(target), name));
    } catch {
      // Gone already, or not ours to remove.
    }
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
  removeLeftovers(target);
  const temp = join(
    dirname(target),
    `.${basename(target)}.offscope-${process.pid}-${randomBytes(4).toString('hex')}.tmp`,
  );
  try {
    const fd = openSync(temp, 'wx', mode & 0o777);
    try {
      // Unlike a single writeSync call, writeFileSync writes until every byte is written.
      writeFileSync(fd, content, 'utf8');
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

/** Whether two paths name the same existing file (same device and inode, also through links). */
function sameFile(a: string, b: string): boolean {
  try {
    const [x, y] = [statSync(a, { bigint: true }), statSync(b, { bigint: true })];
    return x.dev === y.dev && x.ino === y.ino;
  } catch {
    return false;
  }
}

/**
 * Writes an output file (`render -o`). It must not be the log file itself – a slip of the
 * argument would replace the log with its rendering. A missing parent directory is an error.
 */
export function writeOutputFile(path: string, content: string, shown: string, log: string): void {
  if (sameFile(path, log)) {
    throw new FileError(`${shown} is the log file itself; choose another output file.`);
  }
  try {
    writeFileSync(path, content);
  } catch (error) {
    throw new FileError(`cannot write ${shown}: ${describeFsError(error)}`);
  }
}
