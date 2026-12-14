// offscope history, and the history in render and view, through the built CLI in temp git repos.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { PageData } from '../../src/view/logic';
import { runCli } from '../helpers/cli';
import { commitAll, git, initRepo } from '../helpers/git';
import { tempDir, writeFiles } from '../helpers/tmp';

const cp = (...codes: number[]) => String.fromCodePoint(...codes);

/** Whether the installed git is at least the given version. */
function gitAtLeast(major: number, minor: number): boolean {
  const [, a = '0', b = '0'] = /(\d+)\.(\d+)/.exec(git(tempDir(), ['--version'])) ?? [];
  return Number(a) > major || (Number(a) === major && Number(b) >= minor);
}

function entry(id: string, more: { title?: string; logged?: string; type?: string } = {}): string {
  return `  - id: ${id}
    title: ${more.title ?? `Title of ${id}`}
    type: ${more.type ?? 'bug'}
    status: open
    severity: low
    area: web
    files: []
    finding: Something is off in ${id}.
    trigger: When touched.
    logged: ${more.logged ?? '2026-12-01'}
`;
}

function log(entries: string[], nextId = 10): string {
  return `version: 1\nnext_id: ${String(nextId)}\ntodos:${entries.length === 0 ? ' []' : ''}\n${entries.join('')}`;
}

/** A repository whose log goes through the given versions, one commit each. */
function repo(versions: { text: string; message: string; date?: string }[], path = 'TODO.yaml') {
  const dir = tempDir();
  initRepo(dir);
  for (const version of versions) {
    writeFiles(dir, { [path]: version.text });
    commitAll(dir, version.message, version.date);
  }
  return dir;
}

const LINEAR = [
  { text: log([entry('TODO-1'), entry('TODO-2')]), message: 'log two', date: '2026-12-01' },
  { text: log([entry('TODO-2')]), message: 'fix: the first', date: '2026-12-04' },
];

interface HistoryJson {
  file: string;
  history: {
    available: boolean;
    commits: number;
    skipped: number;
    missing: number;
    complete: boolean;
  };
  resolved: {
    id: string;
    title?: string;
    resolved: string;
    days_open: number | null;
    resolved_by: { hash: string; short: string; subject: string; date: string };
    logged_by: { subject: string } | null;
  }[];
}

async function historyJson(dir: string, args: string[] = []): Promise<HistoryJson> {
  const result = await runCli(['history', '--json', ...args], dir);
  expect(result.stderr).toBe('');
  expect(result.code).toBe(0);
  return JSON.parse(result.stdout) as HistoryJson;
}

const resolvedBy = (json: HistoryJson) =>
  json.resolved.map((e) => [e.id, e.resolved_by.subject, e.logged_by?.subject ?? null]);

