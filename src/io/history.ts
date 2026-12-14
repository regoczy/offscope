/**
 * Reads the git history of the log file for src/core/history.ts: the commits that changed it, and
 * the file's version in each of them and in their parents. A handful of git processes whatever the
 * number of commits: one log per path the file had, one `cat-file --batch` for the trees that
 * name the versions, and one for the distinct versions. Git always runs without a shell, with an
 * argument array, and never fetches from the network.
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

/**
 * Git must not fetch from the network: in a partial clone, reading an old version would download
 * it from the remote (git 2.45 and later honour this; older versions ignore it).
 */
export const GIT_ENV: NodeJS.ProcessEnv = { ...process.env, GIT_NO_LAZY_FETCH: '1' };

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
      { cwd, env: GIT_ENV, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, windowsHide: true },
      (error, stdout) => {
        const missing = (error as NodeJS.ErrnoException | null)?.code === 'ENOENT';
        done({ ok: error === null, stdout, missing });
      },
    );
  });
}

/** Receives the bytes of each distinct version (by blob id), once, as git delivers them. */
export type BlobHandler = (blob: string, bytes: Uint8Array) => void;

/** What src/core/history.ts needs, read from git. */
export interface GitHistory {
  /** Oldest first. */
  commits: HistoryCommit[];
  /** Version key (`<commit>:<path>`) to blob id; absent when the file is not there. */
  blobs: Map<string, string>;
  /** Blob ids whose bytes are not in this repository (a partial clone). */
  missing: Set<string>;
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

/** One object of a `cat-file --batch` answer; null when git has no such object here. */
interface BatchObject {
  oid: string;
  type: string;
  content: Buffer;
}

/**
 * Asks one `git cat-file --batch` for `requests` and hands each answer to `each`, in request
 * order, as the output arrives: only the object being read is held in memory. Resolves to false
 * when git failed.
 */
function catFile(
  cwd: string,
  requests: readonly string[],
  each: (index: number, object: BatchObject | null) => void,
): Promise<boolean> {
  return new Promise((done) => {
    const child = spawn('git', [...GIT_OPTIONS, 'cat-file', '--batch'], {
      cwd,
      env: GIT_ENV,
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'ignore'],
    });
    let chunks: Buffer[] = [];
    let buffered = 0;
    let index = 0;
    /** The header of the object whose content is awaited. */
    let header: { oid: string; type: string; length: number } | null = null;
    let failed = false;
    const flat = (): Buffer => {
      const [only] = chunks;
      const all = chunks.length === 1 && only ? only : Buffer.concat(chunks, buffered);
      chunks = [all];
      return all;
    };
    const consume = (n: number) => {
      const rest = flat().subarray(n);
      chunks = rest.length > 0 ? [rest] : [];
      buffered = rest.length;
    };
    child.stdout.on('data', (chunk: Buffer) => {
      chunks.push(chunk);
      buffered += chunk.length;
      for (;;) {
        if (header === null) {
          const all = flat();
          const end = all.indexOf(0x0a);
          if (end === -1) return;
          const line = all.toString('utf8', 0, end);
          consume(end + 1);
          const match = /^([0-9a-f]+) (\w+) (\d+)$/.exec(line);
          if (match) {
            header = { oid: match[1] ?? '', type: match[2] ?? '', length: Number(match[3]) };
          } else {
            // "<request> missing" or "<request> ambiguous".
            if (index < requests.length) each(index, null);
            index += 1;
          }
          continue;
        }
        if (buffered < header.length + 1) return;
        // A copy, so that the chunks it came from can be freed.
        const content = Buffer.from(flat().subarray(0, header.length));
        consume(header.length + 1);
        if (index < requests.length) {
          try {
            each(index, { oid: header.oid, type: header.type, content });
          } catch {
            failed = true;
          }
        }
        index += 1;
        header = null;
      }
    });
    child.on('error', () => {
      done(false);
    });
    child.on('close', (code) => {
      done(code === 0 && !failed && index === requests.length);
    });
    child.stdin.on('error', () => {
      // The process ended early; 'close' reports it.
    });
    child.stdin.end(requests.map((r) => `${r}\n`).join(''));
  });
}

