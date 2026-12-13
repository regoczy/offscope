// The lock and the atomic replace, run in-process against the real file system.
import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FileError } from '../../src/io/errors';
import { replaceFile } from '../../src/io/files';
import { lockDirectory, lockPathFor, takeOver, withLock } from '../../src/io/lock';
import { tempDir, writeFiles } from '../helpers/tmp';

describe('withLock', () => {
  it('runs one holder at a time and removes its lock afterwards', async () => {
    const dir = tempDir();
    const locks = join(dir, 'locks');
    const file = join(dir, 'TODO.yaml');
    writeFiles(dir, { 'TODO.yaml': '' });
    const order: string[] = [];
    const hold = (name: string) =>
      withLock(
        file,
        'TODO.yaml',
        async () => {
          order.push(`${name}+`);
          await new Promise((r) => setTimeout(r, 50));
          order.push(`${name}-`);
        },
        { dir: locks },
      );
    await Promise.all([hold('a'), hold('b'), hold('c')]);
    expect(order).toHaveLength(6);
    for (let i = 0; i < 6; i += 2) expect(order[i]?.[0]).toBe(order[i + 1]?.[0]);
    expect(readdirSync(locks)).toEqual([]);
  });

  it('gives up after the timeout while a live process holds the lock', async () => {
    const dir = tempDir();
    const locks = join(dir, 'locks');
    const file = join(dir, 'TODO.yaml');
    await withLock(
      file,
      'TODO.yaml',
      async () => {
        await expect(
          withLock(file, 'TODO.yaml', () => 'never', { dir: locks, timeoutMs: 200 }),
        ).rejects.toThrow(FileError);
      },
      { dir: locks },
    );
  });

  it('takes over a lock that is older than the stale age', async () => {
    const dir = tempDir();
    const locks = join(dir, 'locks');
    const file = join(dir, 'TODO.yaml');
    mkdirSync(locks);
    const lock = lockPathFor(file, locks);
    writeFileSync(
      lock,
      JSON.stringify({
        pid: process.pid,
        hostname: 'elsewhere',
        created: Date.now() - 60_000,
        token: 'old',
      }),
    );
    expect(await withLock(file, 'TODO.yaml', () => 'ran', { dir: locks })).toBe('ran');
    expect(existsSync(lock)).toBe(false);
  });

  it('releases the lock when the work fails', async () => {
    const dir = tempDir();
    const locks = join(dir, 'locks');
    const file = join(dir, 'TODO.yaml');
    await expect(
      withLock(file, 'TODO.yaml', () => Promise.reject(new Error('boom')), { dir: locks }),
    ).rejects.toThrow('boom');
    expect(readdirSync(locks)).toEqual([]);
  });

  it('uses one lock per file, whatever the spelling of its path', () => {
    const dir = tempDir();
    writeFiles(dir, { 'TODO.yaml': '' });
    expect(lockPathFor(join(dir, 'TODO.yaml'))).toBe(lockPathFor(join(dir, '.', 'TODO.yaml')));
    expect(lockPathFor(join(dir, 'TODO.yaml'))).not.toBe(lockPathFor(join(dir, 'other.yaml')));
  });
});

describe('replaceFile', () => {
  it('replaces the content and leaves no temporary file', async () => {
    const dir = tempDir();
    writeFiles(dir, { 'TODO.yaml': 'old\n' });
    await replaceFile(join(dir, 'TODO.yaml'), 'new\r\n');
    expect(readFileSync(join(dir, 'TODO.yaml'), 'utf8')).toBe('new\r\n');
    expect(readdirSync(dir)).toEqual(['TODO.yaml']);
  });

  it('fails without a trace when the target cannot be replaced', async () => {
    const dir = tempDir();
    mkdirSync(join(dir, 'TODO.yaml', 'inside'), { recursive: true });
    await expect(replaceFile(join(dir, 'TODO.yaml'), 'new\n', 'TODO.yaml')).rejects.toThrow(
      /^cannot write TODO\.yaml: .*; it is unchanged\.$/,
    );
    expect(readdirSync(dir)).toEqual(['TODO.yaml']);
  });
});