describe('offscope history', () => {
  it('lists the resolved entries with the commits that logged and resolved them', async () => {
    const dir = repo(LINEAR);
    const result = await runCli(['history'], dir);
    expect(result.code).toBe(0);
    expect(result.stderr).toBe('');
    const short = git(dir, ['rev-parse', '--short', 'HEAD']).trim();
    expect(result.stdout).toBe(
      `${[
        `ID      LOGGED      RESOLVED    DAYS  COMMIT${' '.repeat(short.length - 6 + 2)}TITLE`,
        `TODO-1  2026-12-01  2026-12-04     3  ${short}  Title of TODO-1`,
      ].join(
        '\n',
      )}\n\n1 resolved, median 3 days open. Read from 2 commits that changed TODO.yaml.\n`,
    );

    const json = await historyJson(dir);
    expect(json.history).toEqual({
      available: true,
      reason: null,
      commits: 2,
      skipped: 0,
      missing: 0,
      shallow: false,
      complete: true,
    });
    expect(json.resolved).toHaveLength(1);
    expect(json.resolved[0]).toMatchObject({
      id: 'TODO-1',
      title: 'Title of TODO-1',
      finding: 'Something is off in TODO-1.',
      resolved: '2026-12-04',
      days_open: 3,
      resolved_by: { short, subject: 'fix: the first', date: '2026-12-04' },
      logged_by: { subject: 'log two', date: '2026-12-01' },
    });
  });

  it('takes the date of the commit in its own time zone, and the author date', async () => {
    const dir = repo([
      { text: log([entry('TODO-1')]), message: 'log', date: '2026-12-01' },
      { text: log([]), message: 'fix', date: '2026-12-04T23:30:00-05:00' },
    ]);
    git(dir, ['commit', '--amend', '--quiet', '--no-edit'], {
      GIT_COMMITTER_DATE: '2026-12-20T12:00:00+00:00',
    });
    const json = await historyJson(dir);
    expect(json.resolved[0]).toMatchObject({ resolved: '2026-12-04', days_open: 3 });
  });

  it('attributes an add and a resolve in one commit to that commit', async () => {
    const dir = repo([
      { text: log([entry('TODO-1')]), message: 'log one' },
      { text: log([entry('TODO-2')]), message: 'fix one, log two' },
    ]);
    expect(resolvedBy(await historyJson(dir))).toEqual([['TODO-1', 'fix one, log two', 'log one']]);
    const two = await runCli(['history', 'TODO-2'], dir);
    expect(two.stdout).toContain('Logged:   2026-12-01, by ');
    expect(two.stdout).toContain('"fix one, log two"');
  });

  it('attributes a resolve on a merged branch to the branch commit', async () => {
    const dir = repo([{ text: log([entry('TODO-1'), entry('TODO-2')]), message: 'log' }]);
    git(dir, ['checkout', '--quiet', '-b', 'fix']);
    writeFiles(dir, { 'TODO.yaml': log([entry('TODO-2')]) });
    commitAll(dir, 'fix on the branch');
    git(dir, ['checkout', '--quiet', 'main']);
    writeFiles(dir, { 'other.txt': 'x' });
    commitAll(dir, 'unrelated on main');
    git(dir, ['merge', '--quiet', '--no-ff', '-m', 'merge the fix', 'fix']);
    expect(git(dir, ['log', '--format=%s', '-1'])).toContain('merge the fix');
    expect(resolvedBy(await historyJson(dir))).toEqual([['TODO-1', 'fix on the branch', 'log']]);
  });

  it('does not list an entry that a revert brought back', async () => {
    const dir = repo([
      { text: log([entry('TODO-1'), entry('TODO-2')]), message: 'log' },
      { text: log([entry('TODO-2')]), message: 'fix one' },
    ]);
    git(dir, ['revert', '--no-edit', 'HEAD'], { GIT_EDITOR: 'true' });
    expect((await historyJson(dir)).resolved).toEqual([]);
    const back = await runCli(['history', 'TODO-1'], dir);
    expect(back.stdout).toContain('It is in TODO.yaml: not resolved.');

    writeFiles(dir, { 'TODO.yaml': log([entry('TODO-2')]) });
    commitAll(dir, 'fix one again');
    expect(resolvedBy(await historyJson(dir))).toEqual([['TODO-1', 'fix one again', 'log']]);
  });

  it('follows a renamed log file', async () => {
    const dir = repo([
      { text: log([entry('TODO-1'), entry('TODO-2'), entry('TODO-3')]), message: 'log three' },
      { text: log([entry('TODO-2'), entry('TODO-3')]), message: 'fix one' },
    ]);
    mkdirSync(join(dir, 'docs'));
    git(dir, ['mv', 'TODO.yaml', 'docs/TODO.yaml']);
    commitAll(dir, 'move the log');
    writeFiles(dir, { 'docs/TODO.yaml': log([entry('TODO-3')]) });
    commitAll(dir, 'fix two');

    const json = await historyJson(join(dir, 'docs'));
    expect(json.file).toBe('TODO.yaml');
    expect(json.history.commits).toBe(4);
    expect(resolvedBy(json)).toEqual([
      ['TODO-2', 'fix two', 'log three'],
      ['TODO-1', 'fix one', 'log three'],
    ]);
    const three = await runCli(['history', 'TODO-3'], join(dir, 'docs'));
    expect(three.stdout).toContain('"log three"');
  });

  it('reads versions that predate offscope', async () => {
    const old = `# Out-of-scope findings.
# Next unused id: TODO-3
todos:
  - id: TODO-1
    title: An old finding
    status: open
    severity: medium
    area: web
    files: []
    finding: Found before offscope.
    trigger: Soon.
    logged: 2026-11-20
  - id: TODO-2
    title: Another old finding
    logged: 2026-11-21
`;
    const dir = repo([
      { text: old, message: 'old log', date: '2026-11-21' },
      { text: log([entry('TODO-2')], 3), message: 'convert and fix one', date: '2026-11-25' },
    ]);
    const json = await historyJson(dir);
    expect(json.resolved).toEqual([
      expect.objectContaining({ id: 'TODO-1', title: 'An old finding', days_open: 5 }),
    ]);
  });

  it('skips and counts a version that cannot be read', async () => {
    const dir = repo([
      { text: log([entry('TODO-1'), entry('TODO-2')]), message: 'log' },
      { text: 'todos: [\n', message: 'break the log' },
      { text: log([entry('TODO-2')]), message: 'repair it and fix one' },
    ]);
    const json = await historyJson(dir);
    expect(json.history.skipped).toBe(1);
    expect(resolvedBy(json)).toEqual([['TODO-1', 'repair it and fix one', 'log']]);
    const text = await runCli(['history'], dir);
    expect(text.stdout).toContain(
      '1 version of TODO.yaml could not be read as a log and was skipped.',
    );
  });

  it('says that the history of a shallow clone is incomplete', async () => {
    const origin = repo([
      { text: log([entry('TODO-1'), entry('TODO-2'), entry('TODO-3')]), message: 'log' },
      { text: log([entry('TODO-2'), entry('TODO-3')]), message: 'fix one' },
      { text: log([entry('TODO-3')]), message: 'fix two' },
    ]);
    const clone = join(tempDir(), 'clone');
    git(origin, ['clone', '--quiet', '--depth', '2', pathToFileURL(origin).href, clone]);
    const json = await historyJson(clone);
    expect(json.history).toMatchObject({ complete: false, missing: 0 });
    expect(resolvedBy(json)).toEqual([['TODO-2', 'fix two', 'fix one']]);
    const text = await runCli(['history'], clone);
    expect(text.stdout).toContain('This is a shallow clone: entries resolved before');
  });

  // GIT_NO_LAZY_FETCH needs git 2.45; older versions fetch the blobs.
  it.skipIf(!gitAtLeast(2, 45))(
    'does not fetch in a partial clone, and says that versions are missing',
    async () => {
      const origin = repo([
        { text: log([entry('TODO-1'), entry('TODO-2'), entry('TODO-3')]), message: 'log' },
        { text: log([entry('TODO-2'), entry('TODO-3')]), message: 'fix one' },
        { text: log([entry('TODO-3')]), message: 'fix two' },
      ]);
      git(origin, ['config', 'uploadpack.allowFilter', 'true']);
      const clone = join(tempDir(), 'clone');
      git(origin, [
        'clone',
        '--quiet',
        '--no-local',
        '--filter=blob:none',
        pathToFileURL(origin).href,
        clone,
      ]);
      const absent = () =>
        git(clone, ['rev-list', '--objects', '--all', '--missing=print'])
          .split('\n')
          .filter((line) => line.startsWith('?')).length;
      expect(absent()).toBe(2);

      const json = await historyJson(clone);
      expect(json.history).toMatchObject({ commits: 3, missing: 2, complete: false });
      expect(json.resolved).toEqual([]);
      const text = await runCli(['history'], clone);
      expect(text.stdout).toContain(
        '2 versions of TODO.yaml are not in this partial clone and were not read (offscope does not fetch)',
      );
      expect(absent()).toBe(2);
    },
  );

  it('has an empty history for a log that was never committed', async () => {
    const dir = tempDir();
    initRepo(dir);
    writeFiles(dir, { 'TODO.yaml': log([entry('TODO-1')]) });
    const unborn = await runCli(['history'], dir);
    expect(unborn.code).toBe(0);
    expect(unborn.stdout).toBe(
      'No resolved entries: TODO.yaml has no git history yet (it was never committed).\n',
    );
    writeFiles(dir, { 'other.txt': 'x' });
    git(dir, ['add', 'other.txt']);
    git(dir, ['commit', '--quiet', '-m', 'other']);
    const untracked = await runCli(['history', 'TODO-1'], dir);
    expect(untracked.stdout).toContain('Logged:   2026-12-01, not committed yet');
  });

  it('says when nothing was resolved', async () => {
    const dir = repo([{ text: log([entry('TODO-1')]), message: 'log' }]);
    const result = await runCli(['history'], dir);
    expect(result.stdout).toBe('No resolved entries in the git history of TODO.yaml.\n');
  });

  it('is a usage error outside a git work tree', async () => {
    const dir = tempDir();
    writeFiles(dir, { 'TODO.yaml': log([entry('TODO-1')]) });
    const result = await runCli(['history', '--file', 'TODO.yaml'], dir);
    expect(result.code).toBe(2);
    expect(result.stdout).toBe('');
    expect(result.stderr).toBe(
      'offscope: history: the log file is not inside a git work tree; resolved entries are read from git history.\n',
    );
  });

  it('works on a log that fails check, and refuses one it cannot read', async () => {
    const dir = repo([
      { text: log([entry('TODO-1'), entry('TODO-2')]), message: 'log' },
      { text: `todos:\n${entry('TODO-2', { type: 'chore' })}`, message: 'fix one' },
    ]);
    expect(resolvedBy(await historyJson(dir))).toEqual([['TODO-1', 'fix one', 'log']]);

    writeFiles(dir, { 'TODO.yaml': 'todos: [\n' });
    const broken = await runCli(['history'], dir);
    expect(broken.code).toBe(1);
    expect(broken.stderr).toBe(
      'offscope: TODO.yaml cannot be read as a log (it must be UTF-8 YAML with a "todos" list); "offscope check" says why.\n',
    );
  });

  it('shows one id: resolved, in the log, removal not committed, unknown', async () => {
    const dir = repo(LINEAR);
    const one = await runCli(['history', 'TODO-1'], dir);
    expect(one.code).toBe(0);
    const short = git(dir, ['rev-parse', '--short', 'HEAD']).trim();
    const first = git(dir, ['rev-parse', '--short', 'HEAD~1']).trim();
    expect(one.stdout).toBe(`TODO-1: Title of TODO-1

Resolved: 2026-12-04, after 3 days, by ${short} "fix: the first"
Logged:   2026-12-01, by ${first} "log two"
Status:   open
Type:     bug
Severity: low
Area:     web
Files:    none

Finding:
  Something is off in TODO-1.

Trigger:
  When touched.
`);

    writeFiles(dir, { 'TODO.yaml': log([]) });
    const pending = await runCli(['history', 'TODO-2'], dir);
    expect(pending.stdout).toContain(
      'It is no longer in TODO.yaml, but its removal is not committed yet. As HEAD has it:',
    );
    const unknown = await runCli(['history', 'TODO-9'], dir);
    expect(unknown.code).toBe(0);
    expect(unknown.stdout).toBe('TODO-9 is not in TODO.yaml and not in its git history.\n');

    const json = JSON.parse((await runCli(['history', 'TODO-1', '--json'], dir)).stdout) as {
      state: string;
      entry: { resolved_by: { subject: string } };
    };
    expect(json).toMatchObject({ id: 'TODO-1', state: 'resolved' });
    expect(json.entry.resolved_by.subject).toBe('fix: the first');
  });

  it('rejects an argument that is not an id, and more than one', async () => {
    const dir = repo(LINEAR);
    expect(await runCli(['history', 'todo-1'], dir)).toMatchObject({
      code: 2,
      stderr: 'offscope: "todo-1" is not an id such as TODO-7.\n',
    });
    expect((await runCli(['history', 'TODO-1', 'TODO-2'], dir)).code).toBe(2);
  });

  it('prints hostile commit subjects and entry text inert', async () => {
    const esc = cp(0x1b);
    const rlo = cp(0x202e);
    const dir = repo([
      {
        text: log([entry('TODO-1', { title: `"Red ${rlo}txt.exe"` })]),
        message: 'log',
      },
      { text: log([]), message: `fix ${esc}[31mred ${rlo}evil` },
    ]);
    const table = await runCli(['history'], dir);
    expect(table.stdout).not.toContain(esc);
    expect(table.stdout).not.toContain(rlo);
    expect(table.stdout).toContain('Red \\u202etxt.exe');
    const one = await runCli(['history', 'TODO-1'], dir);
    expect(one.stdout).toContain('"fix \\u001b[31mred \\u202eevil"');
    const json = await runCli(['history', '--json'], dir);
    expect(json.stdout).toMatch(/^[\x20-\x7e\n]*$/);
    expect((JSON.parse(json.stdout) as HistoryJson).resolved[0]?.resolved_by.subject).toBe(
      `fix ${esc}[31mred ${rlo}evil`,
    );
  });

  it('follows the log file in a subdirectory with spaces and non-ASCII characters', async () => {
    const dir = tempDir();
    initRepo(dir);
    const sub = join(dir, `d${cp(0xed)}r a`);
    mkdirSync(sub);
    writeFileSync(join(sub, 'TODO.yaml'), log([entry('TODO-1')]));
    commitAll(dir, 'log');
    writeFileSync(join(sub, 'TODO.yaml'), log([]));
    commitAll(dir, 'fix');
    expect(resolvedBy(await historyJson(sub))).toEqual([['TODO-1', 'fix', 'log']]);
  });
});

