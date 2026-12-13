// Runs vitest from the real spelling of the working directory. On Windows a working directory
// spelled with a lower-case drive letter (`c:\...`, common in shells started by editors) makes
// vitest load modules twice under differently cased paths, and every test file fails before a
// single test runs. Both the directory and the path of vitest itself need the real spelling.
// Arguments are passed on to `vitest run`.
import { spawnSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
const vitest = realpathSync.native(
  join(dirname(require.resolve('vitest/package.json')), 'vitest.mjs'),
);
const result = spawnSync(process.execPath, [vitest, 'run', ...process.argv.slice(2)], {
  cwd: realpathSync.native(process.cwd()),
  stdio: 'inherit',
});
process.exit(result.status ?? 1);
