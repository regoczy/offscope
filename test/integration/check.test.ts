import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { emptyLog } from '../../src/core/template';
import { CLI, runCli } from '../helpers/cli';
import { tempDir, writeFiles } from '../helpers/tmp';

const ENTRY = (id: string, extra = '') => `  - id: ${id}
    title: Something is off
    type: bug
    status: open
    severity: low
    area: web
    files:
      - src/a.ts
    finding: It is off.
    trigger: When touched.
${extra}    logged: 2026-12-01
`;

const LOG = (entries: string[], nextId = 10) =>
  `version: 1\nnext_id: ${nextId}\ntodos:\n${entries.join('')}`;

function repo(files: Record<string, string>): string {
  const dir = tempDir();
  // A .git directory marks the root for discovery; it is not a real repository.
  mkdirSync(join(dir, '.git'));
  writeFiles(dir, { 'src/a.ts': '', ...files });
  return dir;
}

describe('offscope check', () => {
  it('reports a valid log on stdout', async () => {
    const dir = repo({ 'TODO.yaml': LOG([ENTRY('TODO-1'), ENTRY('TODO-2')]) });
    const result = await runCli(['check'], dir);
    expect(result).toEqual({
      code: 0,
      stdout: 'TODO.yaml: ok - 2 open, 0 wontfix.\n',
      stderr: '',
    });
  });

  it('reports errors on stderr with location, subject, code and remedy', async () => {
    const dir = repo({
      'TODO.yaml': `version: 1
next_id: 14
todos:
  - id: TODO-12
    title: Something is off
    type: bug
    status: blocked
    blocked_by: [TODO-9]
    blocked_reason: Waits.
    severity: low
    area: web
    files:
      - src/a.ts
    finding: It is off.
    trigger: When touched.
    priority: high
    logged: 2026-12-01
`,
    });
    const result = await runCli(['check'], dir);
    expect(result.code).toBe(1);
    expect(result.stdout).toBe('');
    expect(result.stderr).toBe(
      [
        'TODO.yaml:8: error TODO-12: blocked_by references TODO-9, which no longer exists - that blocker was resolved. [blocked-by-resolved]',
        '  Remove the reference, and set TODO-12 back to "open" once no blockers remain.',
        'TODO.yaml:16: error TODO-12: unknown field "priority". [entry-unknown-field]',
        '  Remove it, or move its content into "notes". The fields are: id, title, type, status, blocked_by, blocked_reason, resolution, severity, area, files, finding, trigger, notes, logged.',
        'TODO.yaml: 2 errors.',
        '',
      ].join('\n'),
    );
  });

  it('passes with warnings, and fails on them with --strict', async () => {
    const dir = repo({ 'TODO.yaml': LOG([ENTRY('TODO-1').replace('src/a.ts', 'src/gone.ts')]) });
    const lenient = await runCli(['check'], dir);
    expect(lenient.code).toBe(0);
    expect(lenient.stdout).toBe('TODO.yaml: ok with 1 warning - 1 open, 0 wontfix.\n');
    expect(lenient.stderr).toContain('warning TODO-1: the path "src/gone.ts" does not exist');

    const strict = await runCli(['check', '--strict'], dir);
    expect(strict.code).toBe(1);
    expect(strict.stderr).toContain('TODO.yaml: 1 warning (warnings fail because of --strict).');
  });

  it('checks path existence with exact case', async () => {
    const dir = repo({ 'TODO.yaml': LOG([ENTRY('TODO-1').replace('src/a.ts', 'SRC/A.ts')]) });
    const result = await runCli(['check', '--strict'], dir);
    expect(result.code).toBe(1);
    expect(result.stderr).toContain('[path-missing]');
  });

  it('prints JSON with --json', async () => {
    const dir = repo({
      'TODO.yaml': LOG([ENTRY('TODO-1'), ENTRY('TODO-1')]),
    });
    const result = await runCli(['check', '--json'], dir);
    expect(result.code).toBe(1);
    expect(result.stderr).toBe('');
    expect(JSON.parse(result.stdout)).toEqual({
      file: 'TODO.yaml',
      ok: false,
      strict: false,
      errors: 1,
      warnings: 0,
      entries: { total: 2, open: 2, blocked: 0, wontfix: 0 },
      baseline: { ref: 'HEAD', commit: null, checked: false, reason: 'not inside a git work tree' },
      diagnostics: [
        {
          code: 'id-duplicate',
          severity: 'error',
          entry: 'TODO-1',
          index: 1,
          line: 15,
          message: 'the id is used twice: by todos[0] (line 4) and by todos[1].',
          remedy:
            'Give one of them a fresh id from next_id and increase next_id by one. If two branches added entries in parallel, renumber the one that was merged second.',
        },
      ],
    });
  });

  it('writes ASCII-only JSON, with other characters as escapes', async () => {
    const dir = repo({});
    const sub = join(dir, `caf${String.fromCodePoint(0xe9)}`);
    mkdirSync(sub);
    writeFileSync(join(sub, 'TODO.yaml'), LOG([ENTRY('TODO-1')]));
    const nested = await runCli(['--file', join(sub, 'TODO.yaml'), 'check', '--json'], dir);
    expect(nested.stdout).toMatch(/^[\n\x20-\x7e]*$/);
    expect(nested.stdout).toContain('"file": "caf\\u00e9/TODO.yaml"');
    expect((JSON.parse(nested.stdout) as { file: string }).file).toBe(
      `caf${String.fromCodePoint(0xe9)}/TODO.yaml`,
    );
  });

  it('reports entries as null in JSON when the file is not a log', async () => {
    const dir = repo({ 'TODO.yaml': 'todos: [\n' });
    const result = await runCli(['check', '--json', '--no-git'], dir);
    const json = JSON.parse(result.stdout) as Record<string, unknown>;
    expect(result.code).toBe(1);
    expect(json.entries).toBeNull();
    expect(json.baseline).toEqual({
      ref: null,
      commit: null,
      checked: false,
      reason: 'disabled with --no-git',
    });
  });

  it('accepts CRLF line endings', async () => {
    const dir = repo({ 'TODO.yaml': LOG([ENTRY('TODO-1')]).replace(/\n/g, '\r\n') });
    expect((await runCli(['check', '--strict'], dir)).code).toBe(0);
  });

  describe('log file discovery', () => {
    it('finds the log in a parent directory', async () => {
      const dir = repo({ 'TODO.yaml': emptyLog(), 'src/deep/x.ts': '' });
      const result = await runCli(['check'], join(dir, 'src', 'deep'));
      expect(result.code).toBe(0);
      expect(result.stdout).toBe('../../TODO.yaml: ok - 0 open, 0 wontfix.\n');
    });

    it('stops at the directory that contains .git', async () => {
      const outer = tempDir();
      writeFileSync(join(outer, 'TODO.yaml'), emptyLog());
      const inner = join(outer, 'project');
      mkdirSync(join(inner, '.git'), { recursive: true });
      const result = await runCli(['check'], inner);
      expect(result.code).toBe(2);
      expect(result.stderr).toContain('no TODO.yaml found');
      expect(result.stderr).toContain('offscope init');
    });

    it('treats a .git file (worktree, submodule) as the root too', async () => {
      const outer = tempDir();
      writeFileSync(join(outer, 'TODO.yaml'), emptyLog());
      const inner = join(outer, 'worktree');
      mkdirSync(inner);
      writeFileSync(join(inner, '.git'), 'gitdir: elsewhere\n');
      expect((await runCli(['check'], inner)).code).toBe(2);
    });

    it('does not take a differently cased file name', async () => {
      const dir = repo({ 'todo.yaml': emptyLog() });
      expect((await runCli(['check'], dir)).code).toBe(2);
    });

    it('uses --file instead', async () => {
      const dir = repo({ 'logs/findings.yaml': emptyLog() });
      const result = await runCli(['check', '--file', 'logs/findings.yaml'], dir);
      expect(result.code).toBe(0);
      expect(result.stdout).toContain('logs/findings.yaml: ok');
    });

    it('accepts --file before the command', async () => {
      const dir = repo({ 'logs/findings.yaml': emptyLog() });
      expect((await runCli(['--file', 'logs/findings.yaml', 'check'], dir)).code).toBe(0);
    });

    it('resolves files paths against the directory of the log file', async () => {
      const dir = repo({
        'pkg/TODO.yaml': LOG([ENTRY('TODO-1').replace('src/a.ts', 'lib.ts')]),
        'pkg/lib.ts': '',
      });
      expect((await runCli(['check', '--strict', '--file', 'pkg/TODO.yaml'], dir)).code).toBe(0);
    });
  });

  describe('failures never show a stack trace', () => {
    const inputs: [string, string][] = [
      ['invalid YAML', 'todos: [\n'],
      ['binary garbage', '\u0000\u0001\u0002ÿ'],
      ['a deeply nested document', `${'['.repeat(5000)}${']'.repeat(5000)}\n`],
      ['a list root', '- 1\n'],
      ['a newer version', 'version: 99\n'],
    ];
    it.each(inputs)('%s', async (_, content) => {
      const dir = repo({ 'TODO.yaml': content });
      const result = await runCli(['check'], dir);
      expect(result.code).toBe(1);
      expect(result.stderr).not.toMatch(/\n\s+at /);
      expect(result.stderr).toMatch(/\[[a-z-]+\]\n/);
    });

    it('a missing --file', async () => {
      const result = await runCli(['check', '--file', 'nope.yaml'], tempDir());
      expect(result).toEqual({
        code: 2,
        stdout: '',
        stderr: 'offscope: cannot read nope.yaml: no such file\n',
      });
    });

    it('a directory as --file', async () => {
      const dir = tempDir();
      mkdirSync(join(dir, 'TODO.yaml'));
      const result = await runCli(['check', '--file', 'TODO.yaml'], dir);
      expect(result.code).toBe(2);
      expect(result.stderr).toBe('offscope: cannot read TODO.yaml: it is a directory\n');
    });
  });
});

