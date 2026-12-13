/** `offscope render`: the log as Markdown (docs/spec.md, "render"). */
import { resolve } from 'node:path';
import { selectEntries } from '../core/filter';
import type { EntryFilter } from '../core/filter';
import { show } from '../core/diagnostics';
import { UsageError } from '../io/errors';
import { writeOutputFile } from '../io/files';
import { renderMarkdown } from '../render/markdown';
import type { CommandContext, CommandOptions } from './context';
import { narrows } from './filters';
import { displayPath } from './paths';
import { loadLog } from './read';

export interface RenderOptions extends CommandOptions {
  format?: string | undefined;
  output?: string | undefined;
  filter: EntryFilter;
}

export function render(ctx: CommandContext, options: RenderOptions): number {
  if (options.format === undefined) {
    throw new UsageError('render needs a format: --format md. Run "offscope render --help".');
  }
  if (options.format === 'html') {
    throw new UsageError('--format html is not available yet; use --format md.');
  }
  if (options.format !== 'md') {
    throw new UsageError(`unknown format ${show(options.format)}; use --format md.`);
  }

  const { file, model } = loadLog(ctx, options.file);
  const selection = selectEntries(model.entries, options.filter);
  const markdown = renderMarkdown({
    ...selection,
    showAllHint: 'offscope render --format md --all',
    empty: narrows(options.filter) ? 'No entries match.' : 'No open entries.',
  });
  if (options.output === undefined) {
    ctx.out(markdown);
  } else {
    const path = resolve(ctx.cwd, options.output);
    writeOutputFile(path, markdown, displayPath(ctx.cwd, path), file);
  }
  return 0;
}
