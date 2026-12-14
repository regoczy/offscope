/**
 * The terminal output of `offscope history`: the table of resolved entries, and the history of one
 * id. Entry text and commit subjects are untrusted and go through terminalText.
 */
import type { IdHistory } from '../core/history';
import { describeResolved, historyNotes } from '../core/resolved';
import type { CommitRef, HistoryInfo, LenientEntry, ResolvedEntry } from '../core/resolved';
import { width } from './table';
import { plural, terminalText } from './text';

export interface HistoryTableInput {
  file: string;
  info: HistoryInfo;
  resolved: readonly ResolvedEntry[];
}

const COLUMNS = ['ID', 'LOGGED', 'RESOLVED', 'DAYS', 'COMMIT', 'TITLE'] as const;
/** Columns whose values are aligned to the right. */
const RIGHT = new Set([3]);

const NO_TITLE = '(no title)';

function cells(e: ResolvedEntry): string[] {
  return [
    e.id,
    e.logged ?? '-',
    e.resolved,
    e.days_open === null ? '-' : String(e.days_open),
    e.resolved_by.short,
    e.title ?? NO_TITLE,
  ].map(terminalText);
}

function notes(info: HistoryInfo, file: string): string {
  return historyNotes(info, file)
    .map((note) => `${note}\n`)
    .join('');
}

export function renderHistoryTable(input: HistoryTableInput): string {
  const { file, info, resolved } = input;
  if (resolved.length === 0) {
    const none =
      info.commits === 0
        ? `No resolved entries: ${file} has no git history yet (it was never committed).`
        : `No resolved entries in the git history of ${file}.`;
    return `${none}\n${notes(info, file)}`;
  }
  const rows = resolved.map(cells);
  const widths = COLUMNS.map((title, i) =>
    Math.max(width(title), ...rows.map((r) => width(r[i] ?? ''))),
  );
  const line = (values: readonly string[]) =>
    values
      .map((value, i) => {
        if (i === values.length - 1) return value;
        const pad = ' '.repeat((widths[i] ?? 0) - width(value));
        return RIGHT.has(i) ? pad + value : value + pad;
      })
      .join('  ');
  const table = [line(COLUMNS), ...rows.map(line)].join('\n');
  const summary = `${describeResolved(resolved)}. Read from ${plural(info.commits, 'commit')} that changed ${file}.`;
  return `${table}\n\n${summary}\n${notes(info, file)}`;
}

const commitText = (commit: CommitRef) => `${commit.short} "${terminalText(commit.subject)}"`;

/** The fields of an entry as label/value lines and indented text sections. */
function entryLines(entry: LenientEntry, facts: [string, string][]): string[] {
  const status =
    entry.status === 'blocked' && entry.blocked_by && entry.blocked_by.length > 0
      ? `blocked by ${entry.blocked_by.join(', ')}`
      : entry.status;
  const all: [string, string | undefined][] = [
    ...facts,
    ['Status', status],
    ['Type', entry.type],
    ['Severity', entry.severity],
    ['Area', entry.area],
    [
      'Files',
      entry.files === undefined
        ? undefined
        : entry.files.length === 0
          ? 'none'
          : entry.files.join(', '),
    ],
  ];
  const present = all.filter((pair): pair is [string, string] => pair[1] !== undefined);
  const labelWidth = Math.max(...present.map(([label]) => label.length)) + 1;
  const lines = present.map(
    ([label, value]) => `${`${label}:`.padEnd(labelWidth)} ${terminalText(value)}`,
  );
  const texts: [string, string | undefined][] = [
    ['Blocked because', entry.blocked_reason],
    ['Resolution', entry.resolution],
    ['Finding', entry.finding],
    ['Trigger', entry.trigger],
    ['Notes', entry.notes],
  ];
  for (const [label, text] of texts) {
    if (text === undefined) continue;
    lines.push('', `${label}:`, ...text.split('\n').map((l) => `  ${terminalText(l)}`.trimEnd()));
  }
  return lines;
}

export interface IdHistoryInput {
  file: string;
  info: HistoryInfo;
  found: IdHistory;
}

export function renderIdHistory(input: IdHistoryInput): string {
  const { file, info, found } = input;
  const { entry } = found;
  if (entry === null) {
    return `${found.id} is not in ${file} and not in its git history.\n${notes(info, file)}`;
  }
  const title = `${entry.id}: ${terminalText(entry.title ?? NO_TITLE)}`;
  const logged = (by: CommitRef | null, uncommitted: string) =>
    [
      entry.logged ?? (by ? `${by.date} (the commit date)` : '-'),
      by ? `by ${commitText(by)}` : uncommitted,
    ]
      .filter((part) => part !== '')
      .join(', ');

  let lines: string[];
  if ('resolved_by' in entry) {
    const days = entry.days_open === null ? '' : `, after ${plural(entry.days_open, 'day')}`;
    lines = [
      title,
      '',
      ...entryLines(entry, [
        ['Resolved', `${entry.resolved}${days}, by ${commitText(entry.resolved_by)}`],
        ['Logged', logged(entry.logged_by, '')],
      ]),
    ];
  } else if (found.state === 'in-log') {
    lines = [
      title,
      `It is in ${file}: not resolved.`,
      '',
      ...entryLines(entry, [['Logged', logged(entry.logged_by, 'not committed yet')]]),
    ];
  } else {
    lines = [
      title,
      `It is no longer in ${file}, but its removal is not committed yet. As HEAD has it:`,
      '',
      ...entryLines(entry, [['Logged', logged(entry.logged_by, '')]]),
    ];
  }
  return `${lines.join('\n')}\n${notes(info, file)}`;
}