describe('withLock (R1 regressions)', () => {
  it('waits out a permission error while creating the lock, as Windows reports one under contention (F8)', async () => {
    const dir = tempDir();
    const file = join(dir, 'TODO.yaml');
    let calls = 0;
    const create = (path: string, content: string) => {
      calls += 1;
      if (calls <= 2) throw Object.assign(new Error('busy'), { code: 'EPERM' });
      writeFileSync(path, content, { flag: 'wx' });
    };
    expect(
      await withLock(file, 'TODO.yaml', () => 'ran', { dir: join(dir, 'locks'), create }),
    ).toBe('ran');
    expect(calls).toBe(3);
  });

  it('fails at once on a create error that waiting cannot cure, and names it (F8)', async () => {
    const dir = tempDir();
    const create = () => {
      throw Object.assign(new Error('full'), { code: 'ENOSPC' });
    };
    await expect(
      withLock(join(dir, 'TODO.yaml'), 'TODO.yaml', () => 'never', {
        dir: join(dir, 'locks'),
        create,
        timeoutMs: 60_000,
      }),
    ).rejects.toThrow(/^cannot create the lock file .*: ENOSPC\.$/);
  });

  it('reports a lasting permission error after the timeout, not as a held lock (F8)', async () => {
    const dir = tempDir();
    const create = () => {
      throw Object.assign(new Error('denied'), { code: 'EACCES' });
    };
    await expect(
      withLock(join(dir, 'TODO.yaml'), 'TODO.yaml', () => 'never', {
        dir: join(dir, 'locks'),
        create,
        timeoutMs: 100,
      }),
    ).rejects.toThrow(/^cannot create the lock file .*: permission denied\.$/);
  });
});

describe('takeOver (R1 F9)', () => {
  const content = (token: string, created: number) =>
    JSON.stringify({ pid: process.pid, hostname: 'elsewhere', created, token });

  it('never deletes a fresh lock that replaced the stale one', () => {
    const dir = tempDir();
    const lock = join(dir, 'x.lock');
    writeFileSync(lock, content('fresh', Date.now()));
    expect(takeOver(lock, 30_000)).toBe(true);
    expect(JSON.parse(readFileSync(lock, 'utf8'))).toMatchObject({ token: 'fresh' });
    expect(existsSync(`${lock}.takeover`)).toBe(false);
  });

  it('deletes a lock that is still stale', () => {
    const dir = tempDir();
    const lock = join(dir, 'x.lock');
    writeFileSync(lock, content('old', Date.now() - 60_000));
    expect(takeOver(lock, 30_000)).toBe(true);
    expect(existsSync(lock)).toBe(false);
  });

  it('leaves the lock alone while another process takes over, and clears a dead takeover', () => {
    const dir = tempDir();
    const lock = join(dir, 'x.lock');
    writeFileSync(lock, content('old', Date.now() - 60_000));
    writeFileSync(`${lock}.takeover`, '12345');
    expect(takeOver(lock, 30_000)).toBe(false);
    expect(existsSync(lock)).toBe(true);
    const past = new Date(Date.now() - 10_000);
    utimesSync(`${lock}.takeover`, past, past);
    expect(takeOver(lock, 30_000)).toBe(false);
    expect(existsSync(`${lock}.takeover`)).toBe(false);
    expect(takeOver(lock, 30_000)).toBe(true);
    expect(existsSync(lock)).toBe(false);
  });
});

describe('lockDirectory (R1 F10)', () => {
  it('is per user and private', async () => {
    const dir = lockDirectory();
    expect(dirname(dir)).not.toBe(join(tmpdir(), 'offscope'));
    expect(basename(dirname(dir))).toMatch(/^offscope-[A-Za-z0-9._-]+$/);
    const file = join(tempDir(), 'TODO.yaml');
    await withLock(file, 'TODO.yaml', () => undefined);
    if (process.platform !== 'win32') {
      expect(statSync(dir).mode & 0o777).toBe(0o700);
    }
  });
});

describe('replaceFile (R1 F22)', () => {
  it('removes temporary files that a killed offscope process left behind', async () => {
    const dir = tempDir();
    const dead = Number(
      execFileSync(process.execPath, ['-e', 'process.stdout.write(String(process.pid))']),
    );
    writeFiles(dir, {
      'TODO.yaml': 'old\n',
      [`.TODO.yaml.offscope-${dead}-0badc0de.tmp`]: 'half',
      [`.TODO.yaml.offscope-${process.pid}-0123abcd.tmp`]: 'ours, in progress',
      '.other.yaml.offscope-1-0badc0de.tmp': 'not this log',
    });
    await replaceFile(join(dir, 'TODO.yaml'), 'new\n');
    expect(readdirSync(dir).sort()).toEqual(
      [
        `.TODO.yaml.offscope-${process.pid}-0123abcd.tmp`,
        '.other.yaml.offscope-1-0badc0de.tmp',
        'TODO.yaml',
      ].sort(),
    );
  });
});
