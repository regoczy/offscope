/** Text helpers shared by the read commands' outputs. */
import type { EntryCounts } from '../core/validate';

const hex4 = (code: number) => `\\u${code.toString(16).padStart(4, '0')}`;

/**
 * JSON with every character outside printable ASCII written as a `\uXXXX` escape: lossless, and
 * safe in any console encoding. Two-space indentation and a final line break.
 */
export function asciiJson(value: unknown): string {
  return `${JSON.stringify(value, null, 2).replace(/[^\x20-\x7e\n]/g, (c) => hex4(c.charCodeAt(0)))}\n`;
}

/**
 * Characters that must not reach a terminal as they are: C0 and C1 controls, DEL, bidi controls
 * (which can reorder what a reader sees), line and paragraph separators, and lone surrogates.
 */
const UNSAFE =
  // Control characters are exactly what this expression is for.
  // eslint-disable-next-line no-control-regex
  /[\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u2028-\u202e\u2066-\u2069]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g;

/** Untrusted text for a terminal: printable characters as they are, unsafe ones escaped. */
export function terminalText(text: string): string {
  return text.replace(UNSAFE, (c) => hex4(c.charCodeAt(0)));
}

/** `2 open (1 blocked), 1 wontfix` - the open work counts `open` and `blocked` together. */
export function describeCounts(counts: Omit<EntryCounts, 'total'>, decisions = true): string {
  const blocked = counts.blocked > 0 ? ` (${counts.blocked} blocked)` : '';
  const open = `${counts.open + counts.blocked} open${blocked}`;
  return decisions ? `${open}, ${counts.wontfix} wontfix` : open;
}

/** Counts of a list of entries by status. */
export function countStatuses(entries: readonly { status: string }[]): EntryCounts {
  const counts: EntryCounts = { total: entries.length, open: 0, blocked: 0, wontfix: 0 };
  for (const { status } of entries) {
    if (status === 'open' || status === 'blocked' || status === 'wontfix') counts[status] += 1;
  }
  return counts;
}

export function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}
