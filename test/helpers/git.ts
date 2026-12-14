import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tempDir } from './tmp';

/** An environment that keeps the user's git configuration out of the tests. */
export function gitEnv(): NodeJS.ProcessEnv {
  const home = tempDir();
  const config = join(home, 'gitconfig');
  writeFileSync(config, '');
  return {
    ...process.env,
    HOME: home,
    GIT_CONFIG_GLOBAL: config,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_AUTHOR_NAME: 'Test',
    GIT_AUTHOR_EMAIL: 'test@example.com',
    GIT_COMMITTER_NAME: 'Test',
    GIT_COMMITTER_EMAIL: 'test@example.com',
  };
}

export function git(cwd: string, args: string[], env: NodeJS.ProcessEnv = {}): string {
  return execFileSync('git', args, {
    cwd,
    env: { ...gitEnv(), ...env },
    encoding: 'utf8',
    windowsHide: true,
  });
}

/** `git init` with a fixed default branch and LF-preserving settings. */
export function initRepo(dir: string): void {
  git(dir, ['init', '--quiet', '--initial-branch=main']);
  git(dir, ['config', 'core.autocrlf', 'false']);
  git(dir, ['config', 'commit.gpgsign', 'false']);
}

/** Commits everything; `date` (`2026-12-05` or an ISO time) sets the author and committer date. */
export function commitAll(dir: string, message: string, date?: string): void {
  git(dir, ['add', '--all']);
  const when =
    date === undefined ? undefined : date.length === 10 ? `${date}T12:00:00+00:00` : date;
  const env = when === undefined ? {} : { GIT_AUTHOR_DATE: when, GIT_COMMITTER_DATE: when };
  git(dir, ['commit', '--quiet', '--allow-empty', '-m', message], env);
}
