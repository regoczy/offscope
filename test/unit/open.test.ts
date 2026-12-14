// Opening the page in the browser (src/io/open.ts), with a fake process starter.
import { ChildProcess } from 'node:child_process';
import type { SpawnOptions } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { explorerUrl, launcherFor, openInBrowser } from '../../src/io/open';

const cp = (...codes: number[]) => String.fromCodePoint(...codes);

interface Call {
  command: string;
  args: string[];
  options: SpawnOptions;
}

/** A starter that records its call and then emits `event` on the child. */
function fakeStart(event: 'spawn' | 'error', calls: Call[], unrefs: number[]) {
  return (command: string, args: string[], options: SpawnOptions) => {
    calls.push({ command, args, options });
    const child = new ChildProcess();
    child.unref = () => {
      unrefs.push(1);
    };
    setImmediate(() => {
      if (event === 'spawn') child.emit('spawn');
      else
        child.emit('error', Object.assign(new Error('spawn xdg-open ENOENT'), { code: 'ENOENT' }));
    });
    return child;
  };
}

describe('launcherFor', () => {
  it('uses the platform launcher with a file: URL', () => {
    expect(launcherFor('C:\\Users\\a b\\x,y.html', 'win32')).toEqual({
      command: 'explorer.exe',
      args: [expect.stringMatching(/^file:\/\/\/.*a%20b.*x%2Cy\.html$/)],
    });
    expect(launcherFor('/tmp/a b/#x.html', 'darwin')).toEqual({
      command: 'open',
      args: [expect.stringMatching(/^file:\/\/\/.*a%20b\/%23x\.html$/)],
    });
    expect(launcherFor('/tmp/x.html', 'linux').command).toBe('xdg-open');
    expect(launcherFor('/tmp/x.html', 'freebsd').command).toBe('xdg-open');
  });

  it('keeps characters outside ASCII unescaped for explorer.exe, and only there', () => {
    // Explorer falls back to the Documents folder on UTF-8 escapes such as %C3%A9.
    const dir = `C:\\Users\\Jos${cp(0xe9)} ${cp(0x5f20, 0x1f600)}\\a%20,#`;
    const [url] = launcherFor(`${dir}\\page.html`, 'win32').args;
    expect(url).toBe(
      `file:///C:/Users/Jos${cp(0xe9)}%20${cp(0x5f20, 0x1f600)}/a%2520%2C%23/page.html`,
    );
    expect(launcherFor(`/tmp/Jos${cp(0xe9)}/x.html`, 'linux').args[0]).toBe(
      'file:///tmp/Jos%C3%A9/x.html',
    );
  });

  it('leaves an escape that is not UTF-8 as it is', () => {
    expect(explorerUrl('file:///C:/a%FF%41b%C3%A9')).toBe(`file:///C:/a%FF%41b${cp(0xe9)}`);
  });
});

describe('openInBrowser', () => {
  it('starts the launcher detached, without a shell, and lets it go', async () => {
    const calls: Call[] = [];
    const unrefs: number[] = [];
    const result = await openInBrowser('/tmp/x.html', 'linux', fakeStart('spawn', calls, unrefs));
    expect(result).toBeNull();
    expect(calls).toHaveLength(1);
    expect(calls[0]?.command).toBe('xdg-open');
    expect(calls[0]?.options).toMatchObject({ detached: true, stdio: 'ignore', shell: false });
    expect(unrefs).toHaveLength(1);
  });

  it('reports a launcher that cannot be started', async () => {
    const result = await openInBrowser('/tmp/x.html', 'linux', fakeStart('error', [], []));
    expect(result).toBe('xdg-open could not be started (not installed)');
  });

  it('reports a starter that throws', async () => {
    const result = await openInBrowser('/tmp/x.html', 'linux', () => {
      throw Object.assign(new Error('nope'), { code: 'EACCES' });
    });
    expect(result).toBe('xdg-open could not be started (EACCES)');
  });
});
