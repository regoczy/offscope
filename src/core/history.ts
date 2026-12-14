/**
 * Resolved entries, derived from the git history of the log file (docs/spec.md, "history").
 * Nothing about resolved entries is stored: this module reads the versions of the log that the
 * commits contain and works out, for every id, the commit that introduced it and the commit that
 * removed it. Pure: the commits and the versions' text are passed in (src/io/history.ts reads
 * them from git).
 */
import { isMap, parseDocument } from 'yaml';
import { isCalendarDate } from './dates';
import { MAX_ALIAS_COUNT } from './document';
import { ANY_ID_PATTERN, FIELD_ORDER } from './model';
import type { FieldName } from './model';
import type { CommitRef, LenientEntry, ResolvedEntry } from './resolved';

export type { CommitRef, LenientEntry, ResolvedEntry } from './resolved';

/** The entries of one version, in file order, by id (the first of a duplicated id counts). */
export interface LenientVersion {
  entries: Map<string, LenientEntry>;
}

const LIST_FIELDS: ReadonlySet<FieldName> = new Set(['files', 'blocked_by']);

function lenientEntry(item: unknown): LenientEntry | null {
  if (typeof item !== 'object' || item === null || Array.isArray(item)) return null;
  const source = item as Record<string, unknown>;
  const id = source.id;
  if (typeof id !== 'string' || !ANY_ID_PATTERN.test(id)) return null;
  const entry: Record<string, unknown> = {};
  for (const field of FIELD_ORDER) {
    const value = source[field];
    if (LIST_FIELDS.has(field)) {
      if (Array.isArray(value)) entry[field] = value.filter((v) => typeof v === 'string');
    } else if (typeof value === 'string') {
      entry[field] = value;
    }
  }
  return entry as unknown as LenientEntry;
}

/** The value of a YAML document, or `FAILED` when it has errors or is not a mapping root. */
const FAILED = Symbol('failed');

function parseYaml(text: string, mappingRoot: boolean): unknown {
  const doc = parseDocument(text, {
    version: '1.2',
    schema: 'core',
    merge: false,
    uniqueKeys: false,
    prettyErrors: false,
  });
  if (doc.errors.length > 0) return FAILED;
  if (mappingRoot && !isMap(doc.contents)) return FAILED;
  try {
    return doc.toJS({ maxAliasCount: MAX_ALIAS_COUNT });
  } catch {
    return FAILED;
  }
}

function versionOf(items: readonly (LenientEntry | null)[]): LenientVersion {
  const entries = new Map<string, LenientEntry>();
  for (const entry of items) {
    if (entry && !entries.has(entry.id)) entries.set(entry.id, entry);
  }
  return { entries };
}

/** Reads a whole version as one YAML document. */
export function readWholeVersion(text: string): LenientVersion | null {
  const value = parseYaml(text.replace(/^\uFEFF/, ''), true);
  if (value === FAILED) return null;
  const root = value as Record<string, unknown>;
  if (!Object.hasOwn(root, 'todos')) return null;
  const todos = root.todos;
  if (todos !== null && !Array.isArray(todos)) return null;
  return versionOf((todos ?? []).map(lenientEntry));
}

/**
 * What the reading of one history has parsed: consecutive versions of a log share most of their
 * entries byte for byte, so each distinct entry text is parsed once.
 */
export interface VersionCache {
  /**
   * An entry's lines to the entry they hold (null: not an entry with an id), or FAILED. Versions
   * that share an entry's text share its object, so a long history holds each distinct entry once.
   */
  items: Map<string, LenientEntry | null | typeof FAILED>;
  /** A version without its entries to whether it is a mapping whose `todos` is null. */
  skeletons: Map<string, boolean>;
}

export const newVersionCache = (): VersionCache => ({ items: new Map(), skeletons: new Map() });

