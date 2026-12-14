/**
 * `offscope related`: the entries whose files overlap the given or the changed paths
 * (docs/spec.md, "related").
 */
import { show } from '../core/diagnostics';
import { matchFiles } from '../core/match';
import { UsageError } from '../io/errors';
import { fileSystemSpelling } from '../io/discover';
import { changedPaths } from '../io/git';
import type { ChangeSource } from '../io/git';
import { renderTable } from '../render/table';
import { asciiJson } from '../render/text';
import type { CommandContext, CommandOptions } from './context';
import { queryPath } from './paths';
import { loadLog } from './read';

export interface RelatedOptions extends CommandOptions {
  paths: readonly string[];
  /** The ref of `--diff`; undefined without `--diff`. */
  diff?: string | undefined;
  staged?: boolean | undefined;
  json?: boolean | undefined;
}

export async function related(ctx: CommandContext, options: RelatedOptions): Promise<number> {
  if (options.diff !== undefined && options.staged) {
    throw new UsageError(
      '--diff and --staged cannot be used together (--diff includes staged changes).',
    );
  }
  const source: ChangeSource | null =
    options.diff !== undefined
      ? { kind: 'diff', ref: options.diff }
      : options.staged
        ? { kind: 'staged' }
        : null;
  if (options.paths.some((path) => path === '')) {
    // An unset variable (`related "$FILE"`) must not read as the root, which contains every path.
    throw new UsageError('related: a path argument is empty.');
  }
  if (options.paths.length === 0 && source === null) {
    throw new UsageError('related needs paths, --diff or --staged. Run "offscope related --help".');
  }

  const { file, root, model } = loadLog(ctx, options.file);
  const queries = new Set<string>();
  const outside: string[] = [];
  const spell = fileSystemSpelling(root);
  for (const given of options.paths) {
    const path = queryPath(ctx.cwd, root, given, spell);
    if (path === null) outside.push(given);
    else queries.add(path);
  }
  if (source !== null) {
    for (const path of await changedPaths(file, source)) queries.add(path);
  }
  const paths = [...queries];

  const entries = model.entries.flatMap((entry) => {
    const matched = matchFiles(entry.files, paths);
    return matched.length > 0 ? [{ ...entry, matched_files: matched }] : [];
  });

  if (options.json) {
    ctx.out(asciiJson({ file: model.file, paths, outside, entries }));
    return 0;
  }
  for (const given of outside) {
    ctx.err(`Ignored ${show(given, 200)}: it is outside the directory of ${model.file}.\n`);
  }
  const empty =
    paths.length === 0
      ? source === null
        ? 'No paths inside the directory of the log file.'
        : 'No changed files.'
      : 'No entries touch these paths.';
  ctx.out(renderTable({ entries, hiddenDecisions: 0, showAllHint: '', empty }));
  return 0;
}
