/** `offscope render`: the log as Markdown or as the HTML page (docs/spec.md, "render"). */
import { basename, resolve } from 'node:path';
import { script, style } from 'offscope:view-assets';
import { selectEntries } from '../core/filter';
import type { EntryFilter } from '../core/filter';
import { show } from '../core/diagnostics';
import { UsageError } from '../io/errors';
import { writeOutputFile } from '../io/files';
import { renderHtml } from '../render/html';
import { renderMarkdown } from '../render/markdown';
import type { ViewEntry } from '../render/model';
import { VERSION } from '../version';
import type { CommandContext, CommandOptions } from './context';
import { narrows } from './filters';
import { displayPath } from './paths';
import { loadLog } from './read';
import type { LoadedLog } from './read';

export interface RenderOptions extends CommandOptions {
  format?: string | undefined;
  output?: string | undefined;
  filter: EntryFilter;
}

const FORMATS = ['md', 'html'];

/**
 * The HTML page of a loaded log with the given entries; `filtered` says that command-line filters
 * left entries out. The heading is the name of the log's directory.
 */
export function htmlPage(loaded: LoadedLog, entries: ViewEntry[], filtered: boolean): string {
  return renderHtml({
    model: { ...loaded.model, entries },
    project: basename(loaded.root) || loaded.root,
    filtered,
    version: VERSION,
    assets: { script, style },
  });
}

export function render(ctx: CommandContext, options: RenderOptions): number {
  const { format } = options;
  if (format === undefined) {
    throw new UsageError('render needs a format: --format md or --format html.');
  }
  if (!FORMATS.includes(format)) {
    throw new UsageError(`unknown format ${show(format)}; use --format md or --format html.`);
  }

  const loaded = loadLog(ctx, options.file);
  const { model } = loaded;
  let text: string;
  if (format === 'html') {
    // The page keeps the decisions on their own tab: they are always included.
    const selection = selectEntries(model.entries, { ...options.filter, all: true });
    text = htmlPage(loaded, selection.entries, narrows(options.filter));
  } else {
    const selection = selectEntries(model.entries, options.filter);
    text = renderMarkdown({
      ...selection,
      showAllHint: 'offscope render --format md --all',
      empty: narrows(options.filter) ? 'No entries match.' : 'No open entries.',
    });
  }
  if (options.output === undefined) {
    ctx.out(text);
  } else {
    const path = resolve(ctx.cwd, options.output);
    writeOutputFile(path, text, displayPath(ctx.cwd, path), loaded.file);
  }
  return 0;
}
