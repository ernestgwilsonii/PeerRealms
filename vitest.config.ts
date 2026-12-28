import { defineConfig } from 'vitest/config'

/** How long a test may take. Hardly any needs a second, but computers are busy at times, and those of CI are slow. */
const patience = { testTimeout: 60_000, hookTimeout: 60_000 }

/**
 * unit         fast, no network, no graphics card: one module at a time.
 * integration  real processes talking to each other on this computer, still offline.
 * The browser tests are separate: tests/e2e (`npm run test:e2e`).
 */
export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'unit',
          include: ['tests/unit/**/*.test.ts'],
          setupFiles: ['tests/helpers/timers.ts'],
          ...patience,
        },
      },
      {
        test: {
          name: 'integration',
          include: ['tests/integration/**/*.test.ts'],
          fileParallelism: false,
          ...patience,
        },
      },
    ],
    coverage: {
      include: ['web/src/**/*.ts', 'cli/**/*.mjs', 'host/**/*.mjs', 'tools/core-fingerprint.mjs'],
      reporter: ['text', 'html'],
    },
  },
})
