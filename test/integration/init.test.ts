import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { pullRequestParagraph, ruleFileText } from '../../src/core/claude';
import { mergeClaudeSettings } from '../../src/core/settings';
import { emptyLog } from '../../src/core/template';
import { runCli } from '../helpers/cli';
import { git, gitEnv, initRepo } from '../helpers/git';
import { tempDir, writeFiles } from '../helpers/tmp';

describe('offscope init', () => {
  it('creates an empty v1 log that passes check', async () => {
    const dir = tempDir();
    const result = await runCli(['init'], dir);
    expect(result).toMatchObject({ code: 0, stderr: '' });
    expect(result.stdout).toContain('Created TODO.yaml.');
    const text = readFileSync(join(dir, 'TODO.yaml'), 'utf8');
    expect(text).toBe(emptyLog());
    expect(text).not.toContain('\r');
    const lines = text.split('\n');
    expect(lines[0]).toBe(
      '# yaml-language-server: $schema=https://raw.githubusercontent.com/regoczy/offscope/main/schema/offscope.v1.schema.json',
    );
    expect(lines.slice(4)).toEqual(['version: 1', 'next_id: 1', 'todos: []', '']);
    expect((await runCli(['check'], dir)).code).toBe(0);
  });

  it('refuses to overwrite an existing log', async () => {
    const dir = tempDir();
    writeFileSync(join(dir, 'TODO.yaml'), 'keep me\n');
    const result = await runCli(['init'], dir);
    expect(result.code).toBe(1);
    expect(result.stderr).toContain('TODO.yaml already exists; nothing was changed.');
    expect(readFileSync(join(dir, 'TODO.yaml'), 'utf8')).toBe('keep me\n');
  });

  it('creates the file in the working directory, not in a parent that has one', async () => {
    const dir = tempDir();
    mkdirSync(join(dir, 'sub'));
    writeFileSync(join(dir, 'TODO.yaml'), emptyLog());
    expect((await runCli(['init'], join(dir, 'sub'))).code).toBe(0);
    expect(readFileSync(join(dir, 'sub', 'TODO.yaml'), 'utf8')).toBe(emptyLog());
  });

  it('honours --file', async () => {
    const dir = tempDir();
    const result = await runCli(['init', '--file', 'docs-log.yaml'], dir);
    expect(result.code).toBe(0);
    expect(readFileSync(join(dir, 'docs-log.yaml'), 'utf8')).toBe(emptyLog());
  });

  it('fails cleanly when the directory does not exist', async () => {
    const dir = tempDir();
    const result = await runCli(['init', '--file', 'missing/TODO.yaml'], dir);
    expect(result.code).toBe(2);
    expect(result.stderr).toBe('offscope: cannot create missing/TODO.yaml: no such file\n');
  });

  it('rejects arguments', async () => {
    const result = await runCli(['init', 'extra'], tempDir());
    expect(result.code).toBe(2);
    expect(result.stderr).toContain('init takes no arguments');
  });
});