/** Splits a path into its directory (`''` for the top) and its last segment. */
function splitPath(path: string): { dir: string; name: string } {
  const slash = path.lastIndexOf('/');
  return slash === -1
    ? { dir: '', name: path }
    : { dir: path.slice(0, slash), name: path.slice(slash + 1) };
}

/**
 * The blob id of `name` in a tree object, or null when the tree has no file of that name (a
 * directory or a submodule of that name is not the file). Tree entries are `<mode> <name>\0` and
 * the raw object id, whose length follows from the tree's own id (SHA-1 or SHA-256).
 */
export function blobInTree(tree: Buffer, treeOid: string, name: string): string | null {
  const hashLength = treeOid.length / 2;
  const wanted = Buffer.from(name, 'utf8');
  let offset = 0;
  while (offset < tree.length) {
    const space = tree.indexOf(0x20, offset);
    const nul = tree.indexOf(0, space + 1);
    if (space === -1 || nul === -1) return null;
    const mode = tree.toString('latin1', offset, space);
    const hash = tree.subarray(nul + 1, nul + 1 + hashLength);
    if (tree.subarray(space + 1, nul).equals(wanted)) {
      return mode === '40000' || mode === '160000' ? null : hash.toString('hex');
    }
    offset = nul + 1 + hashLength;
  }
  return null;
}

/**
 * The versions named `<commit>:<path>`: the blob id of each; the bytes of each distinct blob are
 * read once and handed to `onBlob` as they arrive. The ids come from the tree objects of the file's directory, so that a blob that is
 * missing from a partial clone is told apart from a file that is not there: its id is known, its
 * bytes are not (`missing`). Null when git failed.
 */
async function readVersions(
  cwd: string,
  names: readonly string[],
  onBlob: BlobHandler,
): Promise<{ blobs: Map<string, string>; missing: Set<string> } | null> {
  const trees = new Map<string, { name: string; keys: string[] }>();
  for (const key of names) {
    const colon = key.indexOf(':');
    const { dir, name } = splitPath(key.slice(colon + 1));
    const tree = `${key.slice(0, colon)}:${dir}`;
    const known = trees.get(tree);
    if (known) known.keys.push(key);
    else trees.set(tree, { name, keys: [key] });
  }
  const treeList = [...trees.values()];
  const blobs = new Map<string, string>();
  const treesRead = await catFile(cwd, [...trees.keys()], (index, object) => {
    const tree = treeList[index];
    if (!tree || object?.type !== 'tree') return;
    const blob = blobInTree(object.content, object.oid, tree.name);
    if (blob !== null) for (const key of tree.keys) blobs.set(key, blob);
  });
  if (!treesRead) return null;

  const ids = [...new Set(blobs.values())];
  const missing = new Set<string>();
  const blobsRead = await catFile(cwd, ids, (index, object) => {
    const id = ids[index] ?? '';
    if (object === null) missing.add(id);
    else if (object.type === 'blob') onBlob(id, object.content);
  });
  if (!blobsRead) return null;
  return { blobs, missing };
}

/**
 * The history of the log file: the commits that changed it (following renames), oldest first,
 * and the blob id of its versions (their bytes go to `onBlob`). Fails only when git is missing or the file is not inside a work tree; a
 * repository without commits, or a file that was never committed, has an empty history.
 */
export async function readGitHistory(file: string, onBlob: BlobHandler): Promise<GitHistoryResult> {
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
    missing: new Set(),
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
  const objects = await readVersions(cwd, names, onBlob);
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
      missing: objects.missing,
      head: key(headKey),
      shallow: shallow === 'true',
    },
  };
}
