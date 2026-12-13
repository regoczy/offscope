/**
 * Rule 9: the current file against a base version from git (by default HEAD). Pure: the base
 * text is read by the caller.
 */
import { diagnostic } from './diagnostics';
import type { Diagnostic } from './diagnostics';
import { parseLog } from './document';
import { DEFAULT_ID_PREFIX, FORMAT_VERSION, ID_PREFIX_PATTERN } from './model';
import type { LogFacts } from './validate';

export interface BaseLog {
  idPrefix: string;
  nextId: number;
  ids: Set<string>;
}

/**
 * Reads the base version leniently: only what the baseline rules need. Null when it is not a
 * readable v1 log (the rule is then skipped).
 */
export function readBase(text: string): BaseLog | null {
  const doc = parseLog(text);
  if (!doc.ok) return null;
  const root = doc.value;
  if (typeof root !== 'object' || root === null || Array.isArray(root)) return null;
  const { version, next_id: nextId, id_prefix: prefix, todos } = root as Record<string, unknown>;
  if (version !== FORMAT_VERSION) return null;
  if (typeof nextId !== 'number' || !Number.isSafeInteger(nextId) || nextId < 1) return null;
  if (prefix !== undefined && (typeof prefix !== 'string' || !ID_PREFIX_PATTERN.test(prefix))) {
    return null;
  }
  if (todos !== null && !Array.isArray(todos)) return null;
  const ids = new Set<string>();
  for (const entry of todos ?? []) {
    const id = (entry as Record<string, unknown> | null)?.id;
    if (typeof id === 'string') ids.add(id);
  }
  return { idPrefix: prefix ?? DEFAULT_ID_PREFIX, nextId, ids };
}

export function checkBaseline(current: LogFacts, base: BaseLog, ref: string): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  if (current.nextId !== null && current.nextId < base.nextId) {
    diagnostics.push(
      diagnostic(
        'baseline-next-id-lowered',
        { line: current.nextIdLine },
        `next_id is ${current.nextId}, lower than ${base.nextId} at ${ref} - next_id only ever increases.`,
        `Set next_id back to at least ${base.nextId}; deleting entries never frees their ids.`,
      ),
    );
  }
  // After a prefix change every id would look reused; the rule only compares like with like.
  if (current.idPrefix !== base.idPrefix) return diagnostics;
  const reported = new Set<string>();
  for (const entry of current.entries) {
    if (entry.id === null || entry.number === null) continue;
    if (entry.number >= base.nextId || base.ids.has(entry.id) || reported.has(entry.id)) continue;
    reported.add(entry.id);
    diagnostics.push(
      diagnostic(
        'baseline-id-reused',
        { entry: entry.id, index: entry.index, line: entry.line },
        `this id is below next_id (${base.nextId}) at ${ref} but is not in the file at ${ref} - ids are never reused.`,
        'Add the entry with "offscope add" to get a fresh id (or give it the next free id by hand and increase next_id).',
      ),
    );
  }
  return diagnostics;
}
