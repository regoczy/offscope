/**
 * `add` as a pure text transformation: the entry is appended to the `todos` list and `next_id` is
 * increased. Everything else in the file keeps its bytes (docs/spec.md, "Writing the log").
 */
import { isMap, isScalar, isSeq } from 'yaml';
import { DEFAULT_ID_PREFIX } from '../core/model';
import { LayoutError, layoutLog, nestedItemRegions } from './layout';
import type { LogLayout } from './layout';
import { applyEdits, withEol } from './lines';
import type { TextEdit } from './lines';
import { serializeEntry } from './serialize';
import type { EntryStyle } from './serialize';

export interface AddResult {
  text: string;
  id: string;
  /** The new entry's position in `todos`. */
  index: number;
  /** The entry as written (plain data). */
  entry: Record<string, unknown>;
  /** The value the new text must parse to. */
  expected: Record<string, unknown>;
}

/**
 * Adds an entry. `fields` must not contain `id` or `logged`; they are assigned here. The caller
 * validates the result (see commands/write.ts).
 */
export function addEntry(text: string, fields: Record<string, unknown>, today: string): AddResult {
  const layout = layoutLog(text);
  const { lines, value } = layout;
  const nextId = value.next_id as number;
  const prefix = typeof value.id_prefix === 'string' ? value.id_prefix : DEFAULT_ID_PREFIX;
  const id = `${prefix}-${nextId}`;
  const entry: Record<string, unknown> = { id, ...fields, logged: today };
  const todos = Array.isArray(value.todos) ? (value.todos as unknown[]) : [];

  const edits: TextEdit[] = [
    { start: layout.nextId.start, end: layout.nextId.end, text: String(nextId + 1) },
  ];
  const style = entryStyle(layout);
  const block = withEol(serializeEntry(entry, style), lines.eol);
  const eol = lines.eol;

  if (layout.items.length > 0) {
    const last = layout.items.at(-1);
    const previous = layout.items.at(-2);
    if (!last) throw new LayoutError('the todos list has no last entry');
    let blank = 0;
    if (previous) {
      for (let i = previous.region.last + 1; i < lines.count && lines.isBlank(i); i += 1)
        blank += 1;
    }
    edits.push(insertAfterLine(layout, last.region.last, eol.repeat(blank) + block));
  } else {
    const valueNode = layout.todosValue;
    if (isSeq(valueNode) && valueNode.items.length > 0) {
      throw new LayoutError('the todos list is written in flow style ([...])');
    }
    if (isSeq(valueNode) || (isScalar(valueNode) && valueNode.value === null)) {
      // `todos: []`, `todos: null`, `todos: ~` or a bare `todos:` – remove the value, keep any
      // comment on the line, and start a block list below it.
      const range = valueNode.range;
      if (range && range[1] > range[0]) {
        let start = range[0];
        while (start > layout.todosKey.end && /[ \t]/.test(text[start - 1] ?? '')) start -= 1;
        edits.push({ start, end: range[1], text: '' });
      }
    } else {
      throw new LayoutError('the todos value is not a list');
    }
    edits.push(insertAfterLine(layout, layout.todosKey.line, block));
  }

  return {
    text: applyEdits(text, edits),
    id,
    index: todos.length,
    entry,
    expected: { ...value, next_id: nextId + 1, todos: [...todos, entry] },
  };
}

/** Inserts `block` (ending with a line break) after line `line`, minding a missing final newline. */
function insertAfterLine(layout: LogLayout, line: number, block: string): TextEdit {
  const { lines } = layout;
  const offset = lines.end(line);
  if (offset === lines.text.length && !lines.endsWithNewline) {
    // The file ends on this line without a line break: keep it that way.
    return { start: offset, end: offset, text: lines.eol + block.slice(0, -lines.eol.length) };
  }
  return { start: offset, end: offset, text: block };
}

/** The indentation of the existing entries, or the default for an empty list. */
function entryStyle(layout: LogLayout): EntryStyle {
  const last = layout.items.at(-1);
  const dashColumn = last ? last.dashColumn : layout.todosKey.column + 2;
  let indentSeq = true;
  outer: for (const item of layout.items) {
    if (!isMap(item.node)) continue;
    for (const pair of item.node.items) {
      if (!isSeq(pair.value) || pair.value.flow || pair.value.items.length === 0) continue;
      const keyStart = (pair.key as { range?: [number, number, number] } | null)?.range?.[0];
      const first = nestedItemRegions(pair.value, layout.lines, layout.lines.count)[0];
      if (keyStart === undefined || !first) continue;
      const dashColumn = layout.lines.indent(first.first);
      indentSeq = dashColumn > layout.lines.column(keyStart);
      break outer;
    }
  }
  return { dashColumn, indentSeq };
}
