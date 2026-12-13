import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { hostname } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { lockPathFor } from '../../src/io/lock';
import { runCli } from '../helpers/cli';
import { tempDir, writeFiles } from '../helpers/tmp';

const E = (id: string, status = 'status: open', title = `Finding ${id}`) => `  - id: ${id}
    title: ${title}
    type: bug
    ${status}
    severity: low
    area: web
    files: []
    finding: Something is off.
    trigger: When touched.
    logged: 2026-12-01
`;

const WONTFIX = E('TODO-5', 'status: wontfix\n    resolution: Tolerated.', 'Caf\u00e9 menu');

const LOG = `version: 1
next_id: 7
todos:
${E('TODO-1')}${E('TODO-2', 'status: blocked\n    blocked_by: [TODO-1]\n    blocked_reason: Waits.')}${E('TODO-3', 'status: blocked\n    blocked_by: [TODO-1, TODO-4]\n    blocked_reason: Waits.')}${E('TODO-4')}${WONTFIX}`;

function project(log = LOG): string {
  const dir = tempDir();
  mkdirSync(join(dir, '.git'));
  writeFiles(dir, { 'TODO.yaml': log });
  return dir;
}

const read = (dir: string) => readFileSync(join(dir, 'TODO.yaml'), 'utf8');

describe('offscope resolve', () => {
  it('deletes the entry, unblocks what waited on it and reports every change', async () => {
    const dir = project();
    const result = await runCli(['resolve', 'TODO-1'], dir);
    expect(result).toEqual({
      code: 0,
      stdout: [
        'Resolved TODO-1: "Finding TODO-1"',
        'TODO-2 is open now: TODO-1 was its last blocker.',
        'TODO-3 no longer waits for TODO-1; still blocked by TODO-4.',
        '',
      ].join('\n'),
      stderr: '',
    });
    expect(read(dir)).toBe(`version: 1
next_id: 7
todos:
${E('TODO-2')}${E('TODO-3', 'status: blocked\n    blocked_by: [TODO-4]\n    blocked_reason: Waits.')}${E('TODO-4')}${WONTFIX}`);
  });

  it('resolves several ids at once and names a wontfix decision', async () => {
    const dir = project(
      LOG.replace('blocked_by: [TODO-1, TODO-4]', 'blocked_by: [TODO-1, TODO-2]'),
    );
    const result = await runCli(['resolve', 'TODO-5', 'TODO-1', 'TODO-2', 'TODO-1'], dir);
    expect(result.code).toBe(0);
    expect(result.stdout).toBe(
      [
        'Resolved TODO-1: "Finding TODO-1"',
        'Resolved TODO-2: "Finding TODO-2"',
        'Resolved TODO-5 (a wontfix decision): "Caf\\u00e9 menu"',
        'TODO-3 is open now: TODO-1, TODO-2 were its last blockers.',
        '',
      ].join('\n'),
    );
    expect(read(dir)).toBe(`version: 1\nnext_id: 7\ntodos:\n${E('TODO-3')}${E('TODO-4')}`);
  });

  it.each([
    [
      'TODO-6',
      'offscope: TODO-6 is not in TODO.yaml: it was resolved already, or the id is mistyped. Nothing was resolved.',
    ],
    [
      'TODO-7',
      'offscope: TODO-7 is not in TODO.yaml: that id was never issued (next_id is 7). Nothing was resolved.',
    ],
    [
      'BUG-1',
      "offscope: BUG-1 is not in TODO.yaml: this log's ids start with TODO. Nothing was resolved.",
    ],
  ])('refuses the whole call for an unknown id (%s, exit 1)', async (id, message) => {
    const dir = project();
    const result = await runCli(['resolve', 'TODO-1', id], dir);
    expect(result).toEqual({ code: 1, stdout: '', stderr: `${message}\n` });
    expect(read(dir)).toBe(LOG);
  });

  it.each([
    [[], 'offscope: resolve needs the ids of the entries to resolve, such as TODO-7.'],
    [['7'], 'offscope: "7" is not an id; write it as in the log, such as TODO-7.'],
    [['todo-1'], 'offscope: "todo-1" is not an id; write it as in the log, such as TODO-7.'],
  ])('is a usage error for %j (exit 2)', async (args, message) => {
    const dir = project();
    const result = await runCli(['resolve', ...args], dir);
    expect(result).toEqual({ code: 2, stdout: '', stderr: `${message}\n` });
    expect(read(dir)).toBe(LOG);
  });

  it('refuses a log that has errors', async () => {
    const broken = LOG.replace('severity: low', 'severity: urgent');
    const dir = project(broken);
    const result = await runCli(['resolve', 'TODO-1'], dir);
    expect(result.code).toBe(1);
    expect(result.stderr).toContain('[entry-invalid-field]');
    expect(result.stderr).toContain('Nothing was resolved.');
    expect(read(dir)).toBe(broken);
  });

  it('refuses a layout it cannot edit line by line, without writing', async () => {
    const flow = `version: 1\nnext_id: 3\ntodos:\n${E('TODO-1')}  - {id: TODO-2, title: T, type: bug, status: blocked, blocked_by: [TODO-1], blocked_reason: W, severity: low, area: x, files: [], finding: F, trigger: T, logged: 2026-12-01}\n`;
    const dir = project(flow);
    const result = await runCli(['resolve', 'TODO-1'], dir);
    expect(result).toEqual({
      code: 1,
      stdout: '',
      stderr:
        'offscope: cannot edit TODO.yaml safely: TODO-2 is written in flow style ({...}). Make the change by hand and run "offscope check"; nothing was resolved.\n',
    });
    expect(read(dir)).toBe(flow);
  });

  it.each([
    [
      'an alias to the deleted entry',
      E('TODO-1', undefined, '&t Shared') + E('TODO-2', undefined, '*t'),
    ],
    [
      'a "|+" scalar that ends right before the deleted entry',
      E('TODO-1').replace(
        '    finding: Something is off.\n    trigger: When touched.\n    logged: 2026-12-01\n',
        '    trigger: When touched.\n    logged: 2026-12-01\n    finding: |+\n      Something is off.\n\n',
      ) + E('TODO-2'),
    ],
  ])('refuses an edit that would not read back as intended (%s)', async (_name, body) => {
    const log = `version: 1\nnext_id: 3\ntodos:\n${body}`;
    const dir = project(log);
    const result = await runCli(['resolve', body.includes('&t') ? 'TODO-1' : 'TODO-2'], dir);
    expect(result.code).toBe(1);
    expect(result.stderr).toContain('cannot edit TODO.yaml safely: the result would not read back');
    expect(read(dir)).toBe(log);
  });

  it('takes over a lock whose process is gone', async () => {
    const dir = project();
    const file = join(dir, 'TODO.yaml');
    const lock = lockPathFor(file);
    // The pid of a process that has exited.
    const dead = Number(
      execFileSync(process.execPath, ['-e', 'process.stdout.write(String(process.pid))']),
    );
    mkdirSync(join(lock, '..'), { recursive: true });
    writeFileSync(
      lock,
      JSON.stringify({ pid: dead, hostname: hostname(), created: Date.now(), token: 'stale' }),
    );
    const result = await runCli(['resolve', 'TODO-1'], dir);
    expect(result.code).toBe(0);
    expect(existsSync(lock)).toBe(false);
  });
});
