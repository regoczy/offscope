// list, render and schema through the built CLI.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { emptyLog } from '../../src/core/template';
import { runCli } from '../helpers/cli';
import { tempDir, writeFiles } from '../helpers/tmp';

const cp = (...codes: number[]) => String.fromCodePoint(...codes);
const GOLDEN = new URL('../golden/', import.meta.url);

/** Compares with a golden file; OFFSCOPE_UPDATE_GOLDEN=1 rewrites it instead. */
function expectGolden(actual: string, name: string) {
  const file = new URL(name, GOLDEN);
  if (process.env.OFFSCOPE_UPDATE_GOLDEN === '1') writeFileSync(file, actual);
  expect(actual).toBe(readFileSync(file, 'utf8'));
}

const entry = (fields: Record<string, string>) =>
  `  - ${Object.entries({
    type: 'bug',
    status: 'open',
    severity: 'low',
    area: 'web',
    files: '[]',
    finding: 'Something is off.',
    trigger: 'When touched.',
    logged: '2026-12-01',
    ...fields,
  })
    .map(([k, v]) => `${k}: ${v}`)
    .join('\n    ')}\n`;

/** Hostile and non-ASCII text, written as YAML escapes so that the source stays ASCII. */
const HOSTILE_TITLE = '"Retry | policy *is* [dup](http://x) <img src=x> # `code` \\e[31m"';
const UNICODE_TITLE = '"Caf\\u00e9 menu \\u2013 \\u65e5\\u672c"';

const LOG = `version: 1
next_id: 8
todos:
${entry({ id: 'TODO-1', title: 'Export button stays enabled', severity: 'medium', files: '[src/app/export.ts]', notes: '|-\n      Disable the button:\n      - in the component\n      1. then in the service' })}${entry({ id: 'TODO-3', title: HOSTILE_TITLE, type: 'improvement', status: 'blocked\n    blocked_by: [TODO-1]\n    blocked_reason: Waits for the export fix.', area: 'api', files: '[src/gone.ts, "a`b"]' })}${entry({ id: 'TODO-5', title: 'Legacy menu stays', type: 'improvement', status: 'wontfix\n    resolution: Tolerated until the redesign.', files: '[src/app]' })}${entry({ id: 'TODO-6', title: UNICODE_TITLE, severity: 'high', area: 'api' })}`;

function project(log = LOG): string {
  const dir = tempDir();
  mkdirSync(join(dir, '.git'));
  writeFiles(dir, { 'TODO.yaml': log, 'src/app/export.ts': '' });
  return dir;
}

const crlf = (text: string) => text.replace(/\n/g, '\r\n');

describe('offscope list', () => {
  const TABLE = `ID      TYPE         SEVERITY  STATUS   AREA  TITLE
TODO-1  bug          medium    open     web   Export button stays enabled
TODO-3  improvement  low       blocked  api   Retry | policy *is* [dup](http://x) <img src=x> # \`code\` \\u001b[31m
TODO-6  bug          high      open     api   Caf${cp(0xe9)} menu ${cp(0x2013)} ${cp(0x65e5, 0x672c)}

3 open (1 blocked). 1 wontfix decision not shown; "offscope list --all" includes it.
`;

  it('shows the open work as a table, escaping control characters only', async () => {
    expect(await runCli(['list'], project())).toEqual({ code: 0, stdout: TABLE, stderr: '' });
  });

  it('reads a CRLF log the same way', async () => {
    expect((await runCli(['list'], project(crlf(LOG)))).stdout).toBe(TABLE);
  });

  it('adds the decisions as their own group with --all', async () => {
    const result = await runCli(['list', '--all', '--area', 'web'], project());
    expect(result.stdout).toBe(`Open work:
ID      TYPE         SEVERITY  STATUS   AREA  TITLE
TODO-1  bug          medium    open     web   Export button stays enabled

Decisions (wontfix):
ID      TYPE         SEVERITY  STATUS   AREA  TITLE
TODO-5  improvement  low       wontfix  web   Legacy menu stays

1 open, 1 wontfix.
`);
  });

  it('applies the filters', async () => {
    const dir = project();
    const ids = async (...args: string[]) =>
      (await runCli(['list', ...args], dir)).stdout
        .split('\n')
        .filter((l) => l.startsWith('TODO-'))
        .map((l) => l.split(' ')[0]);
    expect(await ids('--severity', 'high', '--severity', 'medium')).toEqual(['TODO-1', 'TODO-6']);
    expect(await ids('--type', 'improvement')).toEqual(['TODO-3']);
    expect(await ids('--type', 'improvement', '--all')).toEqual(['TODO-3', 'TODO-5']);
    expect(await ids('--status', 'wontfix')).toEqual(['TODO-5']);
    expect(await ids('--id', 'TODO-5')).toEqual(['TODO-5']);
    expect(await ids('--area', 'api', '--status', 'open')).toEqual(['TODO-6']);
    expect((await runCli(['list', '--area', 'nowhere'], dir)).stdout).toBe('No entries match.\n');
  });

  it('says so when the log is empty', async () => {
    expect(await runCli(['list'], project(emptyLog()))).toEqual({
      code: 0,
      stdout: 'No open entries.\n',
      stderr: '',
    });
  });

  it('prints the view model as ASCII JSON, decisions included', async () => {
    const result = await runCli(['list', '--json'], project());
    expect(result.code).toBe(0);
    expect(result.stdout).toMatch(/^[\x20-\x7e\n]*$/);
    const json = JSON.parse(result.stdout) as {
      counts: unknown;
      entries: { id: string; title: string; blocks: string[]; missing_files: string[] }[];
    };
    expect(json).toMatchObject({
      file: 'TODO.yaml',
      version: 1,
      id_prefix: 'TODO',
      next_id: 8,
      counts: { total: 4, open: 2, blocked: 1, wontfix: 1 },
    });
    expect(json.entries.map((e) => [e.id, e.blocks, e.missing_files])).toEqual([
      ['TODO-1', ['TODO-3'], []],
      ['TODO-3', [], ['src/gone.ts', 'a`b']],
      ['TODO-5', [], []],
      ['TODO-6', [], []],
    ]);
    expect(json.entries[3]?.title).toBe(`Caf${cp(0xe9)} menu ${cp(0x2013)} ${cp(0x65e5, 0x672c)}`);
    expect(json.entries[1]?.title).toContain(cp(0x1b));
  });

  it('applies filters to the JSON, but counts the whole log', async () => {
    const result = await runCli(['list', '--json', '--area', 'web'], project());
    const json = JSON.parse(result.stdout) as {
      counts: { total: number };
      entries: { id: string }[];
    };
    expect(json.entries.map((e) => e.id)).toEqual(['TODO-1', 'TODO-5']);
    expect(json.counts.total).toBe(4);
  });

  it.each([
    [
      ['--status', 'done'],
      'offscope: --status "done" is not one of open, blocked, wontfix. There is no "done": a fixed entry is deleted with "offscope resolve".\n',
    ],
    [['--type', 'feature'], 'offscope: --type "feature" is not one of bug, improvement.\n'],
    [['--severity', 'urgent'], 'offscope: --severity "urgent" is not one of low, medium, high.\n'],
    [['--id', '7'], 'offscope: --id "7" is not an id such as TODO-7.\n'],
    [['extra'], 'offscope: list takes no arguments (got "extra").\n'],
  ])('refuses %j as a usage error', async (args, stderr) => {
    expect(await runCli(['list', ...args], project())).toEqual({ code: 2, stdout: '', stderr });
  });

  it('refuses a log with errors and lists them', async () => {
    const dir = project(LOG.replace('type: bug', 'type: feature'));
    const result = await runCli(['list', '--json'], dir);
    expect(result.code).toBe(1);
    expect(result.stdout).toBe('');
    expect(result.stderr).toContain('[entry-invalid-field]');
    expect(result.stderr).toMatch(
      /offscope: TODO\.yaml has 1 error; fix them first \("offscope check" lists them\)\.\n$/,
    );
  });
});

