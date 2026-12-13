/**
 * A new entry in the fixed style of `offscope add` (docs/spec.md, "add"): the field order of the
 * format, free-text fields as `>-` folded at 80 columns (`|-` when the text has line breaks),
 * lists as block lists or `[]`. Scalars are written by the yaml library, which quotes whatever
 * would not read back as the same string.
 */
import { Document, isMap, isScalar } from 'yaml';
import { FIELD_ORDER } from '../core/model';
import type { FieldName } from '../core/model';

export const LINE_WIDTH = 80;

/** The fields written as block scalars. */
export const TEXT_FIELDS: readonly FieldName[] = [
  'finding',
  'trigger',
  'notes',
  'blocked_reason',
  'resolution',
];

export interface EntryStyle {
  /** Column of the entry's `-`. */
  dashColumn: number;
  /** Whether a list inside the entry is indented under its key (`files:\n  - a`). */
  indentSeq: boolean;
}

/** Field names in the order `add` writes them: the format's order, then anything else. */
export function orderedKeys(entry: Record<string, unknown>): string[] {
  const keys = Object.keys(entry);
  const known = FIELD_ORDER.filter((f) => keys.includes(f));
  return [...known, ...keys.filter((k) => !(FIELD_ORDER as readonly string[]).includes(k))];
}

/** One field as YAML lines (LF), at column 0. */
function fieldLines(key: string, value: unknown, style: EntryStyle, column: number): string[] {
  const doc = new Document({ [key]: value }, { version: '1.2' });
  const block = TEXT_FIELDS.includes(key as FieldName) && typeof value === 'string';
  if (block && isMap(doc.contents)) {
    const scalar = doc.contents.items[0]?.value;
    if (isScalar(scalar)) scalar.type = value.includes('\n') ? 'BLOCK_LITERAL' : 'BLOCK_FOLDED';
  }
  const text = doc.toString({
    // Only block scalars are folded; a title stays on one line however long it is.
    lineWidth: block ? Math.max(LINE_WIDTH - column, 20) : 0,
    indentSeq: style.indentSeq,
    directives: false,
  });
  return text.replace(/\n$/, '').split('\n');
}

/** The entry as lines of text (LF, with a final newline), indented for the target list. */
export function serializeEntry(entry: Record<string, unknown>, style: EntryStyle): string {
  const column = style.dashColumn + 2;
  const pad = ' '.repeat(column);
  const out: string[] = [];
  for (const key of orderedKeys(entry)) {
    for (const line of fieldLines(key, entry[key], style, column)) {
      out.push(
        line === ''
          ? ''
          : out.length === 0
            ? `${' '.repeat(style.dashColumn)}- ${line}`
            : pad + line,
      );
    }
  }
  return `${out.join('\n')}\n`;
}
