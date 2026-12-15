// `offscope hook`, driven like Claude Code drives it: the documented hook input as JSON on stdin.
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CLI, runCli } from '../helpers/cli';
import type { CliResult } from '../helpers/cli';
import { commitAll, gitEnv, initRepo } from '../helpers/git';
import { tempDir, writeFiles } from '../helpers/tmp';

const LOG = `# Out-of-scope findings log, managed by offscope.
version: 1
next_id: 5
todos:
  - id: TODO-1
    title: Export button stays enabled
    type: bug
    status: open
    severity: medium
    area: web
    files:
      - src/export
    finding: A second click starts a parallel export.
    trigger: The next change to the export flow.
    logged: 2026-12-01
  - id: TODO-2
    title: Retry policy is duplicated
    type: improvement
    status: blocked
    blocked_by:
      - TODO-1
    blocked_reason: Both clients are rewritten with the export fix.
    severity: low
    area: api
    files:
      - src/export/button.ts
    finding: The same constants are defined twice.
    trigger: When either client is touched.
    logged: 2026-12-02
  - id: TODO-3
    title: Legacy client stays
    type: improvement
    status: wontfix
    resolution: It is removed next year anyway.
    severity: low
    area: api
    files:
      - src/legacy.ts
    finding: The legacy client has no retries.
    trigger: If its removal is postponed.
    logged: 2026-12-03
`;

interface Setup {
  dir: string;
  env: NodeJS.ProcessEnv;
}

/** A project directory and an environment whose temp directory (the notice records) is private. */
function setup(files: Record<string, string> = { 'TODO.yaml': LOG }): Setup {
  const dir = tempDir();
  writeFiles(dir, {
    'src/export/button.ts': 'export {};\n',
    'src/legacy.ts': '',
    'src/other.ts': '',
    ...files,
  });
  const tmp = tempDir();
  return { dir, env: { TMPDIR: tmp, TEMP: tmp, TMP: tmp } };
}

function sessionStart(cwd: string, source = 'startup', session = 'session-1') {
  return {
    session_id: session,
    transcript_path: join(cwd, 'transcript.jsonl'),
    cwd,
    hook_event_name: 'SessionStart',
    source,
    model: 'claude-opus-5-5',
  };
}

function edit(cwd: string, file: string, tool = 'Edit', session = 'session-1') {
  const path = join(cwd, file);
  return {
    session_id: session,
    transcript_path: join(cwd, 'transcript.jsonl'),
    cwd,
    permission_mode: 'default',
    hook_event_name: 'PostToolUse',
    tool_name: tool,
    tool_input:
      tool === 'NotebookEdit'
        ? { notebook_path: path, new_source: 'x' }
        : { file_path: path, old_string: 'a', new_string: 'b' },
    tool_response: { filePath: path, success: true },
    tool_use_id: 'toolu_01',
  };
}

function hook(s: Setup, input: unknown, cwd = s.dir, env: NodeJS.ProcessEnv = {}) {
  const text = typeof input === 'string' ? input : JSON.stringify(input);
  return runCli(['hook'], cwd, { ...s.env, ...env }, text);
}

function context(result: CliResult): string {
  expect(result.code).toBe(0);
  expect(result.stderr).toBe('');
  const output = JSON.parse(result.stdout) as {
    hookSpecificOutput: { hookEventName: string; additionalContext: string };
  };
  expect(output.hookSpecificOutput.hookEventName).toBe('PostToolUse');
  return output.hookSpecificOutput.additionalContext;
}

function silent(result: CliResult) {
  expect(result).toEqual({ code: 0, stdout: '', stderr: '' });
}

