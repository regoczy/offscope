// The CLI's last line of defence: an unexpected failure ends in a message, not a stack trace.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { main } from '../../src/cli';
import type { CommandContext } from '../../src/commands/context';
import { ISSUES_URL } from '../../src/version';

describe('main: an internal error', () => {
  it('prints one line, names the issue tracker and exits 2', async () => {
    const err: string[] = [];
    const ctx: CommandContext = {
      cwd: process.cwd(),
      now: new Date('2026-12-14T12:00:00Z'),
      out: () => {
        throw new Error('stdout is gone');
      },
      err: (text) => err.push(text),
      readStdin: () => Promise.resolve(null),
    };
    expect(await main(['--version'], ctx)).toBe(2);
    expect(err.join('')).toBe(
      `offscope: internal error: stdout is gone\nThis is a bug in offscope; please report it with the command that caused it at ${ISSUES_URL}\n`,
    );
  });

  it('names the tracker of package.json', () => {
    const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as { bugs: { url: string } };
    expect(ISSUES_URL).toBe(pkg.bugs.url);
  });
});

describe('guide --help', () => {
  it('points Claude Code at init --claude and other agents at guide (review PF, F6)', async () => {
    const out: string[] = [];
    const ctx: CommandContext = {
      cwd: process.cwd(),
      now: new Date('2026-12-15T12:00:00Z'),
      out: (text) => out.push(text),
      err: () => undefined,
      readStdin: () => Promise.resolve(null),
    };
    expect(await main(['guide', '--help'], ctx)).toBe(0);
    const text = out.join('').replace(/\s+/g, ' ');
    expect(text).toContain('"offscope init --claude" points every Claude Code session at it');
    expect(text).toContain('For other coding agents');
    expect(text).not.toContain('CLAUDE.md');
  });
});
