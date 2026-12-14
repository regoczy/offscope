/**
 * The shapes of resolved entries (docs/spec.md, "history"), shared by the history reader, the
 * renderers and the browser script. No runtime dependency: the browser bundle imports it.
 */

/** A commit as the history output names it. */
export interface CommitRef {
  hash: string;
  /** The abbreviation git chose for the hash. */
  short: string;
  /** The author date, as a calendar date in the commit's own time zone. */
  date: string;
  /** The first line of the message. Untrusted text, like entry text. */
  subject: string;
}

/**
 * An entry as an old version of the log has it: the known fields that have the right type. Old
 * versions are read leniently, so any field but the id may be absent.
 */
export interface LenientEntry {
  id: string;
  title?: string;
  type?: string;
  status?: string;
  blocked_by?: string[];
  blocked_reason?: string;
  resolution?: string;
  severity?: string;
  area?: string;
  files?: string[];
  finding?: string;
  trigger?: string;
  notes?: string;
  logged?: string;
}

/** A resolved entry: its last content before removal, and when and by which commit. */
export type ResolvedEntry = LenientEntry & {
  /** The date of the resolving commit. */
  resolved: string;
  /** Days from `logged` (or the logging commit's date) to `resolved`, at least 0; null when unknown. */
  days_open: number | null;
  resolved_by: CommitRef;
  /** The commit that introduced the id; null when it is not in the history read. */
  logged_by: CommitRef | null;
};

/** What the history read found, as the view model carries it. */
export interface HistoryInfo {
  /** False when git could not be asked; `reason` says why and the lists are empty. */
  available: boolean;
  reason: string | null;
  /** The number of commits read that changed the log file. */
  commits: number;
  /** The number of those commits whose version of the log could not be read. */
  skipped: number;
  /**
   * The number of those commits whose version of the log is not in the repository: a partial
   * clone without the file's old contents (git is not allowed to fetch them).
   */
  missing: number;
  /** True in a shallow clone: older commits are missing. */
  shallow: boolean;
  /** False when commits or versions are missing (`shallow`, `missing`). */
  complete: boolean;
}

/** The median of the days open of the entries that have one; null when none has. */
export function medianDaysOpen(entries: readonly { days_open: number | null }[]): number | null {
  const days = entries
    .map((e) => e.days_open)
    .filter((d): d is number => d !== null)
    .sort((a, b) => a - b);
  if (days.length === 0) return null;
  const middle = Math.floor(days.length / 2);
  const upper = days[middle] ?? 0;
  return days.length % 2 === 1 ? upper : ((days[middle - 1] ?? 0) + upper) / 2;
}

const plural = (n: number, word: string) => `${String(n)} ${word}${n === 1 ? '' : 's'}`;

/** `3 resolved, median 9 days open` - the summary of a list of resolved entries. */
export function describeResolved(entries: readonly { days_open: number | null }[]): string {
  const median = medianDaysOpen(entries);
  const days = median === null ? '' : `, median ${plural(median, 'day')} open`;
  return `${String(entries.length)} resolved${days}`;
}

/**
 * Notes on how complete the history is, as sentences: a shallow clone, versions missing from a
 * partial clone, unreadable versions. Empty
 * when there is nothing to say.
 */
export function historyNotes(info: HistoryInfo, file: string): string[] {
  const notes: string[] = [];
  if (info.shallow) {
    notes.push(
      'This is a shallow clone: entries resolved before its oldest commit are missing, and entries of that commit count as logged there.',
    );
  }
  if (info.missing > 0) {
    notes.push(
      `${plural(info.missing, 'version')} of ${file} ${info.missing === 1 ? 'is' : 'are'} not in this partial clone and ${info.missing === 1 ? 'was' : 'were'} not read (offscope does not fetch): entries resolved there are missing.`,
    );
  }
  if (info.skipped > 0) {
    notes.push(
      `${plural(info.skipped, 'version')} of ${file} could not be read as a log and ${info.skipped === 1 ? 'was' : 'were'} skipped.`,
    );
  }
  return notes;
}
