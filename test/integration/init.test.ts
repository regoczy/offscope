import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { emptyLog } from '../../src/core/template';
import { runCli } from '../helpers/cli';
import { tempDir } from '../helpers/tmp';

describe('offscope init', () => {
  it('creates an empty v1 log that passes check', async () => {
    const dir = tempDir();
    const result = await runCli(['init'], dir);
    expect(result).toMatchObject({ code: 0, stderr: '' });
    expect(result.stdout).toContain('Created TODO.yaml.');
    const text = readFileSync(join(dir, 'TODO.yaml'), 'utf8');
    expect(text).toBe(emptyLog());
    expect(text).not.toContain('\r');
    const lines = text.split('\n');
    expect(lines[0]).toBe(
      '# yaml-language-server: $schema=https://raw.githubusercontent.com/regoczy/offscope/main/schema/offscope.v1.schema.json',
    );
    expect(lines.slice(4)).toEqual(['version: 1', 'next_id: 1', 'todos: []', '']);
    expect((await runCli(['check'], dir)).code).toBe(0);
  });

  it('refuses to overwrite an existing log', async () => {
    const dir = tempDir();
    writeFileSync(join(dir, 'TODO.yaml'), 'keep me\n');
    const result = await runCli(['init'], dir);
    expect(result.code).toBe(1);
    expect(result.stderr).toContain('TODO.yaml already exists; nothing was changed.');
    expect(readFileSync(join(dir, 'TODO.yaml'), 'utf8')).toBe('keep me\n');
  });

  it('creates the file in the working directory, not in a parent that has one', async () => {
    const dir = tempDir();
    mkdirSync(join(dir, 'sub'));
    writeFileSync(join(dir, 'TODO.yaml'), emptyLog());
    expect((await runCli(['init'], join(dir, 'sub'))).code).toBe(0);
    expect(readFileSync(join(dir, 'sub', 'TODO.yaml'), 'utf8')).toBe(emptyLog());
  });

  it('honours --file', async () => {
    const dir = tempDir();
    const result = await runCli(['init', '--file', 'docs-log.yaml'], dir);
    expect(result.code).toBe(0);
    expect(readFileSync(join(dir, 'docs-log.yaml'), 'utf8')).toBe(emptyLog());
  });

  it('fails cleanly when the directory does not exist', async () => {
    const dir = tempDir();
    const result = await runCli(['init', '--file', 'missing/TODO.yaml'], dir);
    expect(result.code).toBe(2);
    expect(result.stderr).toBe('offscope: cannot create missing/TODO.yaml: no such file\n');
  });

  it('rejects arguments', async () => {
    const result = await runCli(['init', 'extra'], tempDir());
    expect(result.code).toBe(2);
    expect(result.stderr).toContain('init takes no arguments');
  });
});
