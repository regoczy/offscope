/**
 * `offscope view`: writes the HTML page of the whole log outside the repository and opens it in
 * the default browser (docs/spec.md, "view").
 */
import { basename, join, resolve } from 'node:path';
import { writeOutputFile } from '../io/files';
import { openInBrowser } from '../io/open';
import { fileKey, preparePrivateDirectory, userDirectory } from '../io/userdir';
import type { CommandContext, CommandOptions } from './context';
import { displayPath } from './paths';
import { loadLog } from './read';
import { historyModel, htmlPage } from './render';

export interface ViewOptions extends CommandOptions {
  output?: string | undefined;
  open: boolean;
  /** Read the resolved entries from git history (best effort); false with `--no-history`. */
  history: boolean;
}

/** A file-name-safe form of the log directory's name. */
function safeName(name: string): string {
  const safe = name
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .replace(/^[-.]+|[-.]+$/g, '')
    .slice(0, 40);
  return safe === '' ? 'log' : safe;
}

/**
 * `<os temp>/offscope-<user>/view/<directory name>-<hash>.html`: one page per log file, replaced
 * on every run.
 */
export function viewPath(logFile: string, root: string): string {
  return join(userDirectory('view'), `${safeName(basename(root))}-${fileKey(logFile, 12)}.html`);
}

export async function view(ctx: CommandContext, options: ViewOptions): Promise<number> {
  const loaded = loadLog(ctx, options.file);
  const history = await historyModel(loaded, options.history, false, 'view');
  const html = htmlPage(loaded, loaded.model.entries, false, history);
  let path: string;
  if (options.output === undefined) {
    path = viewPath(loaded.file, loaded.root);
    preparePrivateDirectory(join(path, '..'), 'the view directory');
  } else {
    path = resolve(ctx.cwd, options.output);
  }
  writeOutputFile(path, html, displayPath(ctx.cwd, path), loaded.file);
  ctx.out(`${path}\n`);
  if (options.open) {
    const problem = await openInBrowser(path);
    if (problem !== null) {
      ctx.err(`Could not open a browser: ${problem}. Open the file above yourself.\n`);
    }
  }
  return 0;
}
