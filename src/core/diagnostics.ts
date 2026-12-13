/**
 * Diagnostics: every problem `check` reports has a stable code from this catalogue. The table in
 * docs/spec.md ("Diagnostics") mirrors it; a test keeps the two in sync.
 */

export type Severity = 'error' | 'warning';

interface CodeInfo {
  severity: Severity;
  /** The rule of the spec's validation section the code implements ("W1" for the warning). */
  rule: string;
}

export const CODES = {
  'encoding-invalid': { severity: 'error', rule: '1' },
  'yaml-invalid': { severity: 'error', rule: '1' },
  'root-not-mapping': { severity: 'error', rule: '1' },
  'root-unknown-key': { severity: 'error', rule: '1' },
  'root-missing-key': { severity: 'error', rule: '1' },
  'id-prefix-invalid': { severity: 'error', rule: '1' },
  'next-id-invalid': { severity: 'error', rule: '1' },
  'todos-invalid': { severity: 'error', rule: '1' },
  'version-missing': { severity: 'error', rule: '2' },
  'version-invalid': { severity: 'error', rule: '2' },
  'version-newer': { severity: 'error', rule: '2' },
  'entry-not-mapping': { severity: 'error', rule: '3' },
  'entry-unknown-field': { severity: 'error', rule: '3' },
  'entry-missing-field': { severity: 'error', rule: '3' },
  'entry-misplaced-field': { severity: 'error', rule: '3' },
  'entry-invalid-field': { severity: 'error', rule: '3' },
  'id-invalid': { severity: 'error', rule: '4' },
  'id-prefix-mismatch': { severity: 'error', rule: '4' },
  'id-duplicate': { severity: 'error', rule: '4' },
  'next-id-too-low': { severity: 'error', rule: '5' },
  'blocked-by-invalid': { severity: 'error', rule: '6' },
  'blocked-by-self': { severity: 'error', rule: '6' },
  'blocked-by-duplicate': { severity: 'error', rule: '6' },
  'blocked-by-unissued': { severity: 'error', rule: '6' },
  'blocked-by-resolved': { severity: 'error', rule: '6' },
  'blocked-by-wontfix': { severity: 'error', rule: '6' },
  'blocked-by-cycle': { severity: 'error', rule: '6' },
  'logged-invalid': { severity: 'error', rule: '7' },
  'logged-future': { severity: 'error', rule: '7' },
  'path-invalid': { severity: 'error', rule: '8' },
  'baseline-next-id-lowered': { severity: 'error', rule: '9' },
  'baseline-id-reused': { severity: 'error', rule: '9' },
  'path-missing': { severity: 'warning', rule: 'W1' },
} as const satisfies Record<string, CodeInfo>;

export type Code = keyof typeof CODES;

export interface Diagnostic {
  code: Code;
  severity: Severity;
  /** The id of the entry concerned, when it has a usable one. */
  entry: string | null;
  /** The 0-based position of the entry in `todos`, when the diagnostic concerns an entry. */
  index: number | null;
  /** 1-based line in the log file, when the problem can be located. */
  line: number | null;
  /** What is wrong. One sentence or two, ASCII only. */
  message: string;
  /** What to do about it. */
  remedy: string;
}

export interface DiagnosticTarget {
  entry?: string | null;
  index?: number | null;
  line?: number | null;
}

export function diagnostic(
  code: Code,
  target: DiagnosticTarget,
  message: string,
  remedy: string,
): Diagnostic {
  return {
    code,
    severity: CODES[code].severity,
    entry: target.entry ?? null,
    index: target.index ?? null,
    line: target.line ?? null,
    message,
    remedy,
  };
}

/** How a diagnostic names what it concerns: the entry id, else `todos[i]`, else nothing. */
export function subjectOf(d: Pick<Diagnostic, 'entry' | 'index'>): string | null {
  if (d.entry !== null) return d.entry;
  if (d.index !== null) return `todos[${d.index}]`;
  return null;
}

/** File-level diagnostics first, then by line; the original order breaks ties. */
export function sortDiagnostics(list: readonly Diagnostic[]): Diagnostic[] {
  return list
    .map((d, i) => ({ d, i }))
    .sort((a, b) => (a.d.line ?? 0) - (b.d.line ?? 0) || a.i - b.i)
    .map(({ d }) => d);
}

const NAMED_ESCAPES: Record<string, string> = {
  '\n': '\\n',
  '\r': '\\r',
  '\t': '\\t',
  '\\': '\\\\',
  '"': '\\"',
};

/**
 * The text as escaped pieces, one per character (a surrogate pair is one character): backslashes,
 * control and non-ASCII characters are escaped (`\\`, `\n`, `\u00e9`), and `"` too when `quotes`.
 */
function escapedPieces(text: string, quotes: boolean): string[] {
  const pieces: string[] = [];
  for (const char of text) {
    const plain = char >= ' ' && char <= '~' && char !== '\\' && (char !== '"' || !quotes);
    if (plain) {
      pieces.push(char);
      continue;
    }
    const units = Array.from({ length: char.length }, (_, i) => char.charCodeAt(i));
    pieces.push(
      NAMED_ESCAPES[char] ?? units.map((u) => `\\u${u.toString(16).padStart(4, '0')}`).join(''),
    );
  }
  return pieces;
}

/** Joins escaped pieces, cut after a whole piece so that the result and `suffix` fit in `max`. */
function fit(pieces: readonly string[], max: number, suffix: string): string {
  const all = pieces.join('');
  if (all.length <= max) return all;
  let result = '';
  for (const piece of pieces) {
    if (result.length + piece.length + suffix.length > max) break;
    result += piece;
  }
  return result + suffix;
}

/**
 * Makes text from outside offscope – a library's message, which may quote the file – safe for a
 * message: one ASCII line without control characters, at most `maxLength` characters.
 */
export function sanitize(text: string, maxLength = 200): string {
  return fit(escapedPieces(text, false), maxLength, '...');
}

/**
 * Renders a value for a message: short, single line, ASCII. Strings are quoted, and a quote or a
 * backslash inside them is escaped, so the end of the value is never ambiguous.
 */
export function show(value: unknown, maxLength = 60): string {
  if (typeof value === 'string')
    return `"${fit(escapedPieces(value, true), maxLength - 2, '...')}"`;
  if (value === null || value === undefined) return 'empty';
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (Array.isArray(value)) return 'a list';
  if (typeof value === 'object') return 'a mapping';
  return typeof value;
}