const TODOS_LINE = /^todos:[ \t]*(?:#.*)?\r?\n?$/;
/** A top-level `todos` key in any spelling. */
const TODOS_KEY = /^(?:todos|"todos"|'todos')[ \t]*:/;
const NEUTRAL_LINE = /^[ \t]*(?:#.*)?\r?\n?$/;
const ITEM_LINE = /^ *-(?:[ \t]|\r?\n?$)/;

/**
 * Splits the block list under a top-level `todos:` into one piece of text per item (with the
 * comments and blank lines that follow it), and the rest of the document. Null when the document
 * does not have that layout.
 */
function splitEntries(text: string): { skeleton: string; items: string[] } | null {
  // Every line keeps its line break, so that a piece ends exactly as it does in the document.
  const lines = text.split(/(?<=\n)/);
  const start = lines.findIndex((line) => TODOS_LINE.test(line));
  if (start === -1) return null;
  const items: string[][] = [];
  let indent = -1;
  let end = start + 1;
  for (; end < lines.length; end += 1) {
    const line = lines[end] ?? '';
    if (NEUTRAL_LINE.test(line)) {
      items.at(-1)?.push(line);
      continue;
    }
    if (line.startsWith('\t')) return null;
    const lineIndent = line.length - line.trimStart().length;
    const item = ITEM_LINE.test(line);
    if (indent === -1) {
      if (!item) break;
      indent = lineIndent;
    }
    if (item && lineIndent === indent) items.push([line]);
    else if (lineIndent > indent) items.at(-1)?.push(line);
    else break;
  }
  if (items.length === 0) return null;
  // A second `todos` key: the last one wins, which the pieces cannot tell.
  if (lines.some((line, i) => i !== start && TODOS_KEY.test(line))) return null;
  const skeleton = [...lines.slice(0, start + 1), ...lines.slice(end)].join('');
  return { skeleton, items: items.map((item) => item.join('')) };
}

/**
 * Reads a version entry by entry, with the cache; undefined when the layout cannot be read that
 * way with certainty (an alias across entries, a flow list, anything unusual) \u2013 then the whole
 * document decides.
 */
function readByEntry(text: string, cache: VersionCache): LenientVersion | undefined {
  const split = splitEntries(text);
  if (split === null) return undefined;
  let skeleton = cache.skeletons.get(split.skeleton);
  if (skeleton === undefined) {
    const value = parseYaml(split.skeleton, true);
    skeleton =
      value !== FAILED &&
      Object.hasOwn(value as object, 'todos') &&
      (value as Record<string, unknown>).todos === null;
    cache.skeletons.set(split.skeleton, skeleton);
  }
  if (!skeleton) return undefined;
  const todos: (LenientEntry | null)[] = [];
  for (const piece of split.items) {
    let item = cache.items.get(piece);
    if (item === undefined) {
      const value = parseYaml(piece, false);
      item = Array.isArray(value) && value.length === 1 ? lenientEntry(value[0]) : FAILED;
      cache.items.set(piece, item);
    }
    if (item === FAILED) return undefined;
    todos.push(item);
  }
  return versionOf(todos);
}

/**
 * Reads a version of the log leniently: a mapping with a `todos` list (`null` is empty), whatever
 * else it has or lacks. Null when the text is not such a document. With a cache shared across the
 * versions of a history, unchanged entries are not parsed again; the result is the same as
 * `readWholeVersion`.
 */
export function readVersion(
  text: string,
  cache: VersionCache = newVersionCache(),
): LenientVersion | null {
  const body = text.replace(/^\uFEFF/, '');
  return readByEntry(body, cache) ?? readWholeVersion(body);
}

/** A commit that changed the log file, with the versions it and its parents have. */
export interface HistoryCommit extends CommitRef {
  /** The key of the file's version in this commit; null when the file does not exist in it. */
  version: string | null;
  /** Per parent, the key of the file's version there; null when the parent lacks the file. */
  parents: (string | null)[];
}

export interface HistoryInput {
  /** The commits that changed the log file, oldest first (every parent before its children). */
  commits: readonly HistoryCommit[];
  /**
   * Each version key, read with `readVersion` (one cache for the whole history, so versions share
   * their unchanged entries); null when it cannot be read as a log (or is not UTF-8).
   */
  versions: ReadonlyMap<string, LenientVersion | null>;
  /** Version keys whose content is not in the repository (a partial clone without the blob). */
  missing?: ReadonlySet<string>;
  /** The version at HEAD; null when HEAD does not have the file (or there is no HEAD). */
  head: string | null;
  /** The entries of the log file as it is now (the working tree); null when it cannot be read. */
  current: LenientVersion | null;
  /** False for a shallow clone: older commits are missing. */
  complete: boolean;
}

export type IdState = 'resolved' | 'in-log' | 'uncommitted' | 'unknown';

export interface IdHistory {
  id: string;
  state: IdState;
  /**
   * `resolved`: the resolved entry. `in-log`: the current entry; `uncommitted`: the entry at HEAD;
   * both with `logged_by`. `unknown`: null.
   */
  entry: ResolvedEntry | (LenientEntry & { logged_by: CommitRef | null }) | null;
}

export interface History {
  /** The number of commits read. */
  commits: number;
  /** The number of commits whose version could not be read. */
  skipped: number;
  /** The number of commits whose version is not in the repository (`HistoryInput.missing`). */
  missing: number;
  /** False for a shallow clone, or when versions are missing. */
  complete: boolean;
  /** Newest resolved first. */
  resolved: ResolvedEntry[];
  /** The history of one id. */
  lookup(id: string): IdHistory;
}

const DAY_MS = 86_400_000;

/** Whole days from one calendar date to another. */
export function daysBetween(from: string, to: string): number {
  const time = (date: string) => Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8));
  return Math.round((time(to) - time(from)) / DAY_MS);
}