describe('the command line', () => {
  it('prints the version', async () => {
    const result = await runCli(['--version'], tempDir());
    expect(result.code).toBe(0);
    expect(result.stdout).toMatch(/^\d+\.\d+\.\d+\S*\n$/);
  });

  it('prints help', async () => {
    const result = await runCli(['--help'], tempDir());
    expect(result.code).toBe(0);
    expect(result.stdout).toContain('Usage: offscope <command> [options]');
    expect(result.stdout).toContain('check');
    expect(result.stdout).toContain('init');
  });

  it('prints command help', async () => {
    const result = await runCli(['check', '--help'], tempDir());
    expect(result.code).toBe(0);
    expect(result.stdout).toContain('--strict');
  });

  it('shows usage on stderr with exit 2 when no command is given', async () => {
    const result = await runCli([], tempDir());
    expect(result.code).toBe(2);
    expect(result.stderr).toContain('Usage: offscope <command>');
  });

  it.each([
    [['frob'], 'unknown command "frob"'],
    [['check', '--bogus'], "Unknown option '--bogus'."],
    [['check', '--base'], "Option '--base <value>' argument missing."],
    [['check', 'extra'], 'check takes no arguments'],
    [['check', '--base', 'HEAD', '--no-git'], '--base and --no-git cannot be used together.'],
    [['toString'], 'unknown command "toString"'],
  ])('rejects %j', async (args, message) => {
    const result = await runCli(args, tempDir());
    expect(result.code).toBe(2);
    expect(result.stderr).toContain(message);
    expect(result.stderr.split('\n')).toHaveLength(2);
  });
});

