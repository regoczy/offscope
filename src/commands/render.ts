/** `offscope render`: the log as Markdown or as the HTML page (docs/spec.md, "render"). */
import { basename, resolve } from 'node:path';
import { script, style } from 'offscope:view-assets';
import { selectEntries, selectResolved } from '../core/filter';
import type { EntryFilter } from '../core/filter';
import { show } from '../core/diagnostics';
import { UsageError } from '../io/errors';
import { writeOutputFile } from '../io/files';
import { renderHtml } from '../render/html';
import { renderMarkdown } from '../render/markdown';
import type { ViewEntry, ViewModel } from '../render/model';
import { VERSION } from '../version';
import type { CommandContext, CommandOptions } from './context';
import { narrows } from './filters';
import { historyUnavailable, readHistory, versionOf } from './history';
import { displayPath } from './paths';
import { loadLog } from './read';
import type { LoadedLog } from './read';

export interface RenderOptions extends CommandOptions {
  format?: string | undefined;
  output?: string | undefined;
  filter: EntryFilter;
  /** true: `--history`; false: `--no-history`; undefined: the format's default. */
  history?: boolean | undefined;
}

const FORMATS = ['md', 'html'];

/**
 * The history part of the view model: none when `wanted` is false; with `required`, a history
 * that cannot be read is a usage error naming `option`, otherwise the page says why it is empty.
 */
export async function historyModel(
  loaded: LoadedLog,
  wanted: boolean,
  required: boolean,
  option: string,
): Promise<Pick<ViewModel, 'history' | 'resolved'>> {
  if (!wanted) return {};
  const read = await readHistory(loaded.file, versionOf(loaded.model.entries));
  if (!read.ok && required) throw historyUnavailable(option, read.reason);
  return { history: read.info, resolved: read.ok ? read.history.resolved : [] };
}

/**
 * The HTML page of a loaded log with the given entries and history; `filtered` says that
 * command-line filters left entries out. The heading is the name of the log's directory.
 */
export function htmlPage(
  loaded: LoadedLog,
  entries: ViewEntry[],
  filtered: boolean,
  history: Pick<ViewModel, 'history' | 'resolved'> = {},
): string {
  return renderHtml({
    model: { ...loaded.model, entries, ...history },
    project: basename(loaded.root) || loaded.root,
    filtered,
    version: VERSION,
    assets: { script, style },
  });
}

export async function render(ctx: CommandContext, options: RenderOptions): Promise<number> {
  const { format } = options;
  if (format === undefined) {
    throw new UsageError('render needs a format: --format md or --format html.');
  }
  if (!FORMATS.includes(format)) {
    throw new UsageError(`unknown format ${show(format)}; use --format md or --format html.`);
  }

  const loaded = loadLog(ctx, options.file);
  const { model } = loaded;
  // HTML reads the history unless --no-history; Markdown only with --history.
  const history = await historyModel(
    loaded,
    options.history ?? format === 'html',
    options.history === true,
    '--history',
  );
  const resolved: Pick<ViewModel, 'history' | 'resolved'> =
    history.resolved === undefined
      ? {}
      : { ...history, resolved: selectResolved(history.resolved, options.filter) };
  let text: string;
  if (format === 'html') {
    // The page keeps the decisions on their own tab: they are always included.
    const selection = selectEntries(model.entries, { ...options.filter, all: true });
    text = htmlPage(loaded, selection.entries, narrows(options.filter), resolved);
  } else {
    const selection = selectEntries(model.entries, options.filter);
    text = renderMarkdown({
      ...selection,
      showAllHint: 'offscope render --format md --all',
      empty: narrows(options.filter) ? 'No entries match.' : 'No open entries.',
      history:
        resolved.history === undefined
          ? undefined
          : { file: model.file, info: resolved.history, resolved: resolved.resolved ?? [] },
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
