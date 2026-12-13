/** The filter options of `list` and `render`, turned into an EntryFilter. */
import type { ParseArgsConfig } from 'node:util';
import type { EntryFilter } from '../core/filter';
import { ANY_ID_PATTERN, SEVERITIES, STATUSES, TYPES } from '../core/model';
import { show } from '../core/diagnostics';
import { UsageError } from '../io/errors';

type Options = NonNullable<ParseArgsConfig['options']>;
export type OptionValues = Record<string, string | boolean | string[] | undefined>;

export const FILTER_OPTIONS: Options = {
  id: { type: 'string', multiple: true },
  status: { type: 'string', multiple: true },
  type: { type: 'string', multiple: true },
  severity: { type: 'string', multiple: true },
  area: { type: 'string', multiple: true },
  all: { type: 'boolean' },
};

export const FILTER_HELP = `Filters (repeat an option to allow several values: --status open --status blocked):
  --id <id>           This entry
  --status <status>   open, blocked or wontfix
  --type <type>       bug or improvement
  --severity <level>  low, medium or high
  --area <area>       Entries with exactly this area
  --all               Include the wontfix decisions, which are left out by default`;

function list(values: OptionValues, name: string): string[] | undefined {
  const value = values[name];
  if (value === undefined) return undefined;
  return Array.isArray(value) ? value : [String(value)];
}

function oneOf<T extends string>(
  values: OptionValues,
  name: string,
  allowed: readonly T[],
  hint = '',
): T[] | undefined {
  const given = list(values, name);
  for (const value of given ?? []) {
    if (!(allowed as readonly string[]).includes(value)) {
      throw new UsageError(`--${name} ${show(value)} is not one of ${allowed.join(', ')}.${hint}`);
    }
  }
  return given as T[] | undefined;
}

export function readFilter(values: OptionValues): EntryFilter {
  const ids = list(values, 'id');
  for (const id of ids ?? []) {
    if (!ANY_ID_PATTERN.test(id)) {
      throw new UsageError(`--id ${show(id)} is not an id such as TODO-7.`);
    }
  }
  return {
    ids,
    statuses: oneOf(
      values,
      'status',
      STATUSES,
      ' There is no "done": a fixed entry is deleted with "offscope resolve".',
    ),
    types: oneOf(values, 'type', TYPES),
    severities: oneOf(values, 'severity', SEVERITIES),
    areas: list(values, 'area'),
    all: values.all === true,
  };
}

/** Whether the filter narrows the selection (beyond the open-work default). */
export function narrows(filter: EntryFilter): boolean {
  return [filter.ids, filter.statuses, filter.types, filter.severities, filter.areas].some(
    (values) => values !== undefined && values.length > 0,
  );
}
