// View-model fixtures for the HTML view's tests.
import type { ViewEntry, ViewModel } from '../../src/render/model';
import { countStatuses } from '../../src/render/text';

/** A view entry with plain defaults; `id` and the overrides decide the rest. */
export function viewEntry(id: string, more: Partial<ViewEntry> = {}): ViewEntry {
  return {
    id,
    title: `Title of ${id}`,
    type: 'bug',
    status: 'open',
    severity: 'low',
    area: 'web',
    files: [],
    finding: 'Something is off.',
    trigger: 'When touched.',
    logged: '2026-12-01',
    blocks: [],
    missing_files: [],
    ...more,
  };
}

/** A view model of the entries; `blocks` is derived from their `blocked_by`. */
export function viewModel(entries: ViewEntry[], file = 'TODO.yaml'): ViewModel {
  const withBlocks = entries.map((e) => ({
    ...e,
    blocks: entries.filter((o) => o.blocked_by?.includes(e.id)).map((o) => o.id),
  }));
  const max = Math.max(0, ...entries.map((e) => Number(e.id.split('-')[1])));
  return {
    file,
    version: 1,
    id_prefix: 'TODO',
    next_id: max + 1,
    counts: countStatuses(entries),
    entries: withBlocks,
  };
}

/** A blocked entry. */
export function blocked(id: string, by: string[], more: Partial<ViewEntry> = {}): ViewEntry {
  return viewEntry(id, {
    status: 'blocked',
    blocked_by: by,
    blocked_reason: 'Waits for the others.',
    ...more,
  });
}

/** A wontfix entry. */
export function wontfix(id: string, more: Partial<ViewEntry> = {}): ViewEntry {
  return viewEntry(id, { status: 'wontfix', resolution: 'Tolerated.', ...more });
}
