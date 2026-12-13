/**
 * The git access `check` needs: is the log file tracked, and what does it look like at a ref.
 * Git always runs without a shell, with an argument array.
 */
import { execFile } from 'node:child_process';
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

/**
 * The content of the log file at `ref`. `explicit` is true when the user passed `--base`: a ref
 * that does not resolve is then a usage error instead of a silent skip.
 */
export async function readBaseVersion(
  file: string,
  ref: string,
  explicit: boolean,
): Promise<BaseInput> {
  const cwd = dirname(file);
  const name = basename(file);
  const skip = (reason: string): BaseInput => ({ kind: 'skipped', ref, reason });

  if (explicit && ref.startsWith('-')) {
    throw new UsageError(`--base: "${ref}" is not a git ref.`);
  }
  const inside = await git(['rev-parse', '--is-inside-work-tree'], cwd);
  if (inside.missing) return skip('git is not available');
  if (!inside.ok || inside.stdout.trim() !== 'true') return skip('not inside a git work tree');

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

  const shown = await git(['show', `${resolved.stdout.trim()}:./${name}`], cwd);
  if (!shown.ok) return skip(`the log file does not exist at ${ref}`);
  return { kind: 'text', ref, text: shown.stdout };
}
