import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import * as prettier from 'prettier';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { emptyLog, LOG_HEADER } from '../../src/core/template';
import { runCli } from '../helpers/cli';
import { commitAll, git, gitEnv, initRepo } from '../helpers/git';
import { tempDir, writeFiles } from '../helpers/tmp';

const INPUT = `title: Export button stays enabled while an export is running
type: bug
severity: medium
area: web
files:
  - src/a.ts
finding: A second click starts a parallel export; both finish and the later one overwrites the download.
trigger: The next change to the export flow.
`;

/** A directory with an empty log; `.git` marks the root without being a repository. */
function project(log = emptyLog()): string {
  const dir = tempDir();
  mkdirSync(join(dir, '.git'));
  writeFiles(dir, { 'src/a.ts': '', 'TODO.yaml': log });
  return dir;
}

const read = (dir: string, name = 'TODO.yaml') => readFileSync(join(dir, name), 'utf8');

describe('offscope add', () => {
  it('adds the entry from stdin and prints only its id', async () => {
    const dir = project();
    const result = await runCli(['add'], dir, {}, INPUT);
    expect(result).toEqual({ code: 0, stdout: 'TODO-1\n', stderr: '' });
    const today = new Date();
    const date = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    expect(read(dir)).toBe(
      emptyLog()
        .replace('next_id: 1', 'next_id: 2')
        .replace(
          'todos: []\n',
          `todos:
  - id: TODO-1
    title: Export button stays enabled while an export is running
    type: bug
    status: open
    severity: medium
    area: web
    files:
      - src/a.ts
    finding: >-
      A second click starts a parallel export; both finish and the later one
      overwrites the download.
    trigger: >-
      The next change to the export flow.
    logged: ${date}
`,
        ),
    );
    expect((await runCli(['check', '--strict'], dir)).code).toBe(0);
  });

  it('reads JSON from --from and numbers on from next_id', async () => {
    const dir = project(emptyLog().replace('next_id: 1', 'next_id: 41'));
    writeFiles(dir, {
      'entry.json': JSON.stringify({
        title: 'Retry policy is duplicated',
        type: 'improvement',
        severity: 'low',
        area: 'api',
        files: [],
        finding: 'Two clients define the same constants.',
        trigger: 'When either client is touched.',
        notes: 'Extract them.',
      }),
    });
    const result = await runCli(['add', '--from', 'entry.json'], dir);
    expect(result).toEqual({ code: 0, stdout: 'TODO-41\n', stderr: '' });
    expect(read(dir)).toContain('next_id: 42\n');
    expect(read(dir)).toContain('    notes: >-\n      Extract them.\n');
  });

  it('accepts the options before the command', async () => {
    const dir = project();
    writeFiles(dir, { 'in.yaml': INPUT, 'logs/TODO.yaml': emptyLog() });
    const result = await runCli(['--from', 'in.yaml', '--file', 'logs/TODO.yaml', 'add'], dir);
    expect(result.stdout).toBe('TODO-1\n');
    expect(read(dir, 'logs/TODO.yaml')).toContain('id: TODO-1');
    expect(read(dir)).toBe(emptyLog());
  });

  it('prints a missing path as a warning on stderr and still adds the entry', async () => {
    const dir = project();
    const result = await runCli(['add'], dir, {}, INPUT.replace('src/a.ts', 'src/gone.ts'));
    expect(result.code).toBe(0);
    expect(result.stdout).toBe('TODO-1\n');
    expect(result.stderr).toBe(
      'stdin: warning: the path "src/gone.ts" does not exist (paths are matched with exact case). [path-missing]\n  Update the path if the file moved; if the finding went away with the file, resolve the entry.\n',
    );
  });

  it.each([
    [
      'a missing field',
      INPUT.replace('type: bug\n', ''),
      'stdin: error: required field "type" is missing. [entry-missing-field]',
    ],
    [
      'an unknown field',
      `${INPUT}priority: high\n`,
      'stdin: error: unknown field "priority". [entry-unknown-field]',
    ],
    [
      'a status that does not exist',
      `${INPUT}status: done\n`,
      'stdin: error: status is "done", but there is no such status',
    ],
    [
      'a blocker that does not exist',
      `${INPUT}status: blocked\nblocked_by: [TODO-7]\nblocked_reason: Waits.\n`,
      'stdin: error: blocked_by references TODO-7, an id that was never issued',
    ],
    ['an id', `id: TODO-9\n${INPUT}`, 'offscope: stdin sets "id"; add assigns the id'],
    [
      'id and logged',
      `${INPUT}id: TODO-9\nlogged: 2026-01-01\n`,
      'offscope: stdin sets "id" and "logged"',
    ],
    ['a list', '- title: x\n', 'offscope: stdin is a list; add expects one entry as a mapping'],
    ['invalid YAML', 'title: [x\n', 'offscope: stdin is not valid YAML or JSON (line '],
  ])('refuses %s (exit 1) and leaves the log as it was', async (_name, input, message) => {
    const dir = project();
    const result = await runCli(['add'], dir, {}, input);
    expect(result.code).toBe(1);
    expect(result.stdout).toBe('');
    expect(result.stderr).toContain(message);
    expect(read(dir)).toBe(emptyLog());
  });

  it('ends an input error report with a summary line', async () => {
    const dir = project();
    const result = await runCli(['add'], dir, {}, 'title: Only a title\n');
    expect(result.stderr.split('\n').at(-2)).toBe(
      'offscope: the entry was not added (6 errors); TODO.yaml is unchanged.',
    );
  });

  it('is a usage error without input (exit 2)', async () => {
    const dir = project();
    const result = await runCli(['add'], dir, {}, '  \n');
    expect(result).toEqual({
      code: 2,
      stdout: '',
      stderr:
        'offscope: stdin is empty; add expects one entry as a YAML or JSON mapping. Run "offscope add --help".\n',
    });
    expect((await runCli(['add', '--from', 'nope.yaml'], dir)).stderr).toBe(
      'offscope: cannot read nope.yaml: no such file\n',
    );
    expect((await runCli(['add', 'extra'], dir, {}, INPUT)).code).toBe(2);
  });

  it('refuses a log that has errors, listing them', async () => {
    const dir = project(emptyLog().replace('next_id: 1', 'next_id: 0'));
    const result = await runCli(['add'], dir, {}, INPUT);
    expect(result.code).toBe(1);
    expect(result.stderr).toBe(
      [
        `TODO.yaml:${LOG_HEADER.length + 2}: error: "next_id" is 0; expected a whole number of at least 1. [next-id-invalid]`,
        '  Set it to one more than the highest id ever issued in this log (check git history: ids are never reused).',
        'offscope: TODO.yaml has 1 error; fix them first ("offscope check" lists them). Nothing was added.',
        '',
      ].join('\n'),
    );
    expect(read(dir)).toBe(emptyLog().replace('next_id: 1', 'next_id: 0'));
  });

  it('refuses to reuse an id when next_id was lowered since HEAD', async () => {
    const dir = tempDir();
    initRepo(dir);
    writeFiles(dir, {
      'src/a.ts': '',
      'TODO.yaml': emptyLog().replace('next_id: 1', 'next_id: 5'),
    });
    commitAll(dir, 'log');
    writeFiles(dir, { 'TODO.yaml': emptyLog().replace('next_id: 1', 'next_id: 3') });
    const result = await runCli(['add'], dir, gitEnv(), INPUT);
    expect(result.code).toBe(1);
    expect(result.stderr).toContain('[baseline-next-id-lowered]');
  });

  it('changes only the next_id line and adds the entry lines (git diff)', async () => {
    const dir = tempDir();
    initRepo(dir);
    writeFiles(dir, { 'src/a.ts': '', 'TODO.yaml': emptyLog() });
    await runCli(['add'], dir, gitEnv(), INPUT);
    commitAll(dir, 'first entry');
    const before = read(dir);
    expect((await runCli(['add'], dir, gitEnv(), INPUT.replace('Export', 'Import'))).code).toBe(0);
    const diff = git(dir, ['diff', '--unified=0', '--no-color', '--', 'TODO.yaml'])
      .split('\n')
      .filter((l) => /^[-+](?![-+]{2} )/.test(l));
    expect(diff.filter((l) => l.startsWith('-'))).toEqual(['-next_id: 2']);
    const added = diff.filter((l) => l.startsWith('+'));
    expect(added[0]).toBe('+next_id: 3');
    expect(added[1]).toBe('+  - id: TODO-2');
    expect(added.at(-1)).toMatch(/^\+ {4}logged: \d{4}-\d{2}-\d{2}$/);
    expect(read(dir).startsWith(before.replace('next_id: 2', 'next_id: 3'))).toBe(true);
  });

  it('writes a log that prettier leaves as it is (default options)', async () => {
    const dir = project();
    await runCli(['add'], dir, {}, INPUT);
    const awkward = {
      title: 'Fix "quotes": and C# #tags',
      type: 'improvement',
      status: 'blocked',
      blocked_by: ['TODO-1'],
      blocked_reason: "It's - honestly - waiting: on TODO-1",
      severity: 'high',
      area: '123',
      files: ['src/a.ts'],
      finding: `First paragraph with a long line ${'that wraps '.repeat(12)}\n\n  indented: code\nlast`,
      trigger: '- starts with a dash',
      notes: 'Árvíztűrő tükörfúrógép',
    };
    expect((await runCli(['add'], dir, {}, JSON.stringify(awkward))).code).toBe(0);
    const text = read(dir);
    expect(await prettier.format(text, { parser: 'yaml' })).toBe(text);
  });

  it('gives parallel calls distinct consecutive ids', async () => {
    const dir = project();
    const count = 8;
    const results = await Promise.all(
      Array.from({ length: count }, (_, i) =>
        runCli(['add'], dir, {}, INPUT.replace('Export button', `Button ${i}`)),
      ),
    );
    expect(results.map((r) => r.code)).toEqual(Array<number>(count).fill(0));
    const ids = results
      .map((r) => r.stdout.trim())
      .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
    expect(ids).toEqual(Array.from({ length: count }, (_, i) => `TODO-${i + 1}`));
    const log = read(dir);
    expect(log).toContain(`next_id: ${count + 1}\n`);
    expect(log.match(/^ {2}- id: /gm)).toHaveLength(count);
    expect((await runCli(['check', '--strict'], dir)).code).toBe(0);
    expect(readdirSync(dir).filter((n) => n.endsWith('.tmp'))).toEqual([]);
  });

  it('keeps CRLF line endings', async () => {
    const dir = project(emptyLog().replace(/\n/g, '\r\n'));
    expect((await runCli(['add'], dir, {}, INPUT)).code).toBe(0);
    const text = read(dir);
    expect(
      text.split('\n').every((line, i, all) => i === all.length - 1 || line.endsWith('\r')),
    ).toBe(true);
  });
});

