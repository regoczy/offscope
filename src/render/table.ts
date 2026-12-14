/**
 * The terminal output of `list` and `related`: a compact table of entries, the open work first and
 * the `wontfix` decisions as their own group, then a summary line. Entry text is untrusted and goes
 * through terminalText.
 */
import type { ViewEntry } from './model';
import { countStatuses, describeCounts, plural, terminalText } from './text';

export interface TableInput {
  entries: readonly ViewEntry[];
  /** Decisions left out by the open-work default; the summary says so. */
  hiddenDecisions: number;
  /** The command that shows them, for the summary: `offscope list --all`. */
  showAllHint: string;
  /** The line printed when there are no entries, such as `No open entries.` */
  empty: string;
}

const COLUMNS = ['ID', 'TYPE', 'SEVERITY', 'STATUS', 'AREA', 'TITLE'] as const;

function cells(entry: ViewEntry): string[] {
  return [entry.id, entry.type, entry.severity, entry.status, entry.area, entry.title].map(
    terminalText,
  );
}

/** Width in user-perceived characters, so that an accent or an emoji sequence counts once. */
const segmenter = new Intl.Segmenter();
export const width = (text: string) => [...segmenter.segment(text)].length;

export function renderTable(input: TableInput): string {
  const hidden =
    input.hiddenDecisions > 0
      ? ` ${plural(input.hiddenDecisions, 'wontfix decision')} not shown; "${input.showAllHint}" includes ${input.hiddenDecisions === 1 ? 'it' : 'them'}.`
      : '';
  if (input.entries.length === 0) return `${input.empty}${hidden}\n`;

  const work = input.entries.filter((e) => e.status !== 'wontfix');
  const decisions = input.entries.filter((e) => e.status === 'wontfix');
  const rows = input.entries.map(cells);
  const widths = COLUMNS.map((title, i) =>
    Math.max(width(title), ...rows.map((r) => width(r[i] ?? ''))),
  );
  const line = (values: readonly string[]) =>
    values
      .map((value, i) =>
        i === values.length - 1 ? value : value + ' '.repeat((widths[i] ?? 0) - width(value)),
      )
      .join('  ');
  const group = (entries: readonly ViewEntry[]) =>
    [line(COLUMNS), ...entries.map((e) => line(cells(e)))].join('\n');

  const groups: string[] = [];
  if (decisions.length === 0) {
    groups.push(group(work));
  } else {
    if (work.length > 0) groups.push(`Open work:\n${group(work)}`);
    groups.push(`Decisions (wontfix):\n${group(decisions)}`);
  }
  const counts = countStatuses(input.entries);
  const summary = `${describeCounts(counts, counts.wontfix > 0)}.${hidden}`;
  return `${groups.join('\n\n')}\n\n${summary}\n`;
}
