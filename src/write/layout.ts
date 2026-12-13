/**
 * Where things are in a log file's text: the `next_id` value, the `todos` list and the line regions
 * of its entries and of their fields. Built from the yaml node ranges and, for the `-` of a list
 * item, from the CST tokens. Every edit in src/write starts from here.
 */
import { isMap, isScalar, isSeq, LineCounter, parseDocument } from 'yaml';
import type { Node, Pair, YAMLMap, YAMLSeq } from 'yaml';
import { LayoutError } from './errors';
import { Lines } from './lines';

export { LayoutError };

/** A line range, both ends inclusive (0-based). */
export interface LineRegion {
  first: number;
  last: number;
}

export interface ItemLayout {
  /** The item's node (a mapping for a well-formed entry). */
  node: Node | null;
  /** Offset of the item's `-`. */
  dash: number;
  dashLine: number;
  dashColumn: number;
  /** The lines that belong to the item: its own lines and comments indented right of its `-`. */
  region: LineRegion;
}

export interface LogLayout {
  lines: Lines;
  nextId: { start: number; end: number };
  todosKey: { start: number; end: number; line: number; column: number };
  todosValue: Node | null;
  /** The entries, when `todos` is a block list (empty otherwise). */
  items: ItemLayout[];
  /** The value as plain data. */
  value: Record<string, unknown>;
}

const NUMBER_SOURCE = /^[0-9]+$/;

type Range = [number, number, number];

function rangeOf(node: unknown): Range | null {
  return (node as Node | null | undefined)?.range ?? null;
}

/** The text of a log file that `checkLog` accepted (no errors), laid out for editing. */
export function layoutLog(text: string): LogLayout {
  const doc = parseDocument(text, {
    keepSourceTokens: true,
    lineCounter: new LineCounter(),
    uniqueKeys: true,
    version: '1.2',
    schema: 'core',
    merge: false,
  });
  if (doc.errors.length > 0) throw new LayoutError('the file is not valid YAML');
  const root = doc.contents;
  if (!isMap(root) || root.flow) {
    throw new LayoutError('the top level is written in flow style ({...})');
  }
  const lines = new Lines(text);

  const nextIdPair = findPair(root, 'next_id');
  const nextIdRange = rangeOf(nextIdPair?.value);
  if (!nextIdRange || !NUMBER_SOURCE.test(text.slice(nextIdRange[0], nextIdRange[1]))) {
    throw new LayoutError('next_id is not written as a plain number');
  }

  const todosPair = findPair(root, 'todos');
  const keyRange = rangeOf(todosPair?.key);
  if (!todosPair || !keyRange) throw new LayoutError('the file has no todos key');
  const todosKey = {
    start: keyRange[0],
    end: keyRange[1],
    line: lines.lineOf(keyRange[0]),
    column: lines.column(keyRange[0]),
  };
  if (lines.indent(todosKey.line) !== todosKey.column) {
    throw new LayoutError('the todos key does not start its line');
  }

  const todosValue = (todosPair.value ?? null) as Node | null;
  const items =
    isSeq(todosValue) && !todosValue.flow ? itemLayouts(todosValue, lines, root, todosPair) : [];

  return {
    lines,
    nextId: { start: nextIdRange[0], end: nextIdRange[1] },
    todosKey,
    todosValue,
    items,
    value: doc.toJS({ maxAliasCount: 100 }) as Record<string, unknown>,
  };
}

function findPair(map: YAMLMap, key: string): Pair | undefined {
  return map.items.find((p) => isScalar(p.key) && p.key.value === key);
}

/**
 * Offsets of the `-` of every item of a block sequence, from its CST token. The CST ends a list
 * with an item that holds only comments (and no value) when a comment follows the last item at the
 * column of the `-`; that is no item, and the comment lies after the list's last entry.
 */
function dashOffsets(seq: YAMLSeq): number[] {
  const token = seq.srcToken;
  if (token?.type !== 'block-seq') throw new LayoutError('a list has an unexpected layout');
  return token.items.flatMap((item) => {
    const dash = item.start.find((t) => t.type === 'seq-item-ind');
    if (dash) return [dash.offset];
    if (item.value === undefined) return [];
    throw new LayoutError('a list item has no "-"');
  });
}

