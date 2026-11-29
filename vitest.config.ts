import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    environment: 'node',
    // No network in tests: every test talks to the local fixture server or to mocked fetch.
    testTimeout: 15_000,
    setupFiles: ['test/helpers/no-network.ts'],
  },
});