describe('offscope hook: SessionStart', () => {
  it('names the log, its counts and the command that runs the CLI', async () => {
    const s = setup();
    const result = await hook(s, sessionStart(s.dir));
    expect(result.code).toBe(0);
    expect(result.stderr).toBe('');
    const lines = result.stdout.trimEnd().split('\n');
    expect(lines.length).toBeLessThanOrEqual(5);
    expect(lines[0]).toBe(
      'This repository logs out-of-scope findings with offscope. TODO.yaml: 2 open (1 blocked), 1 wontfix.',
    );
    expect(result.stdout).toContain('offscope:log skill');
    expect(lines.at(-1)).toBe(`Run offscope as: node '${CLI.replace(/\\/g, '/')}' <command>`);
  });

  it("adds a line when the project's offscope dependency has another version", async () => {
    const own = (JSON.parse(readFileSync('package.json', 'utf8')) as { version: string }).version;
    const pkg = (version: string) => JSON.stringify({ name: 'offscope', version });
    const other = setup({ 'TODO.yaml': LOG, 'node_modules/offscope/package.json': pkg('0.0.1') });
    const lines = (await hook(other, sessionStart(other.dir))).stdout.trimEnd().split('\n');
    expect(lines).toHaveLength(5);
    expect(lines[4]).toContain(
      `This command runs offscope ${own}, but the project depends on offscope 0.0.1 ("node_modules/offscope")`,
    );
    const same = setup({ 'TODO.yaml': LOG, 'node_modules/offscope/package.json': pkg(own) });
    expect((await hook(same, sessionStart(same.dir))).stdout.trimEnd().split('\n')).toHaveLength(4);
  });

  it('finds the log from a subdirectory and names it relative to the session', async () => {
    const s = setup();
    const result = await hook(s, sessionStart(join(s.dir, 'src', 'export')));
    expect(result.stdout).toContain('logs out-of-scope findings with offscope. ../../TODO.yaml: ');
  });

  it('says that the log has errors', async () => {
    const s = setup({ 'TODO.yaml': LOG.replace('type: bug', 'type: defect') });
    const result = await hook(s, sessionStart(s.dir));
    expect(result.stdout).toContain('TODO.yaml has 1 error now; run "offscope check"');
  });

  it('is silent without a log, with a foreign TODO.yaml and with a case variant', async () => {
    const none = setup({});
    silent(await hook(none, sessionStart(none.dir)));
    const foreign = setup({ 'TODO.yaml': 'tasks:\n  - buy milk\n' });
    silent(await hook(foreign, sessionStart(foreign.dir)));
    const old = setup({ 'TODO.yaml': '# Next unused id: TODO-3\ntodos:\n  - id: TODO-1\n' });
    silent(await hook(old, sessionStart(old.dir)));
    const variant = setup({ 'todo.yaml': LOG });
    silent(await hook(variant, sessionStart(variant.dir)));
  });
});

