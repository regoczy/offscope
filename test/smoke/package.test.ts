// The package as a consumer gets it: `npm pack`, installed from the tarball into a fresh project,
// run through its installed binary, and loaded as a Claude Code plugin directory (the package root
// is the plugin root). dist/ is built by the global setup; packing skips the prepack build.
import { execFile } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { CliResult } from '../helpers/cli';
import { tempDir, writeFiles } from '../helpers/tmp';

const REPO = fileURLToPath(new URL('../..', import.meta.url));
const PKG = JSON.parse(readFileSync(join(REPO, 'package.json'), 'utf8')) as { version: string };

/** Every file the published package contains, and nothing else. */
const PACKAGE_FILES = [
  '.claude-plugin/icon.png',
  '.claude-plugin/plugin.json',
  'CHANGELOG.md',
  'LICENSE',
  'README.md',
  'dist/THIRD-PARTY-NOTICES.txt',
  'dist/offscope.mjs',
  'hooks/hooks.json',
  'package.json',
  'schema/offscope.v1.schema.json',
  'skills/fix/SKILL.md',
  'skills/init/SKILL.md',
  'skills/log/SKILL.md',
  'skills/view/SKILL.md',
];

/** npm's own entry script, run with this Node: no shell, also on Windows. */
function npmCli(): string {
  const bin = dirname(process.execPath);
  const candidates = [
    process.env.npm_execpath,
    join(bin, 'node_modules', 'npm', 'bin', 'npm-cli.js'),
    join(bin, '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js'),
  ];
  const found = candidates.find((c) => c?.endsWith('npm-cli.js') && existsSync(c));
  if (!found) throw new Error('npm-cli.js not found next to this Node');
  return found;
}

/** The environment without the npm_* variables of an enclosing `npm run`. */
function cleanEnv(extra: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !/^npm_/i.test(key)),
  );
  return { ...env, ...extra };
}

function run(
  file: string,
  args: string[],
  cwd: string,
  input = '',
  options: { shell?: boolean; env?: NodeJS.ProcessEnv } = {},
): Promise<CliResult> {
  return new Promise((resolve) => {
    const child = execFile(
      file,
      args,
      { cwd, env: cleanEnv(options.env), windowsHide: true, shell: options.shell ?? false },
      (error, stdout, stderr) => {
        const code = error ? (typeof error.code === 'number' ? error.code : -1) : 0;
        resolve({ code, stdout, stderr });
      },
    );
    child.stdin?.end(input);
  });
}

const npm = (args: string[], cwd: string) => run(process.execPath, [npmCli(), ...args], cwd);

let tarball = '';
let packed: string[] = [];
let project = '';
let pluginRoot = '';

/** The installed `offscope` binary: the shebang script on Linux, npm's .cmd shim on Windows. */
function offscope(args: string[], input = ''): Promise<CliResult> {
  if (process.platform === 'win32') {
    // A .cmd file only runs through cmd.exe; the arguments here are fixed words.
    const shim = `"${join(project, 'node_modules', '.bin', 'offscope.cmd')}" ${args.join(' ')}`;
    return run(shim, [], project, input, { shell: true });
  }
  return run(join(project, 'node_modules', '.bin', 'offscope'), args, project, input);
}

// The helpers' tempDir() is removed after every test; this suite's install lives for all of them.
let suite = '';
afterAll(() => {
  if (suite) rmSync(suite, { recursive: true, force: true });
});

beforeAll(async () => {
  suite = realpathSync(mkdtempSync(join(tmpdir(), 'offscope-smoke-')));
  const out = join(suite, 'pack');
  mkdirSync(out);
  const pack = await npm(['pack', '--ignore-scripts', '--json', '--pack-destination', out], REPO);
  expect(pack.code, pack.stderr).toBe(0);
  const [info] = JSON.parse(pack.stdout) as { filename: string; files: { path: string }[] }[];
  tarball = join(out, info?.filename ?? '');
  packed = (info?.files ?? []).map((f) => f.path).sort();

  project = join(suite, 'project');
  writeFiles(project, { 'package.json': '{ "name": "smoke", "private": true }\n' });
  // The package has no dependencies, so the install needs no registry.
  const install = await npm(
    ['install', '--offline', '--no-audit', '--no-fund', '--save-dev', tarball],
    project,
  );
  expect(install.code, install.stderr).toBe(0);
  pluginRoot = join(project, 'node_modules', 'offscope');
}, 120_000);

