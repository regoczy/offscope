// related through the built CLI: explicit paths, and the changed paths of temp git repositories.
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { runCli } from '../helpers/cli';
import { commitAll, git, gitEnv, initRepo } from '../helpers/git';
import { tempDir, writeFiles } from '../helpers/tmp';

const cp = (...codes: number[]) => String.fromCodePoint(...codes);

const entry = (id: string, files: string, status = 'open') => `  - id: ${id}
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

const LOG = `version: 1
next_id: 9
todos:
${entry('TODO-1', '[src/app/export.ts]')}${entry('TODO-2', '[src/app]')}${entry('TODO-3', '[src/api/client.ts, docs/notes.md]')}${entry('TODO-4', '[src/app/export.ts]', 'wontfix\n    resolution: Tolerated.')}${entry('TODO-5', '[]')}${entry('TODO-6', '[src/ab.ts]')}`;

const FILES = {
  'src/app/export.ts': 'export {};\n',
  'src/app/menu.ts': 'export {};\n',
  'src/api/client.ts': 'export {};\n',
  'src/ab.ts': '',
  'docs/notes.md': 'Notes\n',
  'README.md': 'Readme\n',
};

/** A directory with the log; `.git` marks the root without being a repository. */
function project(): string {
  const dir = tempDir();
  mkdirSync(join(dir, '.git'));
  writeFiles(dir, { 'TODO.yaml': LOG, ...FILES });
  return dir;
}

/** A git repository with the log and the files committed. */
function repo(): string {
  const dir = tempDir();
  initRepo(dir);
  writeFiles(dir, { 'TODO.yaml': LOG, ...FILES });
  commitAll(dir, 'initial');
  return dir;
}

async function related(args: string[], cwd: string) {
  const result = await runCli(['related', '--json', ...args], cwd, gitEnv());
  if (result.code !== 0) throw new Error(`exit ${result.code}: ${result.stderr}`);
  const json = JSON.parse(result.stdout) as {
    paths: string[];
    outside: string[];
    entries: { id: string; matched_files: string[] }[];
  };
  return {
    paths: [...json.paths].sort(),
    outside: json.outside,
    ids: json.entries.map((e) => e.id),
    matched: Object.fromEntries(json.entries.map((e) => [e.id, e.matched_files])),
  };
}

describe('offscope related <path>...', () => {
  it('finds entries by file, by parent directory and by contained file, of every status', async () => {
    const dir = project();
    expect((await related(['src/app/export.ts'], dir)).ids).toEqual(['TODO-1', 'TODO-2', 'TODO-4']);
    expect((await related(['src/app/menu.ts'], dir)).ids).toEqual(['TODO-2']);
    expect((await related(['src/api'], dir)).ids).toEqual(['TODO-3']);
    expect((await related(['docs/notes.md'], dir)).matched).toEqual({
      'TODO-3': ['docs/notes.md'],
    });
    expect((await related(['src/a'], dir)).ids).toEqual([]);
    expect((await related(['.'], dir)).ids).toEqual([
      'TODO-1',
      'TODO-2',
      'TODO-3',
      'TODO-4',
      'TODO-6',
    ]);
  });

  it('compares case-sensitively, but spells an existing path as the file system does', async () => {
    const dir = project();
    // A path in another case names the file only on a case-insensitive file system (Windows, macOS).
    const insensitive = existsSync(join(dir, 'SRC'));
    expect(await related(['Src/App/export.ts', 'DOCS'], dir)).toMatchObject(
      insensitive
        ? { paths: ['docs', 'src/app/export.ts'], ids: ['TODO-1', 'TODO-2', 'TODO-3', 'TODO-4'] }
        : { paths: ['DOCS', 'Src/App/export.ts'], ids: [] },
    );
    // A path that does not exist (a deleted file) stays as given: it matches in its own case only.
    expect(await related(['Src/app/gone.ts'], dir)).toMatchObject({
      paths: ['Src/app/gone.ts'],
      ids: [],
    });
    expect((await related(['src/app/gone.ts'], dir)).ids).toEqual(['TODO-2']);
  });

  it('refuses an empty path argument instead of reading it as the root', async () => {
    const result = await runCli(['related', 'src/ab.ts', ''], project());
    expect(result).toEqual({
      code: 2,
      stdout: '',
      stderr: 'offscope: related: a path argument is empty.\n',
    });
  });

  it('reads backslashes as separators, and paths relative to the working directory', async () => {
    const dir = project();
    expect((await related(['src\\app\\export.ts'], dir)).paths).toEqual(['src/app/export.ts']);
    const sub = join(dir, 'src', 'app');
    const result = await related(['export.ts', '..\\api', join(dir, 'docs')], sub);
    expect(result.paths).toEqual(['docs', 'src/api', 'src/app/export.ts']);
    expect(result.ids).toEqual(['TODO-1', 'TODO-2', 'TODO-3', 'TODO-4']);
  });

  it('ignores paths outside the root and says so', async () => {
    const dir = project();
    expect(await related(['../elsewhere/x.ts', 'src/ab.ts'], dir)).toMatchObject({
      outside: ['../elsewhere/x.ts'],
      ids: ['TODO-6'],
    });
    const human = await runCli(['related', '../elsewhere/x.ts'], dir);
    expect(human).toEqual({
      code: 0,
      stdout: 'No paths inside the directory of the log file.\n',
      stderr: 'Ignored "../elsewhere/x.ts": it is outside the directory of TODO.yaml.\n',
    });
  });

  it('prints a table with the decisions as their own group, and exits 0 without matches', async () => {
    const dir = project();
    expect(await runCli(['related', 'src/app/export.ts'], dir)).toEqual({
      code: 0,
      stdout: `Open work:
