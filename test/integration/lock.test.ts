// The lock and the atomic replace, run in-process against the real file system.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FileError } from '../../src/io/errors';
import { replaceFile } from '../../src/io/files';
import { lockPathFor, withLock } from '../../src/io/lock';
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
