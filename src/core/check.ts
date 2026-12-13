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
  | { kind: 'text'; ref: string; text: string }
  | { kind: 'skipped'; ref: string | null; reason: string };

export interface BaselineOutcome {
  ref: string | null;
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
}

export function checkLog(input: CheckInput): CheckResult {
  const result = validateLog(input);
  const diagnostics = [...result.diagnostics];
  let baseline: BaselineOutcome;

  if (input.base.kind === 'skipped') {
    baseline = { ref: input.base.ref, checked: false, reason: input.base.reason };
  } else if (result.facts === null) {
    baseline = { ref: input.base.ref, checked: false, reason: 'the current file is not readable' };
  } else {
    const base = readBase(input.base.text);
    if (base === null) {
      baseline = {
        ref: input.base.ref,
        checked: false,
        reason: `the version at ${input.base.ref} is not a readable v1 log`,
      };
    } else {
      diagnostics.push(...checkBaseline(result.facts, base, input.base.ref));
      baseline = { ref: input.base.ref, checked: true, reason: null };
    }
  }

  const sorted = sortDiagnostics(diagnostics);
  return {
    diagnostics: sorted,
    errors: sorted.filter((d) => d.severity === 'error').length,
    warnings: sorted.filter((d) => d.severity === 'warning').length,
    counts: result.counts,
    baseline,
  };
}
