/** `offscope check`: validate the log file (docs/spec.md, "Validation rules"). */
import { dirname } from 'node:path';
import { checkLog } from '../core/check';
import type { BaseInput, CheckResult } from '../core/check';
import { latestDate } from '../core/dates';
import { subjectOf } from '../core/diagnostics';
import type { Diagnostic } from '../core/diagnostics';
import type { EntryCounts } from '../core/validate';
import { exactCaseExists } from '../io/discover';
import { UsageError } from '../io/errors';
import { readLogFile } from '../io/files';
import { readBaseVersion } from '../io/git';
import type { CommandContext, CommandOptions } from './context';
import { displayPath, locateLogFile } from './paths';

export interface CheckOptions extends CommandOptions {
  strict?: boolean | undefined;
  base?: string | undefined;
  noGit?: boolean | undefined;
  json?: boolean | undefined;
}

export async function check(ctx: CommandContext, options: CheckOptions): Promise<number> {
  if (options.base !== undefined && options.noGit) {
    throw new UsageError('--base and --no-git cannot be used together.');
  }
  const file = locateLogFile(ctx.cwd, options.file);
  const shown = displayPath(ctx.cwd, file);
  const content = readLogFile(file, shown);
  const base: BaseInput = options.noGit
    ? { kind: 'skipped', ref: null, reason: 'disabled with --no-git' }
    : await readBaseVersion(file, options.base ?? 'HEAD', options.base !== undefined);

  const result = checkLog({
    text: content.text,
    encoding: content.encoding,
    latestDate: latestDate(ctx.now),
    pathExists: exactCaseExists(dirname(file)),
    base,
  });
  const failed = result.errors > 0 || (options.strict === true && result.warnings > 0);

  if (options.json) {
    ctx.out(`${JSON.stringify(toJson(shown, result, failed, options.strict === true), null, 2)}\n`);
  } else {
    report(ctx, shown, result, failed, options.strict === true);
  }
  return failed ? 1 : 0;
}

function toJson(file: string, result: CheckResult, failed: boolean, strict: boolean) {
  return {
    file,
    ok: !failed,
    strict,
    errors: result.errors,
    warnings: result.warnings,
    entries: result.counts,
    baseline: result.baseline,
    diagnostics: result.diagnostics,
  };
}

export function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}

function describeCounts(counts: EntryCounts | null): string {
  if (counts === null) return '';
  const blocked = counts.blocked > 0 ? ` (${counts.blocked} blocked)` : '';
  return ` - ${counts.open + counts.blocked} open${blocked}, ${counts.wontfix} wontfix`;
}

/**
 * A diagnostic as two lines of human output: `<file>:<line>: <severity> <subject>: <message>
 * [code]`, then the remedy. `subject` false leaves the subject out.
 */
export function formatDiagnostic(file: string, d: Diagnostic, subject = true): string {
  const location = d.line === null ? file : `${file}:${d.line}`;
  const name = subject ? subjectOf(d) : null;
  return `${location}: ${d.severity}${name ? ` ${name}` : ''}: ${d.message} [${d.code}]\n  ${d.remedy}\n`;
}

function report(
  ctx: CommandContext,
  file: string,
  result: CheckResult,
  failed: boolean,
  strict: boolean,
) {
  for (const d of result.diagnostics) ctx.err(formatDiagnostic(file, d));
  const problems = [
    result.errors > 0 ? plural(result.errors, 'error') : null,
    result.warnings > 0 ? plural(result.warnings, 'warning') : null,
  ]
    .filter(Boolean)
    .join(', ');
  if (failed) {
    const why = result.errors === 0 && strict ? ' (warnings fail because of --strict)' : '';
    ctx.err(`${file}: ${problems}${why}.\n`);
  } else {
    const label = problems ? `ok with ${problems}` : 'ok';
    ctx.out(`${file}: ${label}${describeCounts(result.counts)}.\n`);
  }
}
