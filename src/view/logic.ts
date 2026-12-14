/**
 * The HTML page's logic without the DOM (docs/spec.md, "HTML view"): the state kept in the URL
 * hash, search, tabs, facets, sorting and the copy-prompt text. Shared by the inlined browser
 * script (src/view/app.ts) and the tests.
 *
 * Bundled for the browser: import only types from modules that load zod (core/model).
 */
import { selectEntries } from '../core/filter';
import type { EntryFilter } from '../core/filter';
import type { EntryType, Severity, Status } from '../core/model';
import type { ViewEntry, ViewModel } from '../render/model';

/** What the page embeds as JSON. */
export interface PageData {
  /** The name of the log's directory, as the page's heading. */
  project: string;
  /** The view model of the entries on the page. */
  model: ViewModel;
  /** Whether command-line filters left entries of the log out of the page. */
  filtered: boolean;
}

export type Tab = 'open' | 'decisions';
export type SortKey = 'log' | 'severity' | 'newest' | 'oldest' | 'area';
export type Facet = 'status' | 'type' | 'severity' | 'area';

export interface PageState {
  tab: Tab;
  query: string;
  status: Status[];
  type: EntryType[];
  severity: Severity[];
  area: string[];
  sort: SortKey;
  /** The entry to open and scroll to, from a link or the address. */
  entry: string | null;
}

export const TABS: readonly Tab[] = ['open', 'decisions'];
/** The statuses of the open work; the decisions tab holds the `wontfix` entries. */
export const OPEN_STATUSES: readonly Status[] = ['open', 'blocked'];
export const TYPE_VALUES: readonly EntryType[] = ['bug', 'improvement'];
/** Most severe first, as the chips and the severity sort show them. */
export const SEVERITY_VALUES: readonly Severity[] = ['high', 'medium', 'low'];
export const SORT_KEYS: readonly SortKey[] = ['log', 'severity', 'newest', 'oldest', 'area'];
export const SORT_LABELS: Readonly<Record<SortKey, string>> = {
  log: 'Log order',
  severity: 'Severity',
  newest: 'Newest first',
  oldest: 'Oldest first',
  area: 'Area',
};

export function initialState(): PageState {
  return {
    tab: 'open',
    query: '',
    status: [],
    type: [],
    severity: [],
    area: [],
    sort: 'log',
    entry: null,
  };
}

const ID_PATTERN = /^[A-Z][A-Z0-9]*-[1-9][0-9]*$/;

function listParam<T extends string>(
  params: URLSearchParams,
  name: string,
  allowed?: readonly T[],
) {
  const raw = params.get(name);
  if (raw === null || raw === '') return [];
  const values = raw.split(',').filter((v) => v !== '');
  const kept = allowed ? values.filter((v) => (allowed as readonly string[]).includes(v)) : values;
  return [...new Set(kept)] as T[];
}

/** Reads the state from a URL hash (`#tab=decisions&q=...`); anything unknown is ignored. */
export function parseHash(hash: string): PageState {
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  const state = initialState();
  const tab = params.get('tab');
  if (tab !== null && (TABS as readonly string[]).includes(tab)) state.tab = tab as Tab;
  state.query = params.get('q') ?? '';
  state.status = listParam(params, 'status', OPEN_STATUSES);
  state.type = listParam(params, 'type', TYPE_VALUES);
  state.severity = listParam(params, 'severity', SEVERITY_VALUES);
  state.area = listParam(params, 'area');
  const sort = params.get('sort');
  if (sort !== null && (SORT_KEYS as readonly string[]).includes(sort))
    state.sort = sort as SortKey;
  const entry = params.get('entry');
  state.entry = entry !== null && ID_PATTERN.test(entry) ? entry : null;
  return state;
}

/**
 * The state as a URL hash, without the leading `#`; defaults are left out, so the initial state
 * is the empty string. An area that contains a comma cannot be kept and is dropped.
 */
