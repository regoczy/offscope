// The write sequence (src/commands/write.ts) in-process, with plans that misbehave on purpose.
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { describePath, editLog, firstDifference } from '../../src/commands/write';
import type { CommandContext } from '../../src/commands/context';
import { emptyLog } from '../../src/core/template';
import { RefusedError } from '../../src/io/errors';
import { tempDir } from '../helpers/tmp';

function setup() {
  const dir = tempDir();
  mkdirSync(join(dir, '.git'));
  const file = join(dir, 'TODO.yaml');
  writeFileSync(file, emptyLog());
  const errors: string[] = [];
  const ctx: CommandContext = {
    cwd: dir,
    now: new Date(),
    out: () => undefined,
    err: (text) => errors.push(text),
    readStdin: () => Promise.resolve(null),
  };
  return { dir, file, ctx, errors };
}

const bumped = (text: string) => ({
  text: text.replace('next_id: 1', 'next_id: 2'),
  expected: { version: 1, next_id: 2, todos: [] },
});

describe('editLog', () => {
  it('refuses when another program changes the file between the check and the replace', async () => {
    const { file, ctx } = setup();
    const edited = emptyLog().replace('todos: []', 'todos: [] # an editor was here');
    const result = editLog(
      ctx,
      undefined,
      'added',
      ({ text }) => {
        writeFileSync(file, edited);
        return bumped(text);
      },
      () => undefined,
    );
    await expect(result).rejects.toThrow(
      new RefusedError(
        'TODO.yaml was changed by another program while offscope was editing it. Nothing was added; run the command again.',
      ),
    );
    expect(readFileSync(file, 'utf8')).toBe(edited);
  });

  it('names the first value that would not read back as intended', async () => {
    const { file, ctx } = setup();
    const result = editLog(
      ctx,
      undefined,
      'resolved',
      ({ text }) => ({ ...bumped(text), expected: { version: 1, next_id: 3, todos: [] } }),
      () => undefined,
    );
    await expect(result).rejects.toThrow(/would not read back as intended \(next_id differs\)/);
    expect(readFileSync(file, 'utf8')).toBe(emptyLog());
  });

  it('replaces the file when everything holds, leaving no temporary file', async () => {
    const { dir, file, ctx } = setup();
    await editLog(
      ctx,
      undefined,
      'added',
      ({ text }) => bumped(text),
      () => undefined,
    );
    expect(readFileSync(file, 'utf8')).toBe(emptyLog().replace('next_id: 1', 'next_id: 2'));
    expect(readdirSync(dir).filter((n) => n.endsWith('.tmp'))).toEqual([]);
  });
});

describe('firstDifference', () => {
  it('finds the path of the first difference', () => {
    const a = { todos: [{ id: 'TODO-1', finding: 'x' }], next_id: 2 };
    expect(firstDifference(a, structuredClone(a))).toBeNull();
    expect(firstDifference(a, { ...a, todos: [{ id: 'TODO-1', finding: 'y' }] })).toEqual([
      'todos',
      0,
      'finding',
    ]);
    expect(firstDifference(a, { todos: a.todos })).toEqual(['next_id']);
    expect(firstDifference(a, { ...a, todos: [] })).toEqual(['todos', 0]);
    expect(describePath(['todos', 3, 'finding'])).toBe('todos[3].finding');
    expect(describePath([])).toBe('the whole file');
  });
});
