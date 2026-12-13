/**
 * `resolve` as a pure text transformation: entries are deleted, their ids leave other entries'
 * `blocked_by`, and an entry left without blockers becomes open (docs/spec.md, "resolve").
 */
import { isScalar, isSeq } from 'yaml';
import type { Node } from 'yaml';
import { LayoutError, layoutLog, nestedItemRegions, pairLayouts } from './layout';
import type { ItemLayout, LineRegion, LogLayout, PairLayout } from './layout';
import { applyEdits } from './lines';
import type { Lines, TextEdit } from './lines';

export type ResolveChange =
  | { kind: 'resolved'; id: string; title: unknown; status: unknown }
  | { kind: 'unblocked'; id: string; removed: string[] }
  | { kind: 'still-blocked'; id: string; removed: string[]; remaining: string[] };

export interface ResolveResult {
  text: string;
  changes: ResolveChange[];
  expected: Record<string, unknown>;
}

type Plain = Record<string, unknown>;

const isPlain = (value: unknown): value is Plain =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * Resolves the entries with the given ids. Every id must be the id of an entry in the log (the
 * caller checks); the result is validated by the caller.
 */
export function resolveEntries(text: string, ids: readonly string[]): ResolveResult {
  const layout = layoutLog(text);
  const { lines, value } = layout;
  const todos = (Array.isArray(value.todos) ? value.todos : []) as unknown[];
  const resolved = new Set(ids);
  const changes: ResolveChange[] = [];
  const edits: TextEdit[] = [];
  const deleted = new Set<number>();

  for (const [index, entry] of todos.entries()) {
    if (!isPlain(entry) || typeof entry.id !== 'string' || !resolved.has(entry.id)) continue;
    deleted.add(index);
    changes.push({ kind: 'resolved', id: entry.id, title: entry.title, status: entry.status });
  }
  if (deleted.size > 0 && layout.items.length !== todos.length) {
    throw new LayoutError('the todos list is written in flow style ([...])');
  }

  const expectedTodos: unknown[] = [];
  for (const [index, entry] of todos.entries()) {
    if (deleted.has(index)) continue;
    const refs = isPlain(entry) && Array.isArray(entry.blocked_by) ? entry.blocked_by : null;
    const removed = refs?.filter((r): r is string => typeof r === 'string' && resolved.has(r));
    if (!isPlain(entry) || !refs || !removed?.length || entry.status !== 'blocked') {
      expectedTodos.push(entry);
      continue;
    }
    const id = String(entry.id);
    const item = layout.items[index];
    if (!item) throw new LayoutError(`${id} cannot be located`);
    const remaining = refs.filter((r) => !removed.includes(r as string));
    if (remaining.length === 0) {
      edits.push(...unblock(layout, item, id));
      const rest: Plain = { ...entry, status: 'open' };
      delete rest.blocked_by;
      delete rest.blocked_reason;
      expectedTodos.push(rest);
      changes.push({ kind: 'unblocked', id, removed });
    } else {
      edits.push(...removeBlockers(layout, item, id, resolved));
      expectedTodos.push({ ...entry, blocked_by: remaining });
      changes.push({ kind: 'still-blocked', id, removed, remaining: remaining.map(String) });
    }
  }

  edits.push(...deleteItems(layout, deleted));
  let result = applyEdits(text, edits);
  // Deleting the last lines of a file without a final newline leaves the line break of the line
  // that is now last; take it away so that the file still ends without one.
  if (!lines.endsWithNewline) result = result.replace(/\r?\n$/, '');
  return {
    text: result,
    changes,
    expected: { ...value, todos: expectedTodos },
  };
}

function lineSpan(lines: Lines, region: LineRegion): TextEdit {
  return { start: lines.start(region.first), end: lines.end(region.last), text: '' };
}

function fieldsOf(layout: LogLayout, item: ItemLayout, id: string): Map<string, PairLayout> {
  return new Map(pairLayouts(item, layout.lines, id).map((p) => [p.key, p]));
}

/** Removes the field's lines; refuses a field on the `-` line, which would take the `-` along. */
function deleteField(
  item: ItemLayout,
  field: PairLayout | undefined,
  layout: LogLayout,
  id: string,
) {
  if (!field) return [];
  if (field.keyLine === item.dashLine) {
    throw new LayoutError(`${id} starts with "${field.key}" on the line of its "-"`);
  }
  return [lineSpan(layout.lines, field.region)];
}

