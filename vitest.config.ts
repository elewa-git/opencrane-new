/** @file Run app, library and shared fixture checks in the same CI shards. */
import { defineConfig } from 'vitest/config';
import DurationSequencer from './scripts/ci/sequencer.mjs';

// Keep package recovery fixtures in the same file list as library and app tests,
// so the ordinary CI shards run their real NATS and PostgreSQL checks.
export default defineConfig({
  test: {
    include: ['apps/**/*.test.ts', 'libs/**/*.test.ts',
      'tests/integration/*/*/test/**/*.test.ts',
      'tests/events/*/test/**/*.test.ts', 'tests/fixtures/**/*.test.ts', 'scripts/*.test.mjs',
      'infra/package/upgrade-recovery*.test.ts', 'infra/package/bootstrap.test.ts',
      'infra/package/backup-capture.test.ts', 'infra/package/scheduled-backup*.test.ts',
      'infra/package/package-forwarder.test.ts',
      'infra/package/pilot-restore*.test.ts', 'infra/package/pilot-member-keys.test.ts',
      'infra/package/provider-disclosure.test.ts'],
    // Angular's test runner supplies the browser and TestBed for both Web folders.
    exclude: ['**/node_modules/**', '**/dist/**', 'spikes/**',
      'apps/web/src/**/*.test.ts', 'apps/web/state/**/*.test.ts'],
    environment: 'node',
    coverage: { provider: 'v8' },
    sequence: { sequencer: DurationSequencer },
    passWithNoTests: false,
    // Disposable service fixtures need room under load; authority tests assert their own deadlines.
    testTimeout: 30_000,
    hookTimeout: 30_000,
    // apps/server now logs JSON via pino; keep test output readable.
    env: { LOG_LEVEL: 'silent' },
  },
});
