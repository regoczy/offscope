// Bundles the CLI into dist/offscope.mjs: one file, no runtime dependencies. Next to it,
// dist/THIRD-PARTY-NOTICES.txt carries the licence of every package bundled into it (their
// licences require the notice in every copy).
import { build } from 'esbuild';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { viewAssetsEsbuildPlugin } from './view-assets.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));

export async function buildCli() {
  const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  const result = await build({
    absWorkingDir: root,
    entryPoints: ['src/bin.ts'],
    outfile: 'dist/offscope.mjs',
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node22',
    // yaml ships CommonJS for Node; its require() calls of built-ins need a real require.
    banner: {
      js: "#!/usr/bin/env node\nimport { createRequire as __offscopeRequire } from 'node:module';\nconst require = __offscopeRequire(import.meta.url);\n// Licences of the bundled packages: THIRD-PARTY-NOTICES.txt next to this file.",
    },
    define: { OFFSCOPE_VERSION: JSON.stringify(version) },
    // The HTML view's browser script and CSS, as the virtual module 'offscope:view-assets'.
    plugins: [viewAssetsEsbuildPlugin()],
    legalComments: 'eof',
    logLevel: 'warning',
    metafile: true,
  });
  writeFileSync(join(root, 'dist', 'THIRD-PARTY-NOTICES.txt'), notices(result.metafile));
}

/** The packages under node_modules that contributed bytes to the bundle, with their licences. */
function notices(metafile) {
  const output = Object.values(metafile.outputs)[0];
  const dirs = new Set();
  for (const [input, { bytesInOutput }] of Object.entries(output.inputs)) {
    if (bytesInOutput === 0 || !input.includes('node_modules/')) continue;
    dirs.add(packageDir(join(root, input)));
  }
  const sections = [...dirs]
    .map((dir) => {
      const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
      const licence = readdirSync(dir).find((name) => /^licen[cs]e(\.(md|txt))?$/i.test(name));
      if (!licence) throw new Error(`build: ${pkg.name} has no licence file to copy`);
      const text = readFileSync(join(dir, licence), 'utf8').replace(/\r\n/g, '\n').trimEnd();
      return { name: pkg.name, text: `${pkg.name} ${pkg.version} (${pkg.license})\n\n${text}\n` };
    })
    .sort((a, b) => (a.name < b.name ? -1 : 1));
  const rule = `\n${'-'.repeat(72)}\n\n`;
  return (
    'offscope bundles the following packages into dist/offscope.mjs.\n' +
    rule +
    sections.map((s) => s.text).join(rule)
  );
}

function packageDir(file) {
  let dir = dirname(file);
  while (
    !existsSync(join(dir, 'package.json')) ||
    !/node_modules[\\/](@[^\\/]+[\\/])?[^\\/]+$/.test(dir)
  ) {
    const parent = dirname(dir);
    if (parent === dir) throw new Error(`build: no package directory for ${file}`);
    dir = parent;
  }
  return dir;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await buildCli();
}