ID      TYPE  SEVERITY  STATUS   AREA  TITLE
TODO-1  bug   low       open     web   Finding TODO-1
TODO-2  bug   low       open     web   Finding TODO-2

Decisions (wontfix):
ID      TYPE  SEVERITY  STATUS   AREA  TITLE
TODO-4  bug   low       wontfix  web   Finding TODO-4

2 open, 1 wontfix.
`,
      stderr: '',
    });
    expect(await runCli(['related', 'README.md'], dir)).toEqual({
      code: 0,
      stdout: 'No entries touch these paths.\n',
      stderr: '',
    });
  });

  it.each([
    [[], 'offscope: related needs paths, --diff or --staged. Run "offscope related --help".\n'],
    [
      ['--diff', '--staged'],
      'offscope: --diff and --staged cannot be used together (--diff includes staged changes).\n',
    ],
  ])('refuses %j as a usage error', async (args, stderr) => {
    expect(await runCli(['related', ...args], project())).toEqual({ code: 2, stdout: '', stderr });
  });
});

describe('offscope related --diff / --staged', () => {
  it('takes the changed, deleted and untracked files against HEAD, staged or not', async () => {
    const dir = repo();
    writeFileSync(join(dir, 'src/app/export.ts'), 'changed\n');
    rmSync(join(dir, 'src/ab.ts'));
    writeFiles(dir, { 'src/api/new.ts': '' });
    writeFileSync(join(dir, 'docs/notes.md'), 'staged\n');
    git(dir, ['add', 'docs/notes.md']);
    const result = await related(['--diff'], dir);
    expect(result.paths).toEqual([
      'docs/notes.md',
      'src/ab.ts',
      'src/api/new.ts',
      'src/app/export.ts',
    ]);
    expect(result.ids).toEqual(['TODO-1', 'TODO-2', 'TODO-3', 'TODO-4', 'TODO-6']);
  });

  it('takes a path after --diff as a path, and a ref only after an equals sign', async () => {
    const dir = repo();
    writeFiles(dir, { 'src/api/client.ts': 'v2\n' });
    commitAll(dir, 'second');
    expect((await related(['--diff', 'src/ab.ts'], dir)).paths).toEqual(['src/ab.ts']);
    expect((await related(['--diff=HEAD~1'], dir)).paths).toEqual(['src/api/client.ts']);
    expect((await related(['--diff=main~1', 'README.md'], dir)).paths).toEqual([
      'README.md',
      'src/api/client.ts',
    ]);
  });

  it('takes only the staged files with --staged', async () => {
    const dir = repo();
    writeFileSync(join(dir, 'src/app/export.ts'), 'changed\n');
    writeFileSync(join(dir, 'docs/notes.md'), 'staged\n');
    writeFiles(dir, { 'untracked.ts': '' });
    git(dir, ['add', 'docs/notes.md']);
    expect((await related(['--staged'], dir)).paths).toEqual(['docs/notes.md']);
  });

  it('treats every file as new in a repository without commits', async () => {
    const dir = tempDir();
    initRepo(dir);
    writeFiles(dir, { 'TODO.yaml': LOG, ...FILES });
    git(dir, ['add', 'TODO.yaml', 'src/app/export.ts']);
    expect((await related(['--staged'], dir)).paths).toEqual(['TODO.yaml', 'src/app/export.ts']);
    expect((await related(['--diff'], dir)).paths).toEqual(
      ['TODO.yaml', ...Object.keys(FILES)].sort(),
    );
  });

  it('limits the paths to the directory of the log file, relative to it', async () => {
    const dir = tempDir();
    initRepo(dir);
    writeFiles(dir, { 'web/TODO.yaml': LOG, 'web/src/app/export.ts': '', 'api/x.ts': '' });
    commitAll(dir, 'initial');
    writeFiles(dir, {
      'web/src/app/export.ts': 'changed\n',
      'api/x.ts': 'changed\n',
      'web/new.ts': '',
    });
    for (const cwd of [join(dir, 'web'), join(dir, 'web', 'src')]) {
      const result = await related(['--diff'], cwd);
      expect(result.paths).toEqual(['new.ts', 'src/app/export.ts']);
      expect(result.ids).toEqual(['TODO-1', 'TODO-2', 'TODO-4']);
    }
  });

  it('reads non-ASCII and space-containing paths exactly', async () => {
    const dir = repo();
    const name = `src/app/caf${cp(0xe9)} menu.ts`;
    writeFiles(dir, { [name]: '' });
    expect((await related(['--diff'], dir)).paths).toEqual([name]);
    expect((await related(['--diff'], dir)).ids).toEqual(['TODO-2']);
  });

  it('says so when nothing changed', async () => {
    expect(await runCli(['related', '--diff'], repo(), gitEnv())).toEqual({
      code: 0,
      stdout: 'No changed files.\n',
      stderr: '',
    });
  });

  it.each([
    [['--diff=nope'], 'offscope: --diff=nope: "nope" does not name a commit in this repository.\n'],
    [['--diff='], 'offscope: --diff=: "" is not a git ref.\n'],
    [['--diff=--output=x'], 'offscope: --diff=--output=x: "--output=x" is not a git ref.\n'],
  ])('refuses %j as a usage error', async (args, stderr) => {
    expect(await runCli(['related', ...args], repo(), gitEnv())).toEqual({
      code: 2,
      stdout: '',
      stderr,
    });
  });

  it('needs a git work tree, but explicit paths do not', async () => {
    const dir = project();
    expect(await runCli(['related', '--diff'], dir, gitEnv())).toEqual({
      code: 2,
      stdout: '',
      stderr: 'offscope: --diff=HEAD: the log file is not inside a git work tree.\n',
    });
    expect((await runCli(['related', 'src/app'], dir, gitEnv())).code).toBe(0);
  });
});
