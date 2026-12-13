/** `offscope list`: the entries of the log (docs/spec.md, "list"). */
import { selectEntries } from '../core/filter';
import type { EntryFilter } from '../core/filter';
import { renderTable } from '../render/table';
import { asciiJson } from '../render/text';
import type { CommandContext, CommandOptions } from './context';
import { narrows } from './filters';
import { loadLog } from './read';

export interface ListOptions extends CommandOptions {
  filter: EntryFilter;
  json?: boolean | undefined;
}

export function list(ctx: CommandContext, options: ListOptions): number {
  const { model } = loadLog(ctx, options.file);
  if (options.json) {
    // The JSON form always includes the decisions; the filters still apply.
    const { entries } = selectEntries(model.entries, { ...options.filter, all: true });
    ctx.out(asciiJson({ ...model, entries }));
    return 0;
  }
  const selection = selectEntries(model.entries, options.filter);
  ctx.out(
    renderTable({
      ...selection,
      showAllHint: 'offscope list --all',
      empty: narrows(options.filter) ? 'No entries match.' : 'No open entries.',
    }),
  );
  return 0;
}