describe('offscope render --format md', () => {
  it('renders the open work (golden file)', async () => {
    const result = await runCli(['render', '--format', 'md'], project());
    expect(result.code).toBe(0);
    expect(result.stderr).toBe('');
    expectGolden(result.stdout, 'render-open.md');
  });

  it('renders the decisions too with --all (golden file), the same from a CRLF log', async () => {
    const result = await runCli(['render', '--format', 'md', '--all'], project(crlf(LOG)));
    expect(result.code).toBe(0);
    expectGolden(result.stdout, 'render-all.md');
  });

  it('applies the filters', async () => {
    const result = await runCli(['render', '--format', 'md', '--id', 'TODO-6'], project());
    expect(result.stdout).toContain('### TODO-6: ');
    expect(result.stdout).not.toContain('### TODO-1');
    const none = await runCli(['render', '--format', 'md', '--area', 'x'], project());
    expect(none.stdout).toBe('# Out-of-scope findings\n\nNo entries match.\n');
  });

  it('writes to a file with -o and prints nothing', async () => {
    const dir = project();
    mkdirSync(join(dir, 'out'));
    const result = await runCli(['render', '--format', 'md', '-o', 'out/findings.md'], dir);
    expect(result).toEqual({ code: 0, stdout: '', stderr: '' });
    expect(readFileSync(join(dir, 'out/findings.md'), 'utf8')).toBe(
      (await runCli(['render', '--format', 'md'], dir)).stdout,
    );
  });

  it('refuses to write over the log file', async () => {
    const dir = project();
    const result = await runCli(['render', '--format', 'md', '--output', './TODO.yaml'], dir);
    expect(result).toEqual({
      code: 2,
      stdout: '',
      stderr: 'offscope: TODO.yaml is the log file itself; choose another output file.\n',
    });
    expect(readFileSync(join(dir, 'TODO.yaml'), 'utf8')).toBe(LOG);
  });

  it('names the working directory as . when it is the output', async () => {
    const result = await runCli(['render', '--format', 'md', '-o', '.'], project());
    expect(result).toEqual({
      code: 2,
      stdout: '',
      stderr: 'offscope: cannot write .: it is a directory\n',
    });
  });

  it('reports a missing output directory in one line', async () => {
    const dir = project();
    const result = await runCli(['render', '--format', 'md', '-o', 'nowhere/x.md'], dir);
    expect(result).toEqual({
      code: 2,
      stdout: '',
      stderr: 'offscope: cannot write nowhere/x.md: no such file\n',
    });
    expect(existsSync(join(dir, 'nowhere'))).toBe(false);
  });

  it.each([
    [[], 'offscope: render needs a format: --format md or --format html.\n'],
    [['--format', 'pdf'], 'offscope: unknown format "pdf"; use --format md or --format html.\n'],
  ])('refuses %j as a usage error', async (args, stderr) => {
    expect(await runCli(['render', ...args], project())).toEqual({ code: 2, stdout: '', stderr });
  });
});

describe('offscope schema', () => {
  it('prints the committed JSON Schema, without a log file', async () => {
    const result = await runCli(['schema'], tempDir());
    expect(result).toEqual({
      code: 0,
      stdout: readFileSync(
        new URL('../../schema/offscope.v1.schema.json', import.meta.url),
        'utf8',
      ),
      stderr: '',
    });
  });
});