describe('offscope add (R1 regressions)', () => {
  it('refuses a status without a value instead of making it open (F18)', async () => {
    const dir = project();
    const result = await runCli(['add'], dir, {}, `${INPUT}status:\n`);
    expect(result.code).toBe(1);
    expect(result.stderr).toContain('stdin: error: "status" is empty');
    expect(read(dir)).toBe(emptyLog());
  });

  it('refuses input that is not UTF-8 (F1)', async () => {
    const dir = project();
    const input = Buffer.concat([
      Buffer.from(INPUT),
      Buffer.from('notes: caf'),
      Buffer.from([0xe9, 0x0a]),
    ]);
    const result = await runCli(['add'], dir, {}, input);
    expect(result.code).toBe(1);
    expect(result.stderr).toBe(
      'offscope: stdin is not valid UTF-8 (line 9); write the entry as UTF-8 text. Nothing was added.\n',
    );
    expect(read(dir)).toBe(emptyLog());
  });

  it('refuses a log that is not UTF-8 and leaves its bytes as they are (F1)', async () => {
    const bytes = Buffer.concat([
      Buffer.from('# caf'),
      Buffer.from([0xe9]),
      Buffer.from('\nversion: 1\nnext_id: 1\ntodos: []\n'),
    ]);
    const dir = project();
    writeFileSync(join(dir, 'TODO.yaml'), bytes);
    const result = await runCli(['add'], dir, {}, INPUT);
    expect(result.code).toBe(1);
    expect(result.stderr).toContain('TODO.yaml:1: error: the file is not valid UTF-8');
    expect(readFileSync(join(dir, 'TODO.yaml')).equals(bytes)).toBe(true);
  });

  it('keeps a byte order mark and every other byte outside the edit', async () => {
    const log = `\uFEFF# Caf\u00e9 \u00b7 header\n${emptyLog().split('\n').slice(LOG_HEADER.length).join('\n')}`;
    const dir = project(log);
    expect((await runCli(['add'], dir, {}, INPUT)).code).toBe(0);
    const after = readFileSync(join(dir, 'TODO.yaml'));
    expect(after.subarray(0, 3)).toEqual(Buffer.from([0xef, 0xbb, 0xbf]));
    expect(
      after
        .toString('utf8')
        .startsWith(log.replace('next_id: 1', 'next_id: 2').replace(/todos: \[\]\n$/, 'todos:\n')),
    ).toBe(true);
  });

  it('escapes what the YAML parser quotes from the input (F5)', async () => {
    const dir = project();
    const result = await runCli(['add'], dir, {}, 'x: >\u001b[2J\u001b[31mPWN\n');
    expect(result.code).toBe(1);
    expect(result.stderr).toMatch(/^offscope: stdin is not valid YAML or JSON/);
    expect(result.stderr).toMatch(/^[\x20-\x7e\n]*$/);
    expect(result.stderr).toContain('\\u001b[2J');
  });

  it('names the field when the input cannot be written to read back as given (F19)', async () => {
    const dir = project();
    const input = JSON.stringify({
      ...parse(INPUT),
      finding: 'Pasted \u001b[31moutput\n \nwith a line of one space',
    });
    const result = await runCli(['add'], dir, {}, input);
    expect(result.code).toBe(1);
    expect(result.stderr).toContain('cannot add the entry: its field "finding" cannot be written');
    expect(read(dir)).toBe(emptyLog());
  });

  it('writes a date that check accepts in every time zone (F3)', async () => {
    const dir = project();
    // UTC+14 and UTC-12: their local dates always differ by one or two days.
    const added = await runCli(['add'], dir, { TZ: 'Pacific/Kiritimati' }, INPUT);
    expect(added.code).toBe(0);
    const checked = await runCli(['check', '--strict'], dir, { TZ: 'Etc/GMT+12' });
    expect(checked).toMatchObject({ code: 0, stderr: '' });
  });
});