describe('offscope init --claude', () => {
  const SETTINGS = '.claude/settings.json';
  const RULE = '.claude/rules/offscope.md';
  const createdSettings = () => {
    const result = mergeClaudeSettings(null);
    return result.kind === 'created' ? result.text : '';
  };
  const readIn = (dir: string, path: string) => readFileSync(join(dir, path), 'utf8');

  it('sets up a fresh directory: the log, the settings, the rule file and the paragraph', async () => {
    const dir = tempDir();
    const result = await runCli(['init', '--claude'], dir);
    expect(result).toMatchObject({ code: 0, stderr: '' });
    expect(result.stdout).toBe(
      [
        'Created TODO.yaml.',
        'Created .claude/settings.json: enables the offscope plugin and declares its marketplace.',
        'Created .claude/rules/offscope.md: the convention for every Claude Code session here.',
        '',
        pullRequestParagraph(),
        '',
      ].join('\n'),
    );
    expect(readIn(dir, 'TODO.yaml')).toBe(emptyLog());
    expect(readIn(dir, SETTINGS)).toBe(createdSettings());
    expect(readIn(dir, RULE)).toBe(ruleFileText());
    expect(readIn(dir, RULE)).not.toContain('\r');
    expect((await runCli(['check'], dir)).code).toBe(0);
  });

  it('keeps an existing log and completes the rest', async () => {
    const dir = tempDir();
    const log = `${emptyLog().replace('next_id: 1', 'next_id: 3')}\r\n# kept\r\n`;
    writeFileSync(join(dir, 'TODO.yaml'), log);
    const result = await runCli(['init', '--claude'], dir);
    expect(result.code).toBe(0);
    expect(result.stdout.split('\n')[0]).toBe('TODO.yaml: already an offscope log.');
    expect(result.stdout).toContain('For the commit or pull request that adds this:');
    expect(readIn(dir, 'TODO.yaml')).toBe(log);
    expect(existsSync(join(dir, RULE))).toBe(true);
  });

  it('changes nothing and prints no paragraph when run again', async () => {
    const dir = tempDir();
    expect((await runCli(['init', '--claude'], dir)).code).toBe(0);
    const before = [readIn(dir, 'TODO.yaml'), readIn(dir, SETTINGS), readIn(dir, RULE)];
    const again = await runCli(['init', '--claude'], dir);
    expect(again).toMatchObject({ code: 0, stderr: '' });
    expect(again.stdout).toBe(
      [
        'TODO.yaml: already an offscope log.',
        '.claude/settings.json: already set up.',
        '.claude/rules/offscope.md: exists, left as it is.',
        '',
      ].join('\n'),
    );
    expect([readIn(dir, 'TODO.yaml'), readIn(dir, SETTINGS), readIn(dir, RULE)]).toEqual(before);
  });

  it('adds to existing settings and leaves the rule file and CLAUDE.md alone', async () => {
    const dir = tempDir();
    const settings =
      '{\r\n    "permissions": { "allow": ["Read"] },\r\n    "enabledPlugins": { "offscope@offscope": false }\r\n}';
    writeFiles(dir, {
      [SETTINGS]: settings,
      [RULE]: 'Our own wording.\n',
      'CLAUDE.md': '# Team rules\n',
    });
    const result = await runCli(['init', '--claude'], dir);
    expect(result.code).toBe(0);
    expect(result.stdout).toContain(
      'Updated .claude/settings.json: declares its marketplace. It switches the offscope plugin off ("offscope@offscope": false); that is left as it is.',
    );
    expect(result.stdout).toContain('.claude/rules/offscope.md: exists, left as it is.');
    const merged = readIn(dir, SETTINGS);
    expect(merged.startsWith(settings.slice(0, -3))).toBe(true);
    expect(JSON.parse(merged)).toMatchObject({ enabledPlugins: { 'offscope@offscope': false } });
    expect(readIn(dir, RULE)).toBe('Our own wording.\n');
    expect(readIn(dir, 'CLAUDE.md')).toBe('# Team rules\n');
  });

  it('refuses a TODO.yaml that is not an offscope log, writing nothing', async () => {
    const dir = tempDir();
    writeFileSync(join(dir, 'TODO.yaml'), 'tasks:\n  - buy milk\n');
    const result = await runCli(['init', '--claude'], dir);
    expect(result).toMatchObject({ code: 1, stdout: '' });
    expect(result.stderr).toBe(
      'offscope: TODO.yaml exists but is not an offscope log (it has no top-level "version:" or "next_id:" line); nothing was changed.\n',
    );
    expect(existsSync(join(dir, '.claude'))).toBe(false);
    expect(readIn(dir, 'TODO.yaml')).toBe('tasks:\n  - buy milk\n');
  });

  it('treats a log whose name differs in case as plain init does', async () => {
    const dir = tempDir();
    writeFileSync(join(dir, 'todo.yaml'), emptyLog());
    const caseInsensitive = existsSync(join(dir, 'TODO.yaml'));
    const result = await runCli(['init', '--claude'], dir);
    if (caseInsensitive) {
      expect(result).toMatchObject({ code: 1, stdout: '' });
      expect(result.stderr).toBe(
        'offscope: TODO.yaml already exists (as todo.yaml; the log must be named TODO.yaml in exact case - rename it); nothing was changed.\n',
      );
      expect(existsSync(join(dir, '.claude'))).toBe(false);
    } else {
      expect(result.code).toBe(0);
      expect(readIn(dir, 'TODO.yaml')).toBe(emptyLog());
    }
  });

  it('does not take --file', async () => {
    const dir = tempDir();
    const result = await runCli(['init', '--claude', '--file', 'docs/TODO.yaml'], dir);
    expect(result.code).toBe(2);
    expect(result.stderr).toMatch(/^offscope: --claude and --file exclude each other/);
    expect(readdirSync(dir)).toEqual([]);
  });

  it('lists what it did before a refusal, and completes the rest when run again', async () => {
    const dir = tempDir();
    writeFiles(dir, { [SETTINGS]: '{ "model": "opus", }\n' });
    const result = await runCli(['init', '--claude'], dir);
    expect(result.code).toBe(1);
    expect(result.stdout).toBe('Created TODO.yaml.\n');
    expect(result.stderr).toMatch(
      /^offscope: \.claude\/settings\.json was not changed: it is not valid JSON( \(line 1 column \d+\))?\. Fix it, then run "offscope init --claude" again\.\n$/,
    );
    expect(readIn(dir, SETTINGS)).toBe('{ "model": "opus", }\n');
    expect(existsSync(join(dir, RULE))).toBe(false);

    writeFiles(dir, { [SETTINGS]: '{ "model": "opus" }\n' });
    const again = await runCli(['init', '--claude'], dir);
    expect(again.code).toBe(0);
    expect(again.stdout).toContain('TODO.yaml: already an offscope log.');
    expect(again.stdout).toContain('Updated .claude/settings.json');
    expect(again.stdout).toContain('Created .claude/rules/offscope.md');
  });

  it('says nothing about git at the top of a work tree', async () => {
    const dir = tempDir();
    initRepo(dir);
    const result = await runCli(['init', '--claude'], dir, gitEnv());
    expect(result).toMatchObject({ code: 0, stderr: '' });
  });

  it('notes that sessions must start in a subdirectory of a work tree', async () => {
    const dir = tempDir();
    initRepo(dir);
    mkdirSync(join(dir, 'packages', 'web'), { recursive: true });
    const sub = join(dir, 'packages', 'web');
    const result = await runCli(['init', '--claude'], sub, gitEnv());
    expect(result.code).toBe(0);
    expect(result.stderr).toBe(
      'Note: this directory is not the top of its git work tree. Claude Code reads .claude/settings.json and .claude/rules/ in the directory a session starts in: start sessions here for this setup to apply.\n',
    );
    expect(existsSync(join(sub, SETTINGS))).toBe(true);
    expect(existsSync(join(sub, RULE))).toBe(true);
  });

  it('notes the files that git ignores, and writes them anyway', async () => {
    const dir = tempDir();
    initRepo(dir);
    writeFiles(dir, { '.gitignore': '.claude/\n' });
    const result = await runCli(['init', '--claude'], dir, gitEnv());
    expect(result.code).toBe(0);
    expect(result.stderr).toBe(
      'Note: git ignores .claude/settings.json and .claude/rules/offscope.md, so the other developers will not get them. Commit them with "git add --force", or change the ignore rule.\n',
    );
    expect(existsSync(join(dir, SETTINGS))).toBe(true);

    // Once tracked, a file is no longer reported as ignored.
    git(dir, ['add', '--force', SETTINGS]);
    const again = await runCli(['init', '--claude'], dir, gitEnv());
    expect(again.stderr).toBe(
      'Note: git ignores .claude/rules/offscope.md, so the other developers will not get it. Commit it with "git add --force", or change the ignore rule.\n',
    );
  });
});
