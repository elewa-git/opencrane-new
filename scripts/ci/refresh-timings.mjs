/** @file Rebuild the test duration estimates that Vitest uses to balance work across CI jobs. */

import { readFileSync, writeFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

/** Sort durations by their numeric values so the middle sample is meaningful. */
function compareNumbers(first, second) {
  return first - second;
}

/** Sort the samples in place and average the middle pair when the count is even. */
function median(values) {
  values.sort(compareNumbers);
  const middle = Math.floor(values.length / 2);
  if (values.length % 2 === 1) {
    return values[middle];
  }
  return (values[middle - 1] + values[middle]) / 2;
}

/**
 * Group samples by path relative to the original checkout and return median milliseconds.
 * Reject invalid durations and paths outside the app, library and shared test suites.
 */
export function rebuildTimings(reports, root) {
  const suite = /^(apps|libs|tests\/(?:events|fixtures|integration\/[^/]+)\/[^/]+\/test)\/.+\.test\.ts$/u;
  const samples = new Map();
  for (const report of reports) {
    for (const result of report.testResults) {
      const file = relative(root, result.name);
      const duration = result.endTime - result.startTime;
      if (!suite.test(file) ||
          !Number.isFinite(duration) || duration < 0) {
        throw new Error('Invalid test timing');
      }
      const durations = samples.get(file) ?? [];
      durations.push(duration);
      samples.set(file, durations);
    }
  }
  const timings = {};
  const files = [...samples.keys()].sort();
  for (const file of files) {
    timings[file] = median(samples.get(file));
  }
  return timings;
}

/** Read one downloaded Vitest report and let malformed JSON stop the refresh. */
function readReport(file) {
  return JSON.parse(readFileSync(file, 'utf8'));
}

/** Replace the saved estimates only after reading and checking every report. */
function main() {
  const [root, ...reportFiles] = process.argv.slice(2);
  if (!root || reportFiles.length === 0) {
    throw new Error('Usage: node scripts/ci/refresh-timings.mjs <original-root> <reports...>');
  }
  const reports = reportFiles.map(readReport);
  const timings = rebuildTimings(reports, root);
  // Keep this generated data compact; the script always sorts its paths.
  writeFileSync('scripts/ci/test-timings.json', `${JSON.stringify(timings)}\n`);
}

if (import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main();
}