/** The data embedded in a page. */
function pageData(html: string): PageData {
  const match = /<script type="application\/json" id="offscope-data">(.*?)<\/script>/s.exec(html);
  if (!match?.[1]) throw new Error('the page has no embedded data');
  return JSON.parse(match[1]) as PageData;
}

describe('history in render and view', () => {
  const twoResolved = () =>
    repo([
      {
        text: log([entry('TODO-1'), entry('TODO-2', { type: 'improvement' }), entry('TODO-3')]),
        message: 'log three',
        date: '2026-12-01',
      },
      { text: log([entry('TODO-3')]), message: 'fix one and two', date: '2026-12-03' },
    ]);

  it('html includes the resolved entries; --no-history leaves them out', async () => {
    const dir = twoResolved();
    const page = await runCli(['render', '--format', 'html'], dir);
    expect(page.code).toBe(0);
    const data = pageData(page.stdout);
    expect(data.model.history).toMatchObject({ available: true, commits: 2 });
    expect(data.model.resolved?.map((e) => e.id)).toEqual(['TODO-1', 'TODO-2']);

    const filtered = pageData(
      (await runCli(['render', '--format', 'html', '--type', 'bug'], dir)).stdout,
    );
    expect(filtered.model.resolved?.map((e) => e.id)).toEqual(['TODO-1']);
    const status = pageData(
      (await runCli(['render', '--format', 'html', '--status', 'open'], dir)).stdout,
    );
    expect(status.model.resolved?.map((e) => e.id)).toEqual(['TODO-1', 'TODO-2']);

    const none = pageData(
      (await runCli(['render', '--format', 'html', '--no-history'], dir)).stdout,
    );
    expect(none.model).not.toHaveProperty('history');
    expect(none.model).not.toHaveProperty('resolved');
  });

  it('html without git says why; an explicit --history is a usage error', async () => {
    const dir = tempDir();
    writeFiles(dir, { 'TODO.yaml': log([entry('TODO-1')]) });
    const page = await runCli(['render', '--format', 'html', '--file', 'TODO.yaml'], dir);
    expect(page.code).toBe(0);
    expect(page.stderr).toBe('');
    expect(pageData(page.stdout).model).toMatchObject({
      history: { available: false, reason: 'the log file is not inside a git work tree' },
      resolved: [],
    });
    const required = await runCli(
      ['render', '--format', 'md', '--history', '--file', 'TODO.yaml'],
      dir,
    );
    expect(required.code).toBe(2);
    expect(required.stderr).toBe(
      'offscope: --history: the log file is not inside a git work tree; resolved entries are read from git history.\n',
    );
    const both = await runCli(['render', '--format', 'html', '--history', '--no-history'], dir);
    expect(both.code).toBe(2);
    expect(both.stderr).toBe('offscope: --history and --no-history exclude each other.\n');
  });

  it('md includes the resolved entries only with --history', async () => {
    const dir = twoResolved();
    const plain = await runCli(['render', '--format', 'md'], dir);
    expect(plain.stdout).not.toContain('## Resolved');
    const md = await runCli(
      ['render', '--format', 'md', '--history', '--type', 'improvement'],
      dir,
    );
    expect(md.code).toBe(0);
    const short = git(dir, ['rev-parse', '--short', 'HEAD']).trim();
    expect(md.stdout).toBe(`# Out-of-scope findings

No entries match.

## Resolved

1 resolved, median 2 days open.

| ID | Resolved | Days open | Commit | Title |
| --- | --- | --- | --- | --- |
| TODO-2 | 2026-12-03 | 2 | \`${short}\` fix one and two | Title of TODO-2 |
`);
  });

  it('view includes the resolved entries, and leaves them out with --no-history', async () => {
    const dir = twoResolved();
    const env = { TMPDIR: dir, TEMP: dir, TMP: dir };
    const out = join(dir, 'page.html');
    const result = await runCli(['view', '--no-open', '-o', out], dir, env);
    expect(result.code).toBe(0);
    expect(pageData(readFileSync(out, 'utf8')).model.resolved).toHaveLength(2);
    await runCli(['view', '--no-open', '--no-history', '-o', out], dir, env);
    expect(pageData(readFileSync(out, 'utf8')).model).not.toHaveProperty('resolved');
  });
});
