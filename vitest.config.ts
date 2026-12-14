import { defineConfig } from 'vitest/config';
import { viewAssetsVitePlugin } from './scripts/view-assets.mjs';

export default defineConfig({
  // The HTML view's browser script and CSS, as the virtual module 'offscope:view-assets'.
  plugins: [viewAssetsVitePlugin()],
  test: {
    include: ['test/**/*.test.ts'],
    // Integration tests run dist/offscope.mjs; the global setup builds it from the current source.
    globalSetup: ['test/global-setup.ts'],
    // Spawning node and git is slow on Windows.
    testTimeout: 30_000,
  },
});