describe('the packed package', () => {
  it('contains exactly the files a consumer needs', () => {
    expect(packed).toEqual(PACKAGE_FILES);
  });

  it('installs a working offscope binary: init, add, check, resolve', async () => {
    expect((await offscope(['--version'])).stdout.trim()).toBe(PKG.version);

    expect(await offscope(['init'])).toMatchObject({ code: 0 });
    const log = readFileSync(join(project, 'TODO.yaml'), 'utf8');
    expect(log.split('\n')[0]).toMatch(/^# yaml-language-server: \$schema=https:\/\//);

    writeFiles(project, { 'src/export.ts': 'export {};\n' });
    const input = [
      'title: Export button stays enabled while an export is running',
      'type: bug',
      'severity: medium',
      'area: web',
      'files: [src/export.ts]',
      'finding: A second click starts a parallel export.',
      'trigger: The next change to the export flow.',
      '',
    ].join('\n');
    expect(await offscope(['add'], input)).toMatchObject({ code: 0, stdout: 'TODO-1\n' });
    expect(await offscope(['check', '--strict'])).toMatchObject({ code: 0 });
    expect((await offscope(['list'])).stdout).toContain('Export button stays enabled');

    expect(await offscope(['resolve', 'TODO-1'])).toMatchObject({ code: 0 });
    const check = await offscope(['check']);
    expect(check).toMatchObject({ code: 0 });
    expect(check.stdout).toContain('0 open');
  });

  it('ships the JSON Schema that the modeline names', () => {
    const schema = JSON.parse(
      readFileSync(join(pluginRoot, 'schema', 'offscope.v1.schema.json'), 'utf8'),
    ) as { $id: string };
    const log = readFileSync(join(project, 'TODO.yaml'), 'utf8');
    expect(log.split('\n')[0]).toBe(`# yaml-language-server: $schema=${schema.$id}`);
  });
});

describe('the installed package as a plugin directory', () => {
  interface Hook {
    command: string;
    args: string[];
  }

  function hooks(): Record<string, Hook[]> {
    const config = JSON.parse(readFileSync(join(pluginRoot, 'hooks', 'hooks.json'), 'utf8')) as {
      hooks: Record<string, { hooks: Hook[] }[]>;
    };
    return Object.fromEntries(
      Object.entries(config.hooks).map(([event, groups]) => [
        event,
        groups.flatMap((g) => g.hooks),
      ]),
    );
  }

  /** Runs a hook as Claude Code does: `${CLAUDE_PLUGIN_ROOT}` substituted, exec form, no shell. */
  function runHook(hook: Hook, input: unknown, tmp: string): Promise<CliResult> {
    const args = hook.args.map((a) => a.replaceAll('${CLAUDE_PLUGIN_ROOT}', pluginRoot));
    return run(hook.command, args, project, JSON.stringify(input), {
      env: { TMPDIR: tmp, TEMP: tmp, TMP: tmp },
    });
  }

  it('has a manifest of this version and skills that run the bundled CLI', () => {
    const manifest = JSON.parse(
      readFileSync(join(pluginRoot, '.claude-plugin', 'plugin.json'), 'utf8'),
    ) as { name: string; version: string };
    expect(manifest).toMatchObject({ name: 'offscope', version: PKG.version });
    for (const skill of ['log', 'fix', 'init', 'view']) {
      expect(existsSync(join(pluginRoot, 'skills', skill, 'SKILL.md'))).toBe(true);
    }
    const log = readFileSync(join(pluginRoot, 'skills', 'log', 'SKILL.md'), 'utf8');
    expect(log).toContain('${CLAUDE_PLUGIN_ROOT}/dist/offscope.mjs');
    for (const hook of Object.values(hooks()).flat()) {
      const script = hook.args[0]?.replace('${CLAUDE_PLUGIN_ROOT}', pluginRoot) ?? '';
      expect(existsSync(script), script).toBe(true);
    }
  });

  it('runs its hooks from the installed copy: session start and an invalid edit', async () => {
    const tmp = tempDir();
    const { SessionStart: [start] = [], PostToolUse: [post] = [] } = hooks();
    expect(start && post).toBeTruthy();
    if (!start || !post) return;

    const session = await runHook(
      start,
      { session_id: 's1', cwd: project, hook_event_name: 'SessionStart', source: 'startup' },
      tmp,
    );
    expect(session.code).toBe(0);
    expect(session.stdout).toContain('offscope');
    expect(session.stdout).toContain(
      `node '${pluginRoot.replaceAll('\\', '/')}/dist/offscope.mjs'`,
    );

    const file = join(project, 'TODO.yaml');
    writeFileSync(file, readFileSync(file, 'utf8').replace('next_id: 2', 'next_id: x'));
    const edited = await runHook(
      post,
      {
        session_id: 's1',
        cwd: project,
        hook_event_name: 'PostToolUse',
        tool_name: 'Edit',
        tool_input: { file_path: file },
      },
      tmp,
    );
    expect(edited.code).toBe(2);
    expect(edited.stderr).toContain('next_id');
  });
});