const commitRef = (c: HistoryCommit): CommitRef => ({
  hash: c.hash,
  short: c.short,
  date: c.date,
  subject: c.subject,
});

interface Removal {
  commit: HistoryCommit;
  /** Position of the commit in the walk; later is newer. */
  order: number;
  /** Position of the entry in the version it was removed from. */
  position: number;
  entry: LenientEntry;
}

export function buildHistory(input: HistoryInput): History {
  const read = (key: string): LenientVersion | null => input.versions.get(key) ?? null;
  /** What an unreadable version stands for: the last readable state before it. */
  const standIn = new Map<string, LenientVersion>();
  const EMPTY: LenientVersion = { entries: new Map() };
  /** The state of a version key; undefined for an unreadable version without a stand-in. */
  const stateOf = (key: string | null): LenientVersion | undefined => {
    if (key === null) return EMPTY;
    return read(key) ?? standIn.get(key);
  };

  const loggedBy = new Map<string, HistoryCommit>();
  const removals = new Map<string, Removal>();
  let skipped = 0;
  let missing = 0;

  input.commits.forEach((commit, order) => {
    // A parent without the file does not count for a merge; for other commits it means "empty".
    const merge = commit.parents.length > 1;
    const parentStates = commit.parents
      .filter((key) => !merge || key !== null)
      .map((key) => stateOf(key) ?? EMPTY);
    const before = parentStates[0] ?? EMPTY;

    const own = commit.version === null ? EMPTY : read(commit.version);
    if (own === null) {
      if (commit.version !== null && input.missing?.has(commit.version)) missing += 1;
      else skipped += 1;
      if (commit.version !== null && !standIn.has(commit.version)) {
        standIn.set(commit.version, before);
      }
      return;
    }

    for (const id of own.entries.keys()) {
      if (parentStates.some((state) => state.entries.has(id))) continue;
      if (!loggedBy.has(id)) loggedBy.set(id, commit);
    }
    // Removed: every parent had it (a root commit has no parent to remove from).
    let position = 0;
    for (const id of before.entries.keys()) {
      position += 1;
      if (own.entries.has(id)) continue;
      if (!parentStates.every((state) => state.entries.has(id))) continue;
      const entry = before.entries.get(id);
      if (entry) removals.set(id, { commit, order, position, entry });
    }
  });

  const head = input.head === null ? EMPTY : (stateOf(input.head) ?? EMPTY);
  const current = input.current?.entries ?? new Map<string, LenientEntry>();

  const resolvedEntry = (id: string, removal: Removal): ResolvedEntry => {
    const logged = loggedBy.get(id);
    const date = removal.commit.date;
    const since =
      removal.entry.logged !== undefined && isCalendarDate(removal.entry.logged)
        ? removal.entry.logged
        : logged?.date;
    return {
      ...removal.entry,
      resolved: date,
      days_open:
        since !== undefined && isCalendarDate(since) && isCalendarDate(date)
          ? Math.max(0, daysBetween(since, date))
          : null,
      resolved_by: commitRef(removal.commit),
      logged_by: logged ? commitRef(logged) : null,
    };
  };

  const resolvedIds = [...removals.entries()].filter(
    ([id]) => !head.entries.has(id) && !current.has(id),
  );
  resolvedIds.sort(
    ([, a], [, b]) =>
      (a.commit.date < b.commit.date ? 1 : a.commit.date > b.commit.date ? -1 : 0) ||
      b.order - a.order ||
      a.position - b.position,
  );
  const resolved = resolvedIds.map(([id, removal]) => resolvedEntry(id, removal));

  return {
    commits: input.commits.length,
    skipped,
    missing,
    complete: input.complete && missing === 0,
    resolved,
    lookup(id) {
      const logged = loggedBy.get(id);
      const withLogged = (entry: LenientEntry) => ({
        ...entry,
        logged_by: logged ? commitRef(logged) : null,
      });
      const inLog = current.get(id);
      if (inLog) return { id, state: 'in-log', entry: withLogged(inLog) };
      const atHead = head.entries.get(id);
      if (atHead) return { id, state: 'uncommitted', entry: withLogged(atHead) };
      const removal = removals.get(id);
      if (removal) return { id, state: 'resolved', entry: resolvedEntry(id, removal) };
      return { id, state: 'unknown', entry: null };
    },
  };
}
