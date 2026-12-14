/**
 * Reads the git history of the log file for src/core/history.ts: the commits that changed it, and
 * the file's version in each of them and in their parents. A handful of git processes whatever the
 * number of commits: one log per path the file had, and one `cat-file --batch` for every version.
 * Git always runs without a shell, with an argument array.
 */
import { execFile, spawn } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import type { HistoryCommit } from '../core/history';

/** Settings that keep the user's git configuration from changing what is parsed. */
const GIT_OPTIONS = [
  '--literal-pathspecs',
  '-c',
  'log.follow=false',
  '-c',
  'log.showSignature=false',
  '-c',
  'core.quotePath=false',
];

/** At most this many renames of the log file are followed back. */
const MAX_RENAMES = 10;

interface GitResult {
  ok: boolean;
  stdout: string;
  missing: boolean;
}

function git(args: string[], cwd: string): Promise<GitResult> {
  return new Promise((done) => {
    execFile(
      'git',
      [...GIT_OPTIONS, ...args],
      { cwd, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, windowsHide: true },
      (error, stdout) => {
        const missing = (error as NodeJS.ErrnoException | null)?.code === 'ENOENT';
        done({ ok: error === null, stdout, missing });
      },
    );
  });
}

/** What src/core/history.ts needs, read from git. */
export interface GitHistory {
  /** Oldest first. */
  commits: HistoryCommit[];
  /** Version key (`<commit>:<path>`) to blob id; absent when the file is not there. */
  blobs: Map<string, string>;
  /** Blob id to its bytes. */
  contents: Map<string, Uint8Array>;
  /** The version key at HEAD, when HEAD has the file. */
  head: string | null;
  shallow: boolean;
}

export type GitHistoryResult =
  | { ok: true; history: GitHistory }
  | { ok: false; reason: 'git is not available' | 'the log file is not inside a git work tree' };

/** The file's path as the file system spells it (its real case), so that git finds it. */
function realSpelling(file: string): string {
  try {
    return realpathSync.native(file);
  } catch {
    return file;
  }
}

const nul = (text: string) => text.split('\0');

/** A commit that created `path` by renaming another file, and the other file's path. */
interface Rename {
  commit: string;
  parent: string;
  from: string;
}

/** The newest commit (reachable from `start`) that created `path` by a rename, if any. */
async function findRename(cwd: string, start: string, path: string): Promise<Rename | null> {
  const created = await git(
    ['log', '--diff-filter=A', '--format=%H%x00%P', start, '--', path],
    cwd,
  );
  if (!created.ok) return null;
  for (const line of created.stdout.split('\n')) {
    const [commit, parents] = line.split('\0');
    const parent = parents?.split(' ')[0];
    if (!commit || !parent) continue;
    const diff = await git(
      ['diff-tree', '-M', '-r', '--name-status', '-z', '--no-commit-id', parent, commit],
      cwd,
    );
    if (!diff.ok) continue;
    const fields = nul(diff.stdout);
    for (let i = 0; i < fields.length;) {
      const status = fields[i] ?? '';
      if (status.startsWith('R') || status.startsWith('C')) {
        if (status.startsWith('R') && fields[i + 2] === path && fields[i + 1]) {
          return { commit, parent, from: fields[i + 1] ?? '' };
        }
        i += 3;
      } else {
        i += 2;
      }
    }
    // The newest creation was not a rename: the file was added as a new file there.
    return null;
  }
  return null;
}

interface LogRecord {
  hash: string;
  short: string;
  parents: string[];
  date: string;
  subject: string;
}

/** The commits in `range` that changed `path`, newest first (topological order). */
async function logCommits(cwd: string, range: string[], path: string): Promise<LogRecord[] | null> {
  const result = await git(
    [
      'log',
      '--topo-order',
      '--encoding=UTF-8',
      '--no-color',
      '-z',
      '--format=%H%x00%h%x00%P%x00%aI%x00%s%x00',
      ...range,
      '--',
      path,
    ],
    cwd,
  );
  if (!result.ok) return null;
  const fields = nul(result.stdout);
  const records: LogRecord[] = [];
  // Each record is five fields and the empty field of its terminator.
  for (let i = 0; i + 4 < fields.length; i += 6) {
    const [hash, short, parents, date, subject] = fields.slice(i, i + 5);
    if (!hash) break;
    records.push({
      hash,
      short: short ?? hash.slice(0, 7),
      parents: (parents ?? '').split(' ').filter((p) => p !== ''),
      date: (date ?? '').slice(0, 10),
      subject: subject ?? '',
    });
  }
  return records;
}