describe('offscope add: entries that share a path', () => {
  const existing = (id: string, files: string, status = 'open') => `  - id: ${id}
    title: Finding ${id}
    type: bug
    status: ${status}
    severity: low
    area: web
    files: ${files}
    finding: Something is off.
    trigger: When touched.
    logged: 2026-12-01
`;

  it('names them on stderr, wontfix decisions included; stdout stays the id', async () => {
    const log = `version: 1\nnext_id: 4\ntodos:\n${existing('TODO-1', '[src/a.ts, src/b.ts]')}${existing('TODO-2', '[src]', 'wontfix\n    resolution: Tolerated.')}${existing('TODO-3', '[web/x.ts]')}`;
    const dir = project(log);
    writeFiles(dir, { 'src/b.ts': '', 'web/x.ts': '' });
    const result = await runCli(['add'], dir, {}, INPUT);
    expect(result).toEqual({
      code: 0,
      stdout: 'TODO-4\n',
      stderr: [
        'Note: TODO-4 shares paths with 2 existing entries. If it records the same finding, run "offscope resolve TODO-4" and keep the older entry.',
        '  TODO-1 (open) "Finding TODO-1": "src/a.ts"',
        '  TODO-2 (wontfix) "Finding TODO-2": "src" - a wontfix decision: this finding is deliberately left as it is.',
        '',
      ].join('\n'),
    });
  });

  it('says nothing when no path is shared', async () => {
    const log = `version: 1\nnext_id: 2\ntodos:\n${existing('TODO-1', '[src/ab.ts]')}`;
    const dir = project(log);
    writeFiles(dir, { 'src/ab.ts': '' });
    expect(await runCli(['add'], dir, {}, INPUT)).toEqual({
      code: 0,
      stdout: 'TODO-2\n',
      stderr: '',
    });
  });
});