/** A line that ends the YAML document: `...` or `---` at column 0. */
const DOCUMENT_MARKER = /^(?:\.\.\.|---)(?:[ \t]|$)/;

function itemLayouts(seq: YAMLSeq, lines: Lines, root: YAMLMap, todos: Pair): ItemLayout[] {
  const dashes = dashOffsets(seq);
  if (dashes.length !== seq.items.length) throw new LayoutError('a list has an unexpected layout');
  // The list ends where the next top-level key starts (or at the end of the file).
  const after = root.items
    .map((p) => rangeOf(p.key)?.[0] ?? -1)
    .filter((offset) => offset > (rangeOf(todos.key)?.[0] ?? 0))
    .sort((a, b) => a - b)[0];
  let listEnd = after === undefined ? lines.count : lines.lineOf(after);
  // A document end marker after the list is not part of its last entry.
  const firstDash = dashes[0];
  for (let i = firstDash === undefined ? listEnd : lines.lineOf(firstDash); i < listEnd; i += 1) {
    if (DOCUMENT_MARKER.test(lines.content(i))) {
      listEnd = i;
      break;
    }
  }

  return dashes.map((dash, i) => {
    const dashLine = lines.lineOf(dash);
    const next = dashes[i + 1];
    const boundary = next === undefined ? listEnd : lines.lineOf(next);
    const dashColumn = lines.column(dash);
    return {
      node: (seq.items[i] ?? null) as Node | null,
      dash,
      dashLine,
      dashColumn,
      region: { first: dashLine, last: lastLine(lines, dashLine, boundary, dashColumn) },
    };
  });
}

/**
 * The last line of a region that starts at `first` and must end before `boundary`: the last line
 * that is neither blank nor a comment at or left of `column` (such a comment belongs to what follows).
 */
export function lastLine(lines: Lines, first: number, boundary: number, column: number): number {
  for (let i = boundary - 1; i > first; i -= 1) {
    if (lines.isBlank(i)) continue;
    if (lines.isComment(i) && lines.indent(i) <= column) continue;
    return i;
  }
  return first;
}

export interface PairLayout {
  key: string;
  pair: Pair;
  keyLine: number;
  keyColumn: number;
  region: LineRegion;
}

/**
 * The fields of a block-mapping entry with their line regions. Throws when the entry is not a
 * block mapping.
 */
export function pairLayouts(item: ItemLayout, lines: Lines, id: string): PairLayout[] {
  const map = item.node;
  if (!isMap(map) || map.flow) {
    throw new LayoutError(`${id} is written in flow style ({...})`);
  }
  const keyed = map.items.map((pair) => {
    const start = rangeOf(pair.key)?.[0];
    if (start === undefined || !isScalar(pair.key)) {
      throw new LayoutError(`${id} has a field offscope cannot locate`);
    }
    return { key: String(pair.key.value), pair, start };
  });
  return keyed.map(({ key, pair, start }, i) => {
    const keyLine = lines.lineOf(start);
    const next = keyed[i + 1];
    const boundary = next === undefined ? item.region.last + 1 : lines.lineOf(next.start);
    const keyColumn = lines.column(start);
    return {
      key,
      pair,
      keyLine,
      keyColumn,
      region: { first: keyLine, last: lastLine(lines, keyLine, boundary, keyColumn) },
    };
  });
}

/** The line region of a block-sequence item inside a field (such as one `blocked_by` id). */
export function nestedItemRegions(seq: YAMLSeq, lines: Lines, boundary: number): LineRegion[] {
  const dashes = dashOffsets(seq);
  return dashes.map((dash, i) => {
    const first = lines.lineOf(dash);
    const next = dashes[i + 1];
    const end = next === undefined ? boundary : lines.lineOf(next);
    return { first, last: lastLine(lines, first, end, lines.column(dash)) };
  });
}
