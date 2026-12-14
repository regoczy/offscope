// The HTML view's browser script and CSS, inlined into the page by src/render/html.ts. They reach
// the CLI as the virtual module 'offscope:view-assets': through an esbuild plugin in the bundle,
// through a vite plugin in the tests.
import { build } from 'esbuild';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));

export const VIEW_ASSETS_MODULE = 'offscope:view-assets';

/** The browser script must stay small: zod (through core/model) must never end up in it. */
const MAX_SCRIPT_BYTES = 80_000;

/** Bundles src/view/app.ts for the browser and reads the CSS: { script, style }. */
export async function buildViewAssets() {
  const result = await build({
    absWorkingDir: root,
    entryPoints: ['src/view/app.ts'],
    bundle: true,
    write: false,
    platform: 'browser',
    format: 'iife',
    target: 'es2022',
    charset: 'ascii',
    legalComments: 'none',
    logLevel: 'warning',
  });
  const script = result.outputFiles[0].text;
  const style = readFileSync(new URL('../src/view/style.css', import.meta.url), 'utf8');
  if (script.length > MAX_SCRIPT_BYTES) {
    throw new Error(
      `the view script is ${script.length} bytes; did a module that loads zod get imported?`,
    );
  }
  // Inline content must not end its element early or open an HTML comment in script data.
  if (/<\/script|<!--|<script/i.test(script)) {
    throw new Error('the view script contains "</script", "<script" or "<!--"');
  }
  if (/<\/style/i.test(style)) throw new Error('the view style contains "</style"');
  return { script, style };
}

/** The virtual module's source. */
export async function viewAssetsModule() {
  const { script, style } = await buildViewAssets();
  return `export const script = ${JSON.stringify(script)};\nexport const style = ${JSON.stringify(style)};\n`;
}

/** esbuild plugin: serves the virtual module to the CLI bundle. */
export function viewAssetsEsbuildPlugin() {
  return {
    name: 'offscope-view-assets',
    setup(pluginBuild) {
      pluginBuild.onResolve({ filter: /^offscope:view-assets$/ }, (args) => ({
        path: args.path,
        namespace: 'offscope-view-assets',
      }));
      pluginBuild.onLoad({ filter: /.*/, namespace: 'offscope-view-assets' }, async () => ({
        contents: await viewAssetsModule(),
        loader: 'js',
      }));
    },
  };
}

/** vite plugin (vitest): serves the virtual module to the tests. */
export function viewAssetsVitePlugin() {
  const resolved = `\0${VIEW_ASSETS_MODULE}`;
  return {
    name: 'offscope-view-assets',
    resolveId(id) {
      return id === VIEW_ASSETS_MODULE ? resolved : null;
    },
    async load(id) {
      return id === resolved ? await viewAssetsModule() : null;
    },
  };
}
