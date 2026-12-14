/**
 * Opening a page in the default browser, without a shell: the platform's launcher is started with
 * an argument array, detached, and given a `file:` URL (percent-encoded, so that spaces, commas
 * and other characters of the path need no quoting; on Windows, characters outside ASCII stay as
 * they are).
 */
import { spawn } from 'node:child_process';
import type { ChildProcess, SpawnOptions } from 'node:child_process';
import { pathToFileURL } from 'node:url';

export interface Launcher {
  command: string;
  args: string[];
}

/** `explorer.exe` on Windows (`start` is a cmd built-in), `open` on macOS, `xdg-open` elsewhere. */
export function launcherFor(path: string, platform: NodeJS.Platform = process.platform): Launcher {
  // explorer.exe reads a comma as an argument separator; %2C is the same URL.
  const url = pathToFileURL(path, { windows: platform === 'win32' }).href.replace(/,/g, '%2C');
  if (platform === 'win32') return { command: 'explorer.exe', args: [explorerUrl(url)] };
  if (platform === 'darwin') return { command: 'open', args: [url] };
  return { command: 'xdg-open', args: [url] };
}

/**
 * explorer.exe decodes the escapes of ASCII characters in a `file:` URL, but not those of UTF-8
 * bytes: given `%C3%A9`, it opens the Documents folder instead of the page. It does open a URL
 * that carries the character itself, so the escapes of bytes 0x80 and above are decoded back.
 */
export function explorerUrl(url: string): string {
  return url.replace(/(?:%[89A-F][0-9A-F])+/gi, (escapes) => {
    try {
      return decodeURIComponent(escapes);
    } catch {
      return escapes;
    }
  });
}

export type SpawnFunction = (
  command: string,
  args: string[],
  options: SpawnOptions,
) => ChildProcess;

/**
 * Starts the launcher for the file and lets it run on its own. Resolves to null once it started,
 * or to the reason it could not be started (no launcher installed, for example).
 */
export function openInBrowser(
  path: string,
  platform: NodeJS.Platform = process.platform,
  start: SpawnFunction = spawn,
): Promise<string | null> {
  const { command, args } = launcherFor(path, platform);
  return new Promise((done) => {
    let child: ChildProcess;
    try {
      child = start(command, args, { detached: true, stdio: 'ignore', shell: false });
    } catch (error) {
      done(`${command} could not be started (${describe(error)})`);
      return;
    }
    child.once('error', (error) => {
      done(`${command} could not be started (${describe(error)})`);
    });
    child.once('spawn', () => {
      child.unref();
      done(null);
    });
  });
}

function describe(error: unknown): string {
  const code = (error as NodeJS.ErrnoException | null)?.code;
  if (code === 'ENOENT') return 'not installed';
  return code ?? (error instanceof Error ? error.message : String(error));
}
