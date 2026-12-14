// A replace of the log that fails (TODO-4): `add` and `resolve` exit 2, the log keeps its bytes and
// no temporary file is left. Windows refuses to rename over a read-only file; on POSIX the
// directory is made read-only instead (root ignores that, so the test is skipped there).
import { chmodSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { emptyLog } from '../../src/core/template';
import { addEntry } from '../../src/write/add';
import { runCli } from '../helpers/cli';
import { tempDir, writeFiles } from '../helpers/tmp';

const WINDOWS = process.platform === 'win32';
const ROOT = !WINDOWS && process.getuid?.() === 0;

const FIELDS = {
  title: 'Export button stays enabled',
  type: 'bug',
  status: 'open',
  severity: 'low',
  area: 'web',
  files: [],
  finding: 'A second click starts a parallel export.',
  trigger: 'The next change to the export flow.',
};
const INPUT =
  'title: Another finding\ntype: bug\nseverity: low\narea: web\nfiles: []\nfinding: F.\ntrigger: T.\n';

/** Runs `args` while the log cannot be replaced; returns the result and the files afterwards. */
async function withReadOnlyLog(args: string[], input?: string) {
  const dir = tempDir();
  const log = addEntry(emptyLog(), FIELDS, '2026-12-01').text;
  writeFiles(dir, { 'TODO.yaml': log });
  const target = WINDOWS ? join(dir, 'TODO.yaml') : dir;
  chmodSync(target, WINDOWS ? 0o444 : 0o555);
  try {
    const result = await runCli(args, dir, {}, input);
    return {
      result,
      log,
      after: readFileSync(join(dir, 'TODO.yaml'), 'utf8'),
      files: readdirSync(dir),
    };
  } finally {
    chmodSync(target, WINDOWS ? 0o644 : 0o755);
  }
}

describe.skipIf(ROOT)('a replace of the log that fails', () => {
  it('add: exit 2, the log unchanged, no temporary file', async () => {
    const { result, log, after, files } = await withReadOnlyLog(['add'], INPUT);
    expect(result.code).toBe(2);
    expect(result.stderr).toBe(
      'offscope: cannot write TODO.yaml: permission denied; it is unchanged.\n',
    );
    expect(after).toBe(log);
    expect(files).toEqual(['TODO.yaml']);
  });

  it('resolve: exit 2, the log unchanged, no temporary file', async () => {
    const { result, log, after, files } = await withReadOnlyLog(['resolve', 'TODO-1']);
    expect(result.code).toBe(2);
    expect(result.stderr).toContain('cannot write TODO.yaml: permission denied; it is unchanged.');
    expect(after).toBe(log);
    expect(files).toEqual(['TODO.yaml']);
  });
});
