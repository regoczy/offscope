/**
 * `check` as a pure function: the file's text, today's date, path existence and the git base
 * version come in; diagnostics and counts go out.
 */
import { checkBaseline, readBase } from './baseline';
import { sortDiagnostics } from './diagnostics';
import type { Diagnostic } from './diagnostics';
import { validateLog } from './validate';
import type { EntryCounts, ValidateInput } from './validate';

/** The base version as the caller found it. */
export type BaseInput =
  | {
      kind: 'text';
      ref: string;
      /** The commit the text was read from. */
      commit: string;
      /** True when `commit` is the merge base of `ref` and HEAD rather than `ref` itself. */
      mergeBase: boolean;
      text: string;
    }
  | { kind: 'skipped'; ref: string | null; reason: string };

export interface BaselineOutcome {
  ref: string | null;
  /** The commit the base version was read from; null when the baseline did not run. */
  commit: string | null;
  checked: boolean;
  /** Why the baseline rules did not run; null when they did. */
  reason: string | null;
}

export interface CheckInput extends ValidateInput {
  base: BaseInput;
}

export interface CheckResult {
  diagnostics: Diagnostic[];
  errors: number;
  warnings: number;
  counts: EntryCounts | null;
  baseline: BaselineOutcome;
  /** The parsed document; undefined when the file is not UTF-8 or not YAML. */
  value: unknown;
}

export function checkLog(input: CheckInput): CheckResult {
  const result = validateLog(input);
  const diagnostics = [...result.diagnostics];
  let baseline: BaselineOutcome;

  if (input.base.kind === 'skipped') {
    baseline = { ref: input.base.ref, commit: null, checked: false, reason: input.base.reason };
  } else {
    const { ref, commit, mergeBase } = input.base;
    const where = mergeBase ? `the merge base with ${ref}` : ref;
    const base = result.facts === null ? null : readBase(input.base.text);
    if (result.facts === null) {
      baseline = { ref, commit: null, checked: false, reason: 'the current file is not readable' };
    } else if (base === null) {
      baseline = {
        ref,
        commit: null,
        checked: false,
        reason: `the version at ${where} is not a readable v1 log`,
      };
    } else {
      diagnostics.push(...checkBaseline(result.facts, base, where));
      baseline = { ref, commit, checked: true, reason: null };
    }
  }

  const sorted = sortDiagnostics(diagnostics);
  return {
    diagnostics: sorted,
    errors: sorted.filter((d) => d.severity === 'error').length,
    warnings: sorted.filter((d) => d.severity === 'warning').length,
    counts: result.counts,
    value: result.value,
    baseline,
  };
}
