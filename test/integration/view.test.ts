// render --format html and view through the built CLI.
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { PageData } from '../../src/view/logic';
import { runCli } from '../helpers/cli';
import { tempDir, writeFiles } from '../helpers/tmp';

const entry = (id: string, more = '') =>
  `  - id: ${id}
    title: Title of ${id}
    type: bug
    status: ${more === '' ? 'open' : more}
    severity: low
    area: web
    files: []
    finding: Something is off.
    trigger: When touched.
    logged: 2026-12-01
`;

const LOG = `version: 1
next_id: 4
todos:
${entry('TODO-1')}${entry('TODO-2', 'wontfix\n    resolution: Tolerated.')}${entry('TODO-3')}`;

function project(log = LOG, name = 'shop'): string {
  const dir = join(tempDir(), name);
  mkdirSync(join(dir, '.git'), { recursive: true });
  writeFiles(dir, { 'TODO.yaml': log });
  return dir;
}

/** The data embedded in a page. */
function pageData(html: string): PageData {
  const match = /<script type="application\/json" id="offscope-data">(.*?)<\/script>/s.exec(html);
  if (!match?.[1]) throw new Error('the page has no embedded data');
  return JSON.parse(match[1]) as PageData;
}

const ids = (data: PageData) => data.model.entries.map((e) => e.id);

/** An environment whose OS temp directory is `dir`, on every platform. */
const tempEnv = (dir: string) => ({ TMPDIR: dir, TEMP: dir, TMP: dir });

describe('offscope render --format html', () => {
  it('prints one self-contained page with every entry, decisions included', async () => {
    const result = await runCli(['render', '--format', 'html'], project());
    expect(result.code).toBe(0);
    expect(result.stderr).toBe('');
    expect(result.stdout).toMatch(/^<!DOCTYPE html>\n/);
    expect(result.stdout).toContain('<h1>shop</h1>');
    const data = pageData(result.stdout);
    expect(ids(data)).toEqual(['TODO-1', 'TODO-2', 'TODO-3']);
    expect(data).toMatchObject({ project: 'shop', filtered: false });
    expect(data.model.counts).toEqual({ total: 3, open: 2, blocked: 0, wontfix: 1 });
  });

  it('narrows the entries with the filters, keeping the decisions that match', async () => {
    const dir = project();
    const one = await runCli(['render', '--format', 'html', '--id', 'TODO-3'], dir);
    expect(ids(pageData(one.stdout))).toEqual(['TODO-3']);
    expect(pageData(one.stdout).filtered).toBe(true);
    const web = await runCli(['render', '--format', 'html', '--area', 'web'], dir);
    expect(ids(pageData(web.stdout))).toEqual(['TODO-1', 'TODO-2', 'TODO-3']);
  });

  it('writes to -o, nothing on stdout', async () => {
    const dir = project();
    const result = await runCli(['render', '--format', 'html', '-o', 'page.html'], dir);
    expect(result).toEqual({ code: 0, stdout: '', stderr: '' });
    expect(ids(pageData(readFileSync(join(dir, 'page.html'), 'utf8')))).toHaveLength(3);
  });
});

describe('offscope view', () => {
  it('writes the page into the per-user directory and prints its path', async () => {
    const tmp = tempDir();
    const dir = project();
    const result = await runCli(['view', '--no-open'], dir, tempEnv(tmp));
    expect(result.code).toBe(0);
    expect(result.stderr).toBe('');
    const path = result.stdout.trimEnd();
    expect(result.stdout).toBe(`${path}\n`);
    expect(basename(dirname(path))).toBe('view');
    expect(dirname(dirname(dirname(path)))).toBe(tmp);
    expect(basename(dirname(dirname(path)))).toMatch(/^offscope-[A-Za-z0-9._-]+$/);
    expect(basename(path)).toMatch(/^shop-[0-9a-f]{12}\.html$/);
    expect(ids(pageData(readFileSync(path, 'utf8')))).toEqual(['TODO-1', 'TODO-2', 'TODO-3']);
    if (process.platform !== 'win32') {
      expect(statSync(dirname(path)).mode & 0o777).toBe(0o700);
    }

    // The same log gets the same page, replaced; another log of the same name another one.
    writeFiles(dir, { 'TODO.yaml': `version: 1\nnext_id: 1\ntodos: []\n` });
    const again = await runCli(['view', '--no-open'], join(dir, '.git'), tempEnv(tmp));
    expect(again.stdout).toBe(result.stdout);
    expect(ids(pageData(readFileSync(path, 'utf8')))).toEqual([]);
    const other = await runCli(['view', '--no-open'], project(LOG, 'shop'), tempEnv(tmp));
    expect(other.stdout).not.toBe(result.stdout);
  });

  it('names the page safely after an unusual directory name', async () => {
    const tmp = tempDir();
    const result = await runCli(['view', '--no-open'], project(LOG, 'my shop (v2)'), tempEnv(tmp));
    expect(basename(result.stdout.trimEnd())).toMatch(/^my-shop-v2-[0-9a-f]{12}\.html$/);
  });

  it('writes to -o instead', async () => {
    const dir = project();
    const result = await runCli(['view', '--no-open', '-o', 'out/page.html'], dir);
    mkdirSync(join(dir, 'out'));
    const written = await runCli(['view', '--no-open', '-o', 'out/page.html'], dir);
    expect(result.code).toBe(2);
    expect(written).toEqual({ code: 0, stdout: `${join(dir, 'out', 'page.html')}\n`, stderr: '' });
    expect(existsSync(join(dir, 'out', 'page.html'))).toBe(true);
  });

  it('never overwrites the log file', async () => {
    const dir = project();
    const result = await runCli(['view', '--no-open', '-o', 'TODO.yaml'], dir);
    expect(result).toEqual({
      code: 2,
      stdout: '',
      stderr: 'offscope: TODO.yaml is the log file itself; choose another output file.\n',
    });
    expect(readFileSync(join(dir, 'TODO.yaml'), 'utf8')).toBe(LOG);
  });

  it('refuses a log with errors, writing nothing', async () => {
    const tmp = tempDir();
    const result = await runCli(
      ['view', '--no-open'],
      project(`version: 1\ntodos: []\n`),
      tempEnv(tmp),
    );
    expect(result.code).toBe(1);
    expect(result.stdout).toBe('');
    expect(result.stderr).toContain('[root-missing-key]');
    expect(readdirSync(tmp)).toEqual([]);
  });

  it('takes no arguments', async () => {
    expect(await runCli(['view', 'x'], project())).toEqual({
      code: 2,
      stdout: '',
      stderr: 'offscope: view takes no arguments (got "x").\n',
    });
  });
});

it('keeps the page free of anything but its own assets (built bundle)', async () => {
  const dir = project();
  writeFileSync(join(dir, 'x'), '');
  const { stdout } = await runCli(['render', '--format', 'html'], dir);
  expect(stdout).not.toMatch(/\b(?:https?|ftp|wss?):/i);
  expect(stdout.match(/<script/g)).toHaveLength(2);
});