/** Whether this file system ignores case (Windows, macOS by default). */
function caseInsensitive(dir: string): boolean {
  writeFileSync(join(dir, 'probe-CASE'), '');
  return existsSync(join(dir, 'probe-case'));
}

describe('offscope check (R1 regressions)', () => {
  it('reports a file that is not UTF-8 with its line (F1)', async () => {
    const dir = repo({});
    const text = Buffer.from(LOG([ENTRY('TODO-1')]));
    const at = text.indexOf('title: Something') + 'title: Some'.length;
    text[at] = 0xe9;
    writeFileSync(join(dir, 'TODO.yaml'), text);
    const result = await runCli(['check'], dir);
    expect(result.code).toBe(1);
    expect(result.stderr).toContain('TODO.yaml:5: error: the file is not valid UTF-8');
    expect(result.stderr).toContain('[encoding-invalid]');
  });

  it('names a UTF-16 file as such (F1)', async () => {
    const dir = repo({});
    const utf16 = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(emptyLog(), 'utf16le')]);
    writeFileSync(join(dir, 'TODO.yaml'), utf16);
    const result = await runCli(['check'], dir);
    expect(result.code).toBe(1);
    expect(result.stderr).toContain('the file is UTF-16');
  });

  it('names a differently cased log file instead of sending the user to init (F21)', async () => {
    const dir = repo({ 'todo.yaml': emptyLog() });
    const result = await runCli(['check'], dir);
    expect(result.code).toBe(2);
    expect(result.stderr).toBe(
      'offscope: found todo.yaml, but the log must be named TODO.yaml (exact case); rename it.\n',
    );
    if (caseInsensitive(dir)) {
      const init = await runCli(['init'], dir);
      expect(init.code).toBe(1);
      expect(init.stderr).toContain('(as todo.yaml; the log must be named TODO.yaml in exact case');
    }
  });

  it('stops quietly when the reader of its output goes away (F12)', async () => {
    const entries = Array.from({ length: 3000 }, (_, i) =>
      ENTRY(`TODO-${i + 1}`, '    priority: high\n'),
    );
    const dir = repo({ 'TODO.yaml': LOG(entries, 3001) });
    const child = spawn(process.execPath, [CLI, 'check', '--json'], {
      cwd: dir,
      windowsHide: true,
    });
    let stderr = '';
    child.stderr.on('data', (chunk: Buffer) => (stderr += chunk.toString()));
    child.stdout.once('data', () => child.stdout.destroy());
    const code = await new Promise<number | null>((done) => child.on('close', done));
    expect(stderr).toBe('');
    expect(code).toBe(1);
  });
});