function unblock(layout: LogLayout, item: ItemLayout, id: string): TextEdit[] {
  const fields = fieldsOf(layout, item, id);
  const status = fields.get('status')?.pair.value as Node | undefined;
  const range = status?.range;
  if (!isScalar(status) || !range) throw new LayoutError(`the status of ${id} cannot be located`);
  return [
    { start: range[0], end: range[1], text: 'open' },
    ...deleteField(item, fields.get('blocked_by'), layout, id),
    ...deleteField(item, fields.get('blocked_reason'), layout, id),
  ];
}

function removeBlockers(
  layout: LogLayout,
  item: ItemLayout,
  id: string,
  resolved: Set<string>,
): TextEdit[] {
  const field = fieldsOf(layout, item, id).get('blocked_by');
  const seq = field?.pair.value as Node | undefined;
  if (!field || !isSeq(seq)) throw new LayoutError(`blocked_by of ${id} cannot be located`);
  const gone = (node: unknown) => isScalar(node) && resolved.has(String(node.value));

  if (seq.flow) {
    const range = seq.range;
    const sources = seq.items.map((node) => {
      const r = (node as Node).range;
      if (!r || !isScalar(node)) throw new LayoutError(`blocked_by of ${id} cannot be located`);
      return { node, source: layout.lines.text.slice(r[0], r[1]) };
    });
    if (!range) throw new LayoutError(`blocked_by of ${id} cannot be located`);
    const kept = sources.filter((s) => !gone(s.node)).map((s) => s.source);
    return [{ start: range[0], end: range[1], text: `[${kept.join(', ')}]` }];
  }
  const regions = nestedItemRegions(seq, layout.lines, field.region.last + 1);
  return seq.items.flatMap((node, i) => {
    const region = regions[i];
    if (!gone(node)) return [];
    if (!region || region.first === field.keyLine) {
      throw new LayoutError(`blocked_by of ${id} cannot be located`);
    }
    return [lineSpan(layout.lines, region)];
  });
}

/**
 * Deletes whole entries, keeps comments outside them, and normalises the blank lines where the
 * deleted entries were: one separating run survives; none at the start or end of the list.
 */
function deleteItems(layout: LogLayout, deleted: Set<number>): TextEdit[] {
  if (deleted.size === 0) return [];
  const { lines, items } = layout;
  const gone = new Set<number>();
  for (const index of deleted) {
    const item = items[index];
    if (!item) throw new LayoutError('an entry cannot be located');
    for (let i = item.region.first; i <= item.region.last; i += 1) gone.add(i);
  }

  const keptItems = items.filter((_, i) => !deleted.has(i));
  const firstKept = keptItems[0]?.dashLine ?? Infinity;
  const lastKept = keptItems.at(-1)?.region.last ?? -Infinity;
  const listStart = layout.todosKey.line + 1;
  const listEnd = (items.at(-1)?.region.last ?? listStart) + 1;

  // Each junction: the kept lines around a run of deleted lines.
  for (let line = listStart; line < listEnd; line += 1) {
    if (!gone.has(line) || gone.has(line - 1)) continue;
    let after = line;
    while (gone.has(after)) after += 1;
    const above: number[] = [];
    for (let i = line - 1; i >= listStart && !gone.has(i) && lines.isBlank(i); i -= 1)
      above.push(i);
    const below: number[] = [];
    for (let i = after; i < lines.count && !gone.has(i) && lines.isBlank(i); i += 1) below.push(i);
    let drop: number[];
    if (line < firstKept) drop = below;
    else if (line > lastKept) drop = above;
    else drop = above.length > 0 && below.length > 0 ? above : [];
    for (const i of drop) gone.add(i);
  }

  const edits: TextEdit[] = [];
  const sorted = [...gone].sort((a, b) => a - b);
  for (const line of sorted) {
    const previous = edits.at(-1);
    if (previous?.end === lines.start(line)) previous.end = lines.end(line);
    else edits.push({ start: lines.start(line), end: lines.end(line), text: '' });
  }

  if (keptItems.length === 0) {
    // The list is now empty: write it as `todos: []`, like `init` does.
    const colon = lines.text.indexOf(':', layout.todosKey.end);
    edits.push({ start: colon + 1, end: colon + 1, text: ' []' });
  }
  return edits;
}
