// Bundles the CLI into dist/offscope.mjs: one file, no runtime dependencies.
import { build } from 'esbuild';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { viewAssetsEsbuildPlugin } from './view-assets.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));

export async function buildCli() {
  const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  await build({
    absWorkingDir: root,
    entryPoints: ['src/bin.ts'],
    outfile: 'dist/offscope.mjs',
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node22',
    // yaml ships CommonJS for Node; its require() calls of built-ins need a real require.
    banner: {
      js: "#!/usr/bin/env node\nimport { createRequire as __offscopeRequire } from 'node:module';\nconst require = __offscopeRequire(import.meta.url);",
    },
    define: { OFFSCOPE_VERSION: JSON.stringify(version) },
    // The HTML view's browser script and CSS, as the virtual module 'offscope:view-assets'.
    plugins: [viewAssetsEsbuildPlugin()],
    legalComments: 'eof',
    logLevel: 'warning',
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await buildCli();
}
