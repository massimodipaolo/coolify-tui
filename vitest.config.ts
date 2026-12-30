import { defineConfig } from 'vitest/config';

/**
 * Tests live in test/, which mirrors src/.
 *   pnpm test            the suite, once
 *   pnpm test:watch      re-runs on change
 *   pnpm test:coverage   + V8 coverage, report in coverage/index.html
 */
export default defineConfig({
  test: {
    include: ['test/**/*.test.{ts,tsx}'],
    // No real Coolify: clears its settings and blocks every address but this machine.
    setupFiles: ['test/setup.ts'],
    env: { TZ: 'UTC' },
    // Tests change the current folder and the environment: a process per file.
    pool: 'forks',
    coverage: {
      provider: 'v8',
      reporter: ['text', 'html', 'json-summary', 'lcov'],
      include: ['src/**/*.{ts,tsx}'],
      // Only types.
      exclude: ['src/mcp/types.ts'],
      // The limits only go up: a run with better coverage raises them here, in whole percents.
      thresholds: { statements: 96, branches: 87, functions: 94, lines: 98, autoUpdate: Math.floor },
    },
  },
});
