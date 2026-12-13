import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { runCli } from '../helpers/cli';
import { commitAll, git, gitEnv, initRepo } from '../helpers/git';
import { tempDir } from '../helpers/tmp';

const entry = (id: string) => `  - id: ${id}
    title: T
    type: bug
    status: open
    severity: low
    area: a
    files: []
    finding: F.
    trigger: T.
    logged: 2026-12-01
`;

const log = (nextId: number, ids: string[]) =>
  `version: 1\nnext_id: ${nextId}\ntodos:${ids.length ? `\n${ids.map(entry).join('')}` : ' []\n'}`;

function check(dir: string, ...args: string[]) {
  return runCli(['check', '--json', ...args], dir, gitEnv());
}

async function json(dir: string, ...args: string[]) {
  const result = await check(dir, ...args);
  return {
    code: result.code,
    stderr: result.stderr,
    body: JSON.parse(result.stdout || 'null') as {
      baseline: {
        ref: string | null;
        commit: string | null;
        checked: boolean;
        reason: string | null;
      };
      diagnostics: { code: string; entry: string | null }[];
    } | null,
  };
}

/** A repo whose committed log has next_id 5 and the entries TODO-1 and TODO-4. */
function committedRepo(): string {
  const dir = tempDir();
  initRepo(dir);
  writeFileSync(join(dir, 'TODO.yaml'), log(5, ['TODO-1', 'TODO-4']));
  commitAll(dir, 'log');
  return dir;
}

describe('the git baseline', () => {
  it('is checked against HEAD when the file is tracked', async () => {
    const dir = committedRepo();
    writeFileSync(join(dir, 'TODO.yaml'), log(6, ['TODO-4', 'TODO-5']));
    const { code, body } = await json(dir);
    expect(code).toBe(0);
    expect(body?.baseline).toEqual({
      ref: 'HEAD',
      commit: git(dir, ['rev-parse', 'HEAD']).trim(),
      checked: true,
      reason: null,
    });
  });

  it('reports a lowered next_id', async () => {
    const dir = committedRepo();
    writeFileSync(join(dir, 'TODO.yaml'), log(2, ['TODO-1']));
    const { code, body } = await json(dir);
    expect(code).toBe(1);
    expect(body?.diagnostics.map((d) => d.code)).toEqual(['baseline-next-id-lowered']);
  });

  it('reports a reused id', async () => {
    const dir = committedRepo();
    writeFileSync(join(dir, 'TODO.yaml'), log(5, ['TODO-1', 'TODO-3', 'TODO-4']));
    const { code, body } = await json(dir);
    expect(code).toBe(1);
    expect(body?.diagnostics.map((d) => [d.code, d.entry])).toEqual([
      ['baseline-id-reused', 'TODO-3'],
    ]);
  });

  it('is skipped outside a repository', async () => {
    const dir = tempDir();
    writeFileSync(join(dir, 'TODO.yaml'), log(1, []));
    const { code, body } = await json(dir);
    expect(code).toBe(0);
    expect(body?.baseline).toEqual({
      ref: 'HEAD',
      commit: null,
      checked: false,
      reason: 'not inside a git work tree',
    });
  });

  it('is skipped for an untracked file', async () => {
    const dir = tempDir();
    initRepo(dir);
    commitAll(dir, 'empty');
    writeFileSync(join(dir, 'TODO.yaml'), log(1, []));
    const { body } = await json(dir);
    expect(body?.baseline.reason).toBe('the log file is not tracked by git');
  });

  it('is skipped in a repository without commits', async () => {
    const dir = tempDir();
    initRepo(dir);
    writeFileSync(join(dir, 'TODO.yaml'), log(1, []));
    git(dir, ['add', 'TODO.yaml']);
    const { code, body } = await json(dir);
    expect(code).toBe(0);
    expect(body?.baseline.reason).toBe('HEAD does not resolve to a commit');
  });

  it('is skipped when the file is staged but not yet committed', async () => {
    const dir = tempDir();
    initRepo(dir);
    commitAll(dir, 'empty');
    writeFileSync(join(dir, 'TODO.yaml'), log(1, []));
    git(dir, ['add', 'TODO.yaml']);
    const { body } = await json(dir);
    expect(body?.baseline.reason).toBe('the log file does not exist at HEAD');
  });

  it('is skipped when the committed version is not a v1 log', async () => {
    const dir = tempDir();
    initRepo(dir);
    writeFileSync(join(dir, 'TODO.yaml'), '# Next unused id: TODO-9\ntodos: []\n');
    commitAll(dir, 'old format');
    writeFileSync(join(dir, 'TODO.yaml'), log(1, []));
    const { code, body } = await json(dir);
    expect(code).toBe(0);
    expect(body?.baseline.reason).toBe('the version at HEAD is not a readable v1 log');
  });

  it('is disabled with --no-git', async () => {
    const dir = committedRepo();
    writeFileSync(join(dir, 'TODO.yaml'), log(2, ['TODO-1']));
    const { code, body } = await json(dir, '--no-git');
    expect(code).toBe(0);
    expect(body?.baseline).toEqual({
      ref: null,
      commit: null,
      checked: false,
      reason: 'disabled with --no-git',
    });
  });

  it('compares against --base', async () => {
    const dir = committedRepo();
    git(dir, ['branch', 'target']);
    writeFileSync(join(dir, 'TODO.yaml'), log(9, ['TODO-1', 'TODO-4', 'TODO-8']));
    commitAll(dir, 'more');
    // Lowering next_id is fine against the old target (5) but not against HEAD (9).
    writeFileSync(join(dir, 'TODO.yaml'), log(6, ['TODO-1', 'TODO-4']));
    expect((await json(dir)).code).toBe(1);
    const { code, body } = await json(dir, '--base', 'target');
    expect(code).toBe(0);
    expect(body?.baseline).toEqual({
      ref: 'target',
      commit: git(dir, ['rev-parse', 'target']).trim(),
      checked: true,
      reason: null,
    });
  });

  it('rejects a --base that does not name a commit', async () => {
    const dir = committedRepo();
    const result = await check(dir, '--base', 'no-such-branch');
    expect(result.code).toBe(2);
    expect(result.stdout).toBe('');
    expect(result.stderr).toContain('--base: "no-such-branch" does not name a commit');
  });

  it('rejects a --base that looks like an option', async () => {
    const dir = committedRepo();
    const result = await check(dir, '--base=--output=x');
    expect(result.code).toBe(2);
    expect(result.stderr).toContain('is not a git ref');
  });

  it('works for a log file in a subdirectory with spaces and non-ASCII characters', async () => {
    const dir = tempDir();
    initRepo(dir);
    const sub = join(dir, 'sub dir', 'ünïcode');
    mkdirSync(sub, { recursive: true });
    writeFileSync(join(sub, 'TODO.yaml'), log(5, ['TODO-4']));
    commitAll(dir, 'log');
    writeFileSync(join(sub, 'TODO.yaml'), log(5, ['TODO-2', 'TODO-4']));
    const { code, body } = await json(sub);
    expect(code).toBe(1);
    expect(body?.baseline.checked).toBe(true);
    expect(body?.diagnostics.map((d) => d.code)).toEqual(['baseline-id-reused']);
  });

  it('reads the committed bytes when the working copy has CRLF endings', async () => {
    const dir = committedRepo();
    writeFileSync(join(dir, 'TODO.yaml'), log(5, ['TODO-1', 'TODO-4']).replace(/\n/g, '\r\n'));
    const { code, body } = await json(dir);
    expect(code).toBe(0);
    expect(body?.baseline.checked).toBe(true);
  });
});

