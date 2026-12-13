/** `offscope resolve <id>...`: delete entries and unblock what waited on them (docs/spec.md). */
import { show } from '../core/diagnostics';
import { parseLog } from '../core/document';
import { DEFAULT_ID_PREFIX } from '../core/model';
import { parseId } from '../core/validate';
import { RefusedError, UsageError } from '../io/errors';
import { resolveEntries } from '../write/resolve';
import type { ResolveChange } from '../write/resolve';
import { formatDiagnostic, plural } from './check';
import type { CommandContext, CommandOptions } from './context';
import { editLog } from './write';

export interface ResolveOptions extends CommandOptions {
  ids: string[];
}

/** Every requested id must be an entry of the log; otherwise the whole call is refused. */
function checkIds(text: string, ids: readonly string[], shown: string) {
  const parsed = parseLog(text);
  const root = (parsed.ok ? parsed.value : {}) as Record<string, unknown>;
  const todos = Array.isArray(root.todos) ? (root.todos as unknown[]) : [];
  const present = new Set(
    todos
      .map((e) => (e as Record<string, unknown> | null)?.id)
      .filter((id) => typeof id === 'string'),
  );
  const nextId = typeof root.next_id === 'number' ? root.next_id : null;
  const prefix = typeof root.id_prefix === 'string' ? root.id_prefix : DEFAULT_ID_PREFIX;
  for (const id of ids) {
    if (present.has(id)) continue;
    const number = parseId(id)?.number ?? 0;
    const why = !id.startsWith(`${prefix}-`)
      ? `this log's ids start with ${prefix}`
      : nextId !== null && number >= nextId
        ? `that id was never issued (next_id is ${nextId})`
        : 'it was resolved already, or the id is mistyped';
    throw new RefusedError(`${id} is not in ${shown}: ${why}. Nothing was resolved.`);
  }
}

function describe(change: ResolveChange): string {
  switch (change.kind) {
    case 'resolved': {
      const decision = change.status === 'wontfix' ? ' (a wontfix decision)' : '';
      return `Resolved ${change.id}${decision}: ${show(change.title, 100)}`;
    }
    case 'unblocked':
      return change.removed.length === 1
        ? `${change.id} is open now: ${change.removed.join('')} was its last blocker.`
        : `${change.id} is open now: ${change.removed.join(', ')} were its last blockers.`;
    case 'still-blocked':
      return `${change.id} no longer waits for ${change.removed.join(', ')}; still blocked by ${change.remaining.join(', ')}.`;
  }
}

export async function resolve(ctx: CommandContext, options: ResolveOptions): Promise<number> {
  if (options.ids.length === 0) {
    throw new UsageError('resolve needs the ids of the entries to resolve, such as TODO-7.');
  }
  for (const id of options.ids) {
    if (!parseId(id)) {
      throw new UsageError(`${show(id)} is not an id; write it as in the log, such as TODO-7.`);
    }
  }
  const ids = [...new Set(options.ids)];

  const done = await editLog(
    ctx,
    options.file,
    'resolved',
    ({ text, shown }) => {
      checkIds(text, ids, shown);
      return resolveEntries(text, ids);
    },
    (_planned, result, { shown }) => {
      if (result.errors === 0) return;
      for (const d of result.diagnostics) {
        if (d.severity === 'error') ctx.err(formatDiagnostic(shown, d));
      }
      throw new RefusedError(
        `resolving would leave ${shown} with ${plural(result.errors, 'error')}. Nothing was resolved.`,
      );
    },
  );

  const order = { resolved: 0, unblocked: 1, 'still-blocked': 2 };
  const changes = [...done.changes].sort((a, b) => order[a.kind] - order[b.kind]);
  for (const change of changes) ctx.out(`${describe(change)}\n`);
  return 0;
}