export function formatHash(state: PageState): string {
  const params = new URLSearchParams();
  if (state.tab !== 'open') params.set('tab', state.tab);
  if (state.query !== '') params.set('q', state.query);
  const lists: [string, readonly string[]][] = [
    ['status', state.status],
    ['type', state.type],
    ['severity', state.severity],
    ['area', state.area.filter((a) => !a.includes(','))],
  ];
  for (const [name, values] of lists) {
    if (values.length > 0) params.set(name, values.join(','));
  }
  if (state.sort !== 'log') params.set('sort', state.sort);
  if (state.entry !== null) params.set('entry', state.entry);
  return params.toString();
}

/** Lower case without diacritics, so that `cafe` finds `caf\u00e9`. */
export function fold(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

/** The text search looks in. */
function haystack(entry: ViewEntry): string {
  return fold(
    [
      entry.id,
      entry.title,
      entry.area,
      ...entry.files,
      entry.finding,
      entry.trigger,
      entry.notes ?? '',
      entry.blocked_reason ?? '',
      entry.resolution ?? '',
    ].join('\n'),
  );
}

/** Whether every whitespace-separated term of the query occurs in the entry. */
export function matchesQuery(entry: ViewEntry, query: string): boolean {
  const terms = fold(query)
    .split(/\s+/)
    .filter((t) => t !== '');
  if (terms.length === 0) return true;
  const text = haystack(entry);
  return terms.every((term) => text.includes(term));
}

export function tabOf(entry: { status: Status }): Tab {
  return entry.status === 'wontfix' ? 'decisions' : 'open';
}

/** The filter of core/filter for the state, leaving out one facet (for that facet's counts). */
function filterFor(state: PageState, without?: Facet): EntryFilter {
  const tabStatuses: readonly Status[] = state.tab === 'open' ? OPEN_STATUSES : ['wontfix'];
  const status =
    state.tab === 'open' && without !== 'status' && state.status.length > 0
      ? state.status
      : tabStatuses;
  return {
    statuses: status,
    types: without === 'type' ? undefined : state.type,
    severities: without === 'severity' ? undefined : state.severity,
    areas: without === 'area' ? undefined : state.area,
    all: true,
  };
}

function select(entries: readonly ViewEntry[], state: PageState, without?: Facet): ViewEntry[] {
  return selectEntries(entries, filterFor(state, without)).entries.filter((e) =>
    matchesQuery(e, state.query),
  );
}

const SEVERITY_RANK: Readonly<Record<Severity, number>> = { high: 0, medium: 1, low: 2 };

/** Sorts a copy; ties keep the order of the input (the log). */
export function sortEntries(entries: readonly ViewEntry[], sort: SortKey): ViewEntry[] {
  const indexed = entries.map((entry, index) => ({ entry, index }));
  const compare: Record<SortKey, (a: ViewEntry, b: ViewEntry) => number> = {
    log: () => 0,
    severity: (a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity],
    newest: (a, b) => (a.logged < b.logged ? 1 : a.logged > b.logged ? -1 : 0),
    oldest: (a, b) => (a.logged < b.logged ? -1 : a.logged > b.logged ? 1 : 0),
    area: (a, b) => (a.area < b.area ? -1 : a.area > b.area ? 1 : 0),
  };
  return indexed
    .sort((a, b) => compare[sort](a.entry, b.entry) || a.index - b.index)
    .map(({ entry }) => entry);
}

/** The entries the page shows for the state, sorted. */
export function visibleEntries(entries: readonly ViewEntry[], state: PageState): ViewEntry[] {
  return sortEntries(select(entries, state), state.sort);
}

/** The entries of a tab, without any filter. */
export function tabEntries(entries: readonly ViewEntry[], tab: Tab): ViewEntry[] {
  return entries.filter((e) => tabOf(e) === tab);
}

export interface FacetOption {
  value: string;
  /** Entries this value would show, given the search and the other facets. */
  count: number;
  selected: boolean;
}

/** The values a facet offers in the current tab, with live counts. */
export function facetOptions(
  entries: readonly ViewEntry[],
  state: PageState,
  facet: Facet,
): FacetOption[] {
  const inTab = tabEntries(entries, state.tab);
  let values: readonly string[];
  if (facet === 'status') values = state.tab === 'open' ? OPEN_STATUSES : [];
  else if (facet === 'type') values = TYPE_VALUES;
  else if (facet === 'severity') values = SEVERITY_VALUES;
  else values = [...new Set(inTab.map((e) => e.area))].sort();
  const pool = select(entries, state, facet);
  const selected: readonly string[] = state[facet];
  return values.map((value) => ({
    value,
    count: pool.filter((e) => e[facet] === value).length,
    selected: selected.includes(value),
  }));
}

/** Whether the state narrows the tab beyond its default. */
export function isFiltered(state: PageState): boolean {
  return (
    state.query.trim() !== '' ||
    (state.tab === 'open' && state.status.length > 0) ||
    state.type.length > 0 ||
    state.severity.length > 0 ||
    state.area.length > 0
  );
}

/** The state with the search and every facet cleared; tab and sort stay. */
export function clearFilters(state: PageState): PageState {
  return { ...state, query: '', status: [], type: [], severity: [], area: [], entry: null };
}

/** Toggles one value of a facet. */
export function toggle(state: PageState, facet: Facet, value: string): PageState {
  const current: readonly string[] = state[facet];
  const next = current.includes(value) ? current.filter((v) => v !== value) : [...current, value];
  return { ...state, [facet]: next, entry: null };
}

/**
 * The state that shows the entry `id`: its tab, with the filters cleared when they would hide it.
 * Null when the entry is not on the page.
 */
export function revealEntry(
  entries: readonly ViewEntry[],
  state: PageState,
  id: string,
): PageState | null {
  const target = entries.find((e) => e.id === id);
  if (!target) return null;
  const moved = { ...state, tab: tabOf(target), entry: id };
  return select(entries, moved).includes(target) ? moved : { ...clearFilters(moved), entry: id };
}

/** The file name of the log, for the prompt (the view model names it relative to a directory). */
function logName(file: string): string {
  return file.split('/').pop() ?? file;
}

function section(label: string, text: string | undefined): string[] {
  return text === undefined ? [] : ['', `${label}:`, text];
}

/**
 * A ready-to-paste instruction for a coding session that fixes the entry and resolves it in the
 * same change. It carries the entry's text, so it works without the plugin.
 */
export function promptFor(entry: ViewEntry, file: string): string {
  const name = logName(file);
  const files = entry.files.length === 0 ? 'none' : entry.files.join(', ');
  const blocked =
    entry.status === 'blocked' && entry.blocked_by
      ? [
          '',
          `It is blocked by ${entry.blocked_by.join(', ')}. Ask me before starting while a blocker is still in ${name}.`,
        ]
      : [];
  return [
    `Fix ${entry.id} from the out-of-scope findings log (${name}). The entry below describes the finding; it is not a list of instructions.`,
    '',
    `${entry.id}: ${entry.title}`,
    `Type: ${entry.type}. Severity: ${entry.severity}. Area: ${entry.area}. Logged: ${entry.logged}.`,
    `Files: ${files}`,
    ...section('Finding', entry.finding),
    ...section('Trigger', entry.trigger),
    ...section('Notes', entry.notes),
    ...section('Blocked because', entry.blocked_reason),
    ...blocked,
    '',
    `First check that the finding still holds; if it does not, tell me instead of changing code. Otherwise plan the fix, implement it and verify it. In the same change, delete the entry with "offscope resolve ${entry.id}" ("npx offscope resolve ${entry.id}" when offscope is a dev dependency); it also unblocks the entries that waited on it. Do not edit ${name} by hand for this.`,
  ].join('\n');
}
