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
  // that is now last; take the trailing line breaks away so that the file still ends without one.
  if (!lines.endsWithNewline) result = result.replace(/(?:\r?\n)+$/, '');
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
 * Deletes whole entries and keeps the comments outside them. Blank lines are normalised per gap
 * between the entries that stay (kept comments belong to the gap): blank runs that the deletion
 * brings together become one – the last of them – and a run that touched a deleted entry goes at
 * the start and at the end of the list. Every run that is left is one the file had before, so no
 * gap grows.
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
  const listStart = layout.todosKey.line + 1;
  const listEnd = (items.at(-1)?.region.last ?? listStart) + 1;
  let from = listStart;
  for (const [i, item] of keptItems.entries()) {
    normaliseGap(lines, gone, from, item.region.first, i === 0, false);
    from = item.region.last + 1;
  }
  normaliseGap(lines, gone, from, listEnd, keptItems.length === 0, true);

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

interface BlankRun {
  lines: number[];
  /** Next to a deleted line in the original, or made of runs that the deletion brought together. */
  touched: boolean;
}

/**
 * Normalises the lines `[start, end)` – a gap between kept entries – once the `gone` lines in it are
 * deleted; adds the blank lines to delete to `gone`. `atStart`/`atEnd`: no kept entry above/below.
 */
function normaliseGap(
  lines: Lines,
  gone: Set<number>,
  start: number,
  end: number,
  atStart: boolean,
  atEnd: boolean,
) {
  let deletes = false;
  for (let i = start; i < end; i += 1) if (gone.has(i)) deletes = true;
  if (!deletes) return;

  // What is left of the gap, in order: blank runs and the other lines (comments) between them.
  const left: (BlankRun | number)[] = [];
  let afterDeleted = false;
  for (let i = start; i < end; i += 1) {
    const last = left.at(-1);
    const run = typeof last === 'object' ? last : null;
    if (gone.has(i)) {
      if (run) run.touched = true;
      afterDeleted = true;
      continue;
    }
    if (!lines.isBlank(i)) {
      left.push(i);
      afterDeleted = false;
      continue;
    }
    if (run && afterDeleted) {
      // Two blank runs meet where an entry was: keep the later one.
      for (const line of run.lines) gone.add(line);
      run.lines = [i];
    } else if (run) {
      run.lines.push(i);
    } else {
      left.push({ lines: [i], touched: afterDeleted });
    }
    afterDeleted = false;
  }

  const first = left[0];
  if (atStart && typeof first === 'object' && first.touched)
    for (const l of first.lines) gone.add(l);
  const last = left.at(-1);
  if (atEnd && typeof last === 'object' && last.touched) for (const l of last.lines) gone.add(l);
}
