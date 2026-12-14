/**
 * The view model (docs/spec.md, "View model"): the log as the read commands and both renderers see
 * it. It is the JSON contract of `list --json`. Pure: path existence is passed in.
 */
import { FIELD_ORDER } from '../core/model';
import type { Entry, EntryType, LogFile, Severity, Status } from '../core/model';
import type { HistoryInfo, ResolvedEntry } from '../core/resolved';
import type { EntryCounts } from '../core/validate';

/** An entry with its fields as in the file plus two computed fields. */
export interface ViewEntry {
  id: string;
  title: string;
  type: EntryType;
  status: Status;
  blocked_by?: string[];
  blocked_reason?: string;
  resolution?: string;
  severity: Severity;
  area: string;
  files: string[];
  finding: string;
  trigger: string;
  notes?: string;
  logged: string;
  /** The ids of the entries whose `blocked_by` lists this one, in log order. */
  blocks: string[];
  /** The paths of `files` that do not exist under the root (exact case). */
  missing_files: string[];
}

export interface ViewModel {
  /** The log file as output names it. */
  file: string;
  version: number;
  /** The effective id prefix (the default when the file has none). */
  id_prefix: string;
  next_id: number;
  /** Counts over the whole log, whatever was selected. */
  counts: EntryCounts;
  entries: ViewEntry[];
  /**
   * What the git history read found. Present in the HTML page (unless `--no-history`) and in the
   * Markdown with `--history`; `list --json` has neither key.
   */
  history?: HistoryInfo;
  /** The resolved entries, newest first; present together with `history`. */
  resolved?: ResolvedEntry[];
}

export interface ViewModelInput {
  file: string;
  /** The parsed log; it must have passed `check` without errors. */
  log: LogFile;
  idPrefix: string;
  pathExists: (path: string) => boolean;
}

export function buildViewModel(input: ViewModelInput): ViewModel {
  const todos: Entry[] = input.log.todos ?? [];
  const blocks = new Map<string, string[]>();
  for (const entry of todos) {
    if (entry.status !== 'blocked') continue;
    for (const blocker of entry.blocked_by) {
      const list = blocks.get(blocker) ?? [];
      list.push(entry.id);
      blocks.set(blocker, list);
    }
  }

  const counts: EntryCounts = { total: todos.length, open: 0, blocked: 0, wontfix: 0 };
  const entries = todos.map((entry) => {
    counts[entry.status] += 1;
    const fields: Record<string, unknown> = {};
    const source = entry as Record<string, unknown>;
    for (const field of FIELD_ORDER) {
      if (Object.hasOwn(source, field)) fields[field] = source[field];
    }
    return {
      ...(fields as Omit<ViewEntry, 'blocks' | 'missing_files'>),
      blocks: blocks.get(entry.id) ?? [],
      missing_files: entry.files.filter((path) => !input.pathExists(path)),
    };
  });

  return {
    file: input.file,
    version: input.log.version,
    id_prefix: input.idPrefix,
    next_id: input.log.next_id,
    counts,
    entries,
  };
}
