/**
 * The git access `check` needs: is the log file tracked, and what does it look like at a ref.
 * Git always runs without a shell, with an argument array.
 */
import { execFile } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { basename, dirname } from 'node:path';
import type { BaseInput } from '../core/check';
import { UsageError } from './errors';

interface GitResult {
  ok: boolean;
  stdout: string;
  /** Set when git itself could not be started. */
  missing: boolean;
}

function git(args: string[], cwd: string): Promise<GitResult> {
  return new Promise((done) => {
    execFile(
      'git',
      args,
      { cwd, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, windowsHide: true },
      (error, stdout) => {
        const missing = (error as NodeJS.ErrnoException | null)?.code === 'ENOENT';
        done({ ok: error === null, stdout, missing });
      },
    );
  });
}

/** The file's path as the file system spells it (its real case), so that git finds it. */
function realSpelling(file: string): string {
  try {
    return realpathSync.native(file);
  } catch {
    return file;
  }
}

/**
 * The content of the log file at the base. `explicit` is true when the user passed `--base`: the
 * base is then the merge base of `ref` and HEAD (the point the branch started from, so that
 * progress on the target branch since then does not count against the branch), and a baseline
 * that cannot run because git is missing, the directory is not a work tree, or `ref` does not
 * resolve is a usage error instead of a silent skip.
 */
export async function readBaseVersion(
  file: string,
  ref: string,
  explicit: boolean,
): Promise<BaseInput> {
  const real = realSpelling(file);
  const cwd = dirname(real);
  const name = basename(real);
  const skip = (reason: string): BaseInput => ({ kind: 'skipped', ref, reason });
  const refuse = (reason: string): never => {
    throw new UsageError(`--base ${ref}: ${reason}; the git comparison cannot run.`);
  };

  if (explicit && ref.startsWith('-')) {
    throw new UsageError(`--base: "${ref}" is not a git ref.`);
  }
  const inside = await git(['rev-parse', '--is-inside-work-tree'], cwd);
  if (inside.missing)
    return explicit ? refuse('git is not available') : skip('git is not available');
  if (!inside.ok || inside.stdout.trim() !== 'true') {
    return explicit
      ? refuse('the log file is not inside a git work tree')
      : skip('not inside a git work tree');
  }

  const tracked = await git(['ls-files', '--error-unmatch', '--', name], cwd);
  if (!tracked.ok) return skip('the log file is not tracked by git');

  const resolved = await git(['rev-parse', '--verify', '--quiet', `${ref}^{commit}`], cwd);
  if (!resolved.ok) {
    if (explicit) {
      throw new UsageError(
        `--base: "${ref}" does not name a commit in this repository. In CI, fetch it first (for example with a deeper checkout).`,
      );
    }
    return skip(`${ref} does not resolve to a commit`);
  }
  let commit = resolved.stdout.trim();
  if (explicit) {
    const base = await git(['merge-base', commit, 'HEAD'], cwd);
    if (!base.ok || base.stdout.trim() === '') {
      throw new UsageError(
        `--base: "${ref}" and HEAD have no common history here. In CI, fetch more history (for example with a full-depth checkout).`,
      );
    }
    commit = base.stdout.trim();
  }

  const shown = await git(['show', `${commit}:./${name}`], cwd);
  if (!shown.ok)
    return skip(`the log file does not exist at ${explicit ? `the merge base with ${ref}` : ref}`);
  return { kind: 'text', ref, commit, mergeBase: explicit, text: shown.stdout };
}
