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

/** Renders a value for a message: short, single line, ASCII. */
export function show(value: unknown, maxLength = 60): string {
  let text: string;
  if (value === null || value === undefined) text = 'empty';
  else if (typeof value === 'string') text = `"${value}"`;
  else if (typeof value === 'number' || typeof value === 'boolean') text = String(value);
  else if (Array.isArray(value)) text = 'a list';
  else if (typeof value === 'object') text = 'a mapping';
  else text = typeof value;
  // Escape control characters and non-ASCII so that the message stays on one line and legacy
  // consoles do not garble it; keep it short.
  text = text.replace(/[^\x20-\x7e]/g, (c) => {
    const named: Record<string, string> = { '\n': '\\n', '\r': '\\r', '\t': '\\t' };
    return named[c] ?? `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`;
  });
  return text.length > maxLength ? `${text.slice(0, maxLength - 3)}...` : text;
}
