/**
 * Selecting entries for `list` and `render` (docs/spec.md, "Filters"): the filters, and the
 * open-work default that keeps `wontfix` decisions apart from the work.
 */
import type { EntryType, Severity, Status } from './model';

export interface EntryFilter {
  ids?: readonly string[] | undefined;
  statuses?: readonly Status[] | undefined;
  types?: readonly EntryType[] | undefined;
  severities?: readonly Severity[] | undefined;
  areas?: readonly string[] | undefined;
  /** Include the `wontfix` decisions, which the open-work default leaves out. */
  all?: boolean | undefined;
}

/** What a filter looks at. */
export interface FilterableEntry {
  id: string;
  status: Status;
  type: EntryType;
  severity: Severity;
  area: string;
}

export interface Selection<E> {
  /** The entries that pass, in their original order. */
  entries: E[];
  /** Decisions that pass every filter but were left out by the open-work default. */
  hiddenDecisions: number;
}

const passes = <T>(allowed: readonly T[] | undefined, value: T) =>
  allowed === undefined || allowed.length === 0 || allowed.includes(value);

/** What a filter looks at in a resolved entry, whose fields may be absent (an old version). */
export interface FilterableResolved {
  id: string;
  type?: string;
  severity?: string;
  area?: string;
}

const passesOptional = (allowed: readonly string[] | undefined, value: string | undefined) =>
  allowed === undefined || allowed.length === 0 || (value !== undefined && allowed.includes(value));

/**
 * The resolved entries that pass the filter: `ids`, `types`, `severities` and `areas` look at the
 * entry's last content; `statuses` and `all` do not apply (a resolved entry has no status now).
 */
export function selectResolved<E extends FilterableResolved>(
  entries: readonly E[],
  filter: EntryFilter,
): E[] {
  return entries.filter(
    (e) =>
      passesOptional(filter.ids, e.id) &&
      passesOptional(filter.types, e.type) &&
      passesOptional(filter.severities, e.severity) &&
      passesOptional(filter.areas, e.area),
  );
}

/**
 * The entries that pass every given filter (values of one filter are alternatives). Without
 * `all`, a `wontfix` entry is left out unless the filter asks for it by status or by id.
 */
export function selectEntries<E extends FilterableEntry>(
  entries: readonly E[],
  filter: EntryFilter,
): Selection<E> {
  const selected: E[] = [];
  let hiddenDecisions = 0;
  for (const entry of entries) {
    const matches =
      passes(filter.ids, entry.id) &&
      passes(filter.statuses, entry.status) &&
      passes(filter.types, entry.type) &&
      passes(filter.severities, entry.severity) &&
      passes(filter.areas, entry.area);
    if (!matches) continue;
    const askedFor =
      filter.all === true ||
      (filter.statuses?.includes('wontfix') ?? false) ||
      (filter.ids?.includes(entry.id) ?? false);
    if (entry.status === 'wontfix' && !askedFor) {
      hiddenDecisions += 1;
      continue;
    }
    selected.push(entry);
  }
  return { entries: selected, hiddenDecisions };
}