describe('offscope hook: PostToolUse on the log file', () => {
  it('is silent after a valid edit', async () => {
    const s = setup();
    silent(await hook(s, edit(s.dir, 'TODO.yaml')));
    silent(await hook(s, edit(s.dir, 'TODO.yaml', 'Write')));
  });

  it('reports errors to Claude with exit 2', async () => {
    const s = setup({ 'TODO.yaml': LOG.replace('status: open', 'status: done') });
    const result = await hook(s, edit(s.dir, 'TODO.yaml'));
    expect(result.code).toBe(2);
    expect(result.stdout).toBe('');
    expect(result.stderr).toContain('TODO.yaml:8: error TODO-1: status is "done"');
    expect(result.stderr).toContain('[entry-invalid-field]');
    expect(result.stderr).toContain('TODO.yaml has 1 error after this edit. Fix it now;');
  });

  it('reports a log in a subdirectory relative to the session', async () => {
    const s = setup({ 'pkg/TODO.yaml': LOG.replace('next_id: 5', 'next_id: 2') });
    const result = await hook(s, edit(s.dir, 'pkg/TODO.yaml'));
    expect(result.code).toBe(2);
    expect(result.stderr).toContain('pkg/TODO.yaml:3: error: next_id is 2');
  });

  it('runs the git baseline: an id reused by hand is an error', async () => {
    const s = setup();
    initRepo(s.dir);
    commitAll(s.dir, 'log');
    // TODO-4 was issued (next_id 5) but is not in the committed file: adding it by hand reuses it.
    const reused = LOG.replace(
      'todos:\n',
      'todos:\n  - id: TODO-4\n    title: t\n    type: bug\n    status: open\n    severity: low\n    area: a\n    files: []\n    finding: f\n    trigger: t\n    logged: 2026-12-04\n',
    );
    writeFileSync(join(s.dir, 'TODO.yaml'), reused);
    const result = await hook(s, edit(s.dir, 'TODO.yaml'), s.dir, gitEnv());
    expect(result.code).toBe(2);
    expect(result.stderr).toContain('[baseline-id-reused]');
  });

  it('is silent for a foreign TODO.yaml', async () => {
    const s = setup({ 'TODO.yaml': 'tasks: [\n' });
    silent(await hook(s, edit(s.dir, 'TODO.yaml')));
  });

  it('checks the log when the tool names it in another letter case', async () => {
    const s = setup({ 'TODO.yaml': LOG.replace('status: open', 'status: done') });
    const variant = edit(s.dir, 'todo.yaml');
    if (!existsSync(variant.tool_input.file_path ?? '')) return; // a case-sensitive file system
    const result = await hook(s, variant);
    expect(result.code).toBe(2);
    expect(result.stderr).toContain('[entry-invalid-field]');
  });

  it('stays silent for a file really named todo.yaml', async () => {
    const s = setup({ 'todo.yaml': LOG.replace('status: open', 'status: done') });
    silent(await hook(s, edit(s.dir, 'todo.yaml')));
  });

  it('reports an edit that removed both marker keys, or emptied the log, when HEAD had them', async () => {
    const s = setup();
    initRepo(s.dir);
    commitAll(s.dir, 'log');
    const unmarked = LOG.replace('version: 1\n', '').replace('next_id: 5\n', '');
    for (const text of [unmarked, '']) {
      writeFileSync(join(s.dir, 'TODO.yaml'), text);
      const result = await hook(s, edit(s.dir, 'TODO.yaml', 'Write'), s.dir, gitEnv());
      expect(result.code).toBe(2);
      expect(result.stderr).toContain('after this edit');
    }
  });

  it('stays silent for an unmarked TODO.yaml whose HEAD version was unmarked too', async () => {
    const s = setup({ 'TODO.yaml': 'tasks:\n  - buy milk\n' });
    initRepo(s.dir);
    commitAll(s.dir, 'list');
    writeFileSync(join(s.dir, 'TODO.yaml'), '');
    silent(await hook(s, edit(s.dir, 'TODO.yaml', 'Write'), s.dir, gitEnv()));
  });

  it('names at most 20 errors, then how many more', async () => {
    const entries = Array.from(
      { length: 30 },
      (_, i) =>
        `  - id: TODO-${i + 1}\n    title: t\n    type: defect\n    status: open\n    severity: low\n    area: a\n    files: []\n    finding: f\n    trigger: t\n    logged: 2026-12-01\n`,
    );
    const s = setup({ 'TODO.yaml': `version: 1\nnext_id: 31\ntodos:\n${entries.join('')}` });
    const result = await hook(s, edit(s.dir, 'TODO.yaml'));
    expect(result.code).toBe(2);
    const lines = result.stderr.trimEnd().split('\n');
    expect(lines.filter((l) => l.includes(': error '))).toHaveLength(20);
    expect(result.stderr).toContain('... and 10 more; "offscope check" lists them all.');
    expect(lines.at(-1)).toContain('TODO.yaml has 30 errors after this edit.');
  });
});