/** Reads the objects named `<commit>:<path>` with one `git cat-file --batch`. */
function catFile(
  cwd: string,
  names: readonly string[],
): Promise<{ blobs: Map<string, string>; contents: Map<string, Uint8Array> } | null> {
  return new Promise((done) => {
    const child = spawn('git', [...GIT_OPTIONS, 'cat-file', '--batch'], {
      cwd,
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'ignore'],
    });
    const chunks: Buffer[] = [];
    child.stdout.on('data', (chunk: Buffer) => chunks.push(chunk));
    child.on('error', () => {
      done(null);
    });
    child.on('close', (code) => {
      if (code !== 0) {
        done(null);
        return;
      }
      done(parseBatch(Buffer.concat(chunks), names));
    });
    child.stdin.on('error', () => {
      // The process ended early; 'close' reports it.
    });
    child.stdin.end(names.map((n) => `${n}\n`).join(''));
  });
}

/** Parses `cat-file --batch` output: per name a header line, then the content and a line feed. */
function parseBatch(
  output: Buffer,
  names: readonly string[],
): { blobs: Map<string, string>; contents: Map<string, Uint8Array> } | null {
  const blobs = new Map<string, string>();
  const contents = new Map<string, Uint8Array>();
  let offset = 0;
  for (const name of names) {
    const end = output.indexOf(0x0a, offset);
    if (end === -1) return null;
    const header = output.toString('utf8', offset, end);
    offset = end + 1;
    const match = /^([0-9a-f]+) (\w+) (\d+)$/.exec(header);
    if (!match) continue; // "<name> missing" or "ambiguous": the file is not there.
    const [, id = '', type, size = '0'] = match;
    const length = Number(size);
    if (type === 'blob') {
      blobs.set(name, id);
      if (!contents.has(id)) contents.set(id, output.subarray(offset, offset + length));
    }
    offset += length + 1;
  }
  return { blobs, contents };
}

/**
 * The history of the log file: the commits that changed it (following renames), oldest first,
 * and its versions. Fails only when git is missing or the file is not inside a work tree; a
 * repository without commits, or a file that was never committed, has an empty history.
 */
export async function readGitHistory(file: string): Promise<GitHistoryResult> {
  const real = realSpelling(file);
  const info = await git(
    [
      'rev-parse',
      '--is-inside-work-tree',
      '--is-shallow-repository',
      '--show-prefix',
      '--show-cdup',
    ],
    dirname(real),
  );
  if (info.missing) return { ok: false, reason: 'git is not available' };
  const [inside, shallow, prefix = '', cdup = ''] = info.stdout.split('\n');
  if (!info.ok || inside !== 'true') {
    return { ok: false, reason: 'the log file is not inside a git work tree' };
  }
  // Git runs at the top of the work tree: every path below is relative to it.
  const cwd = resolve(dirname(real), cdup === '' ? '.' : cdup);
  const empty: GitHistory = {
    commits: [],
    blobs: new Map(),
    contents: new Map(),
    head: null,
    shallow: shallow === 'true',
  };
  const path = `${prefix}${basename(real)}`;
  if (path.includes('\n')) return { ok: true, history: empty };

  const headCommit = await git(['rev-parse', '--verify', '--quiet', 'HEAD^{commit}'], cwd);
  if (!headCommit.ok) return { ok: true, history: empty };
  const head = headCommit.stdout.trim();

  // Path segments, newest first: the file's path from `start`, down to the rename that created it.
  interface Segment {
    path: string;
    records: LogRecord[];
    /** The commit that created this path by renaming the next segment's path. */
    rename: Rename | null;
  }
  const segments: Segment[] = [];
  let start = head;
  let current = path;
  for (let i = 0; i <= MAX_RENAMES; i += 1) {
    const rename = i < MAX_RENAMES ? await findRename(cwd, start, current) : null;
    const range = rename ? [start, `^${rename.parent}`] : [start];
    const records = await logCommits(cwd, range, current);
    if (records === null) return { ok: true, history: empty };
    segments.push({ path: current, records, rename });
    if (!rename) break;
    start = rename.parent;
    current = rename.from;
  }

  const seen = new Set<string>();
  const planned: { record: LogRecord; own: string; parents: string[] }[] = [];
  for (const segment of segments) {
    for (const record of segment.records) {
      if (seen.has(record.hash)) continue;
      seen.add(record.hash);
      const renamed = segment.rename?.commit === record.hash ? segment.rename : null;
      planned.push({
        record,
        own: `${record.hash}:${segment.path}`,
        parents: record.parents.map(
          (p, i) => `${p}:${renamed && i === 0 ? renamed.from : segment.path}`,
        ),
      });
    }
  }
  const headKey = `${head}:${path}`;
  const names = [...new Set([headKey, ...planned.flatMap((p) => [p.own, ...p.parents])])];
  const objects = await catFile(cwd, names);
  if (objects === null) return { ok: true, history: empty };

  // Versions are keyed by blob id: the same content is read once.
  const key = (name: string) => objects.blobs.get(name) ?? null;
  const commits = planned.reverse().map(({ record, own, parents }): HistoryCommit => ({
    hash: record.hash,
    short: record.short,
    date: record.date,
    subject: record.subject,
    version: key(own),
    parents: parents.map(key),
  }));
  return {
    ok: true,
    history: {
      commits,
      blobs: objects.blobs,
      contents: objects.contents,
      head: key(headKey),
      shallow: shallow === 'true',
    },
  };
}
