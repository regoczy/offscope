/**
 * The git access `check` needs: is the log file tracked, and what does it look like at a ref.
 * Git always runs without a shell, with an argument array.
 */
import { execFile } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { basename, dirname } from 'node:path';
import type { BaseInput } from '../core/check';
import { UsageError } from './errors';
import { GIT_ENV } from './history';

interface GitResult {
  ok: boolean;
  stdout: string;
  /** Set when git itself could not be started. */
  missing: boolean;
}

/**
 * Runs git. `env` is the process environment unless given: `check --base` may let git fetch a
 * missing version in a partial clone (the user asked for that comparison); `related` may not.
 */
function runGit(
  args: string[],
  cwd: string,
  env: NodeJS.ProcessEnv = process.env,
): Promise<GitResult> {
  return new Promise((done) => {
    execFile(
      'git',
      args,
      { cwd, env, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, windowsHide: true },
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
  const inside = await runGit(['rev-parse', '--is-inside-work-tree'], cwd);
  if (inside.missing)
    return explicit ? refuse('git is not available') : skip('git is not available');
  if (!inside.ok || inside.stdout.trim() !== 'true') {
    return explicit
      ? refuse('the log file is not inside a git work tree')
      : skip('not inside a git work tree');
  }

  const tracked = await runGit(['ls-files', '--error-unmatch', '--', name], cwd);
  if (!tracked.ok) return skip('the log file is not tracked by git');

  const resolved = await runGit(['rev-parse', '--verify', '--quiet', `${ref}^{commit}`], cwd);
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
    const base = await runGit(['merge-base', commit, 'HEAD'], cwd);
    if (!base.ok || base.stdout.trim() === '') {
      throw new UsageError(
        `--base: "${ref}" and HEAD have no common history here. In CI, fetch more history (for example with a full-depth checkout).`,
      );
    }
    commit = base.stdout.trim();
  }

  const shown = await runGit(['show', `${commit}:./${name}`], cwd);
  if (!shown.ok)
    return skip(`the log file does not exist at ${explicit ? `the merge base with ${ref}` : ref}`);
  return { kind: 'text', ref, commit, mergeBase: explicit, text: shown.stdout };
}

/** Where `related` takes its changed paths from. */
export type ChangeSource = { kind: 'diff'; ref: string } | { kind: 'staged' };

/** NUL-separated git output as a list of paths. */
const nulList = (stdout: string) => stdout.split('\0').filter((p) => p !== '');

/**
 * The paths that changed, relative to the directory of the log file (forward slashes), limited to
 * that directory. `diff`: the working tree against `ref`, staged or not, plus untracked files; in
 * a repository without commits and with the default ref `HEAD`, every file in the index plus the
 * untracked files. `staged`: the index against HEAD. The caller asked for git explicitly, so
 * anything that keeps the comparison from running is a usage error.
 */
export async function changedPaths(file: string, source: ChangeSource): Promise<string[]> {
  const cwd = dirname(realSpelling(file));
  const option = source.kind === 'diff' ? `--diff=${source.ref}` : '--staged';
  const refuse = (reason: string): never => {
    throw new UsageError(`${option}: ${reason}.`);
  };
  if (source.kind === 'diff' && (source.ref === '' || source.ref.startsWith('-'))) {
    refuse(`"${source.ref}" is not a git ref`);
  }

  const git = (args: string[], dir: string) => runGit(args, dir, GIT_ENV);
  const inside = await git(['rev-parse', '--is-inside-work-tree'], cwd);
  if (inside.missing) refuse('git is not available');
  if (!inside.ok || inside.stdout.trim() !== 'true') {
    refuse('the log file is not inside a git work tree');
  }

  const run = async (args: string[]) => {
    const result = await git(args, cwd);
    if (!result.ok) refuse(`"git ${args[0] ?? ''}" failed`);
    return nulList(result.stdout);
  };
  const untracked = () => run(['ls-files', '-z', '--others', '--exclude-standard']);

  if (source.kind === 'staged') {
    return run(['diff', '--cached', '--name-only', '--no-renames', '--relative', '-z']);
  }

  const resolved = await git(['rev-parse', '--verify', '--quiet', `${source.ref}^{commit}`], cwd);
  if (!resolved.ok) {
    const head = await git(['rev-parse', '--verify', '--quiet', 'HEAD'], cwd);
    if (source.ref === 'HEAD' && !head.ok) {
      // No commits yet: everything in the index is new.
      return unique([...(await run(['ls-files', '-z', '--cached'])), ...(await untracked())]);
    }
    refuse(`"${source.ref}" does not name a commit in this repository`);
  }
  const commit = resolved.stdout.trim();
  const changed = await run([
    'diff',
    '--name-only',
    '--no-renames',
    '--relative',
    '-z',
    commit,
    '--',
  ]);
  return unique([...changed, ...(await untracked())]);
}

const unique = (paths: readonly string[]) => [...new Set(paths)];

/** Where a directory is in git, for `init --claude`; null when it is not in a work tree. */
export interface WorkTreePlace {
  /** The directory's path below the top of the work tree (`packages/web/`); empty at the top. */
  prefix: string;
  /** Those of the given paths (relative to the directory) that git ignores and does not track. */
  ignored: string[];
}

/**
 * Whether `dir` is the top of a git work tree, and which of `paths` git would leave out of a
 * commit. Null when git is not installed or `dir` is not inside a work tree.
 */
export async function workTreePlace(
  dir: string,
  paths: readonly string[],
): Promise<WorkTreePlace | null> {
  const git = (args: string[]) => runGit(args, dir, GIT_ENV);
  const place = await git(['rev-parse', '--is-inside-work-tree', '--show-prefix']);
  const [inside, prefix = ''] = place.stdout.split(/\r?\n/);
  if (!place.ok || inside !== 'true') return null;
  // Exit 1 means "none is ignored"; tracked files are never reported.
  const ignored = await git(['check-ignore', '--', ...paths]);
  return { prefix, ignored: ignored.stdout.split(/\r?\n/).filter((p) => p !== '') };
}
