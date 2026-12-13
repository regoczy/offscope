import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    // Integration tests run dist/offscope.mjs; the global setup builds it from the current source.
    globalSetup: ['test/global-setup.ts'],
    // Spawning node and git is slow on Windows.
    testTimeout: 30_000,
  },
});