describe('offscope hook: PostToolUse on other files', () => {
  it('names the open and blocked entries of an edited file once per session', async () => {
    const s = setup();
    const first = context(await hook(s, edit(s.dir, 'src/export/button.ts')));
    expect(first).toBe(
      [
        'offscope: "src/export/button.ts" is named by 2 open entries of TODO.yaml:',
        '- TODO-1 (open): "Export button stays enabled"',
        '- TODO-2 (blocked by TODO-1): "Retry policy is duplicated"',
        'If your change fixes one of them, run "offscope resolve <id>" in the same change; "offscope render --format md --id <id>" shows an entry in full. If they are outside your task, leave them.',
      ].join('\n'),
    );
    silent(await hook(s, edit(s.dir, 'src/export/button.ts', 'Write')));
    // A file under the same directory entry: TODO-1 was named already.
    silent(await hook(s, edit(s.dir, 'src/export/other.ts')));
    // Another session is told again.
    const other = context(await hook(s, edit(s.dir, 'src/export/button.ts', 'Edit', 'session-2')));
    expect(other).toContain('2 open entries');
  });

  it('names an entry again after compact or clear', async () => {
    const s = setup();
    context(await hook(s, edit(s.dir, 'src/export/button.ts')));
    silent(await hook(s, edit(s.dir, 'src/export/button.ts')));
    await hook(s, sessionStart(s.dir, 'resume'));
    silent(await hook(s, edit(s.dir, 'src/export/button.ts')));
    await hook(s, sessionStart(s.dir, 'compact'));
    context(await hook(s, edit(s.dir, 'src/export/button.ts')));
    await hook(s, sessionStart(s.dir, 'clear'));
    context(await hook(s, edit(s.dir, 'src/export/button.ts')));
  });

  it('keeps the notice record outside the repository', async () => {
    const s = setup();
    context(await hook(s, edit(s.dir, 'src/export/button.ts')));
    const tmp = s.env.TMP ?? '';
    const user = readdirSync(tmp).find((n) => n.startsWith('offscope-')) ?? '';
    const records = readdirSync(join(tmp, user, 'hook'));
    expect(records).toHaveLength(1);
    expect(readdirSync(s.dir).sort()).toEqual(['TODO.yaml', 'src']);
  });

  it('works for NotebookEdit and for a relative path', async () => {
    const s = setup();
    context(await hook(s, edit(s.dir, 'src/export/n.ipynb', 'NotebookEdit')));
    const relative = { ...edit(s.dir, 'x'), tool_input: { file_path: 'src/export/button.ts' } };
    context(await hook(s, relative));
  });

  it('is silent for wontfix entries, unrelated files and files outside the root', async () => {
    const s = setup();
    silent(await hook(s, edit(s.dir, 'src/legacy.ts')));
    silent(await hook(s, edit(s.dir, 'src/other.ts')));
    const outside = tempDir();
    silent(await hook(s, edit(outside, 'src/export/button.ts')));
  });

  it('is silent when the log has errors or is foreign', async () => {
    const broken = setup({ 'TODO.yaml': LOG.replace('type: bug', 'type: defect') });
    silent(await hook(broken, edit(broken.dir, 'src/export/button.ts')));
    const foreign = setup({ 'TODO.yaml': 'todos:\n  - files: [src/export]\n' });
    silent(await hook(foreign, edit(foreign.dir, 'src/export/button.ts')));
  });

  it('tells the main conversation and each subagent once each', async () => {
    const s = setup();
    const agent = (id: string) => ({
      ...edit(s.dir, 'src/export/button.ts'),
      agent_id: id,
      agent_type: 'general-purpose',
    });
    context(await hook(s, agent('agent-a')));
    silent(await hook(s, agent('agent-a')));
    context(await hook(s, edit(s.dir, 'src/export/button.ts')));
    silent(await hook(s, edit(s.dir, 'src/export/button.ts')));
    context(await hook(s, agent('agent-b')));
  });

  it('names at most 20 entries, then how many more', async () => {
    const entries = Array.from(
      { length: 25 },
      (_, i) =>
        `  - id: TODO-${i + 1}\n    title: Entry ${i + 1}\n    type: bug\n    status: open\n    severity: low\n    area: a\n    files:\n      - src/export\n    finding: f\n    trigger: t\n    logged: 2026-12-01\n`,
    );
    const s = setup({ 'TODO.yaml': `version: 1\nnext_id: 26\ntodos:\n${entries.join('')}` });
    const notice = context(await hook(s, edit(s.dir, 'src/export/button.ts')));
    expect(notice).toContain('is named by 25 open entries');
    expect(notice).toContain('- TODO-20 (open)');
    expect(notice).not.toContain('TODO-21');
    expect(notice).toContain('- ... and 5 more; "offscope related <path>" lists them all.');
  });

  it('still names entries without a session id, every time', async () => {
    const s = setup();
    const input: Partial<ReturnType<typeof edit>> = edit(s.dir, 'src/export/button.ts');
    delete input.session_id;
    context(await hook(s, input));
    context(await hook(s, input));
  });
});

describe('offscope hook: input it does not act on', () => {
  it('exits 0 silently', async () => {
    const s = setup();
    const inputs: unknown[] = [
      '',
      'not json',
      '[]',
      '{"hook_event_name": "PostToolUse"}',
      { ...edit(s.dir, 'src/export/button.ts'), tool_name: 'Bash' },
      { ...edit(s.dir, 'src/export/button.ts'), tool_input: null },
      { ...edit(s.dir, 'src/export/button.ts'), hook_event_name: 'Stop' },
      { ...sessionStart(s.dir), cwd: 'relative/dir' },
    ];
    for (const input of inputs) silent(await hook(s, input));
  });

  it('exits 0 silently when input is not UTF-8', async () => {
    const s = setup();
    const result = await runCli(['hook'], s.dir, s.env, new Uint8Array([0x7b, 0xff, 0x7d]));
    silent(result);
  });
});