describe('the git baseline with --base (R1 regressions)', () => {
  /** main: TODO-1, TODO-2 (next_id 3); feature is cut here. main then adds TODO-3 and resolves TODO-1. */
  function branchedRepo(): string {
    const dir = tempDir();
    initRepo(dir);
    writeFileSync(join(dir, 'TODO.yaml'), log(3, ['TODO-1', 'TODO-2']));
    commitAll(dir, 'log');
    git(dir, ['branch', 'feature']);
    writeFileSync(join(dir, 'TODO.yaml'), log(4, ['TODO-2', 'TODO-3']));
    commitAll(dir, 'progress on main');
    git(dir, ['checkout', '--quiet', 'feature']);
    return dir;
  }

  it('compares with the merge base, so a branch behind its target passes (F4)', async () => {
    const dir = branchedRepo();
    const { code, body } = await json(dir, '--base', 'main');
    expect(body?.diagnostics).toEqual([]);
    expect(code).toBe(0);
    expect(body?.baseline).toEqual({
      ref: 'main',
      commit: git(dir, ['merge-base', 'main', 'HEAD']).trim(),
      checked: true,
      reason: null,
    });
  });

  it('still reports a next_id lowered on the branch itself (F4)', async () => {
    const dir = branchedRepo();
    writeFileSync(join(dir, 'TODO.yaml'), log(2, ['TODO-1']));
    const { code, body } = await json(dir, '--base', 'main');
    expect(code).toBe(1);
    expect(body?.diagnostics.map((d) => d.code)).toEqual(['baseline-next-id-lowered']);
    const human = await runCli(['check', '--base', 'main'], dir, gitEnv());
    expect(human.stderr).toContain('lower than 3 at the merge base with main');
  });

  it('is a usage error when the ref has no common history with HEAD (F4)', async () => {
    const dir = committedRepo();
    git(dir, ['checkout', '--quiet', '--orphan', 'unrelated']);
    commitAll(dir, 'unrelated history');
    git(dir, ['checkout', '--quiet', 'main']);
    const result = await check(dir, '--base', 'unrelated');
    expect(result.code).toBe(2);
    expect(result.stdout).toBe('');
    expect(result.stderr).toContain('have no common history');
  });

  it('is a usage error outside a work tree, not a silent skip (F13)', async () => {
    const dir = tempDir();
    writeFileSync(join(dir, 'TODO.yaml'), log(1, []));
    const result = await check(dir, '--base', 'main');
    expect(result.code).toBe(2);
    expect(result.stderr).toBe(
      'offscope: --base main: the log file is not inside a git work tree; the git comparison cannot run.\n',
    );
  });

  it('finds a tracked TODO.yaml named in another case with --file (F13)', async () => {
    const dir = committedRepo();
    writeFileSync(join(dir, 'probe-CASE'), '');
    if (!existsSync(join(dir, 'probe-case'))) return; // only on a case-insensitive file system
    writeFileSync(join(dir, 'TODO.yaml'), log(2, ['TODO-1']));
    const { code, body } = await json(dir, '--file', 'todo.yaml');
    expect(body?.baseline.checked).toBe(true);
    expect(code).toBe(1);
  });
});
