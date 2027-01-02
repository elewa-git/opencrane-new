/** @file Check that the CI groups together ran every test file Vitest discovered exactly once. */

import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { fixtureFiles, needsFixtures } from './fixture-tests.mjs';

/** Reject repeated, unexpected or missing files across the combined job reports. */
export function verifyFiles(expected, groups) {
  const remaining = new Set(expected);
  const seen = new Set();
  for (const files of groups) {
    for (const file of files) {
      if (seen.has(file)) {
        throw new Error(`Duplicate test file: ${file}`);
      }
      if (!remaining.delete(file)) {
        throw new Error(`Unexpected test file: ${file}`);
      }
      seen.add(file);
    }
  }
  if (remaining.size > 0) {
    throw new Error(`Missing test files: ${[...remaining].join(', ')}`);
  }
}

/** Load a saved file list or report and let invalid JSON stop the check. */
function readJson(file) {
  return JSON.parse(readFileSync(file, 'utf8'));
}

/** Convert a completed test’s name to a path relative to the checkout. */
function reportFile(result) {
  return relative(process.cwd(), result.name);
}

/** Convert a discovered test’s file path to the same form used in job reports. */
function listedFile(result) {
  return relative(process.cwd(), result.file);
}

/** Load the list of tests reported by one CI job from the downloaded results. */
function readGroup(file) {
  return readJson(`.tools/ci/groups/${file}`);
}

/** Flag tests missing a required fixture job and entries that Vitest no longer discovers. */
function checkFixtureUse(files) {
  for (const file of files) {
    const source = readFileSync(file, 'utf8');
    if (needsFixtures(source, file) && !fixtureFiles.includes(file)) {
      throw new Error(`Add this test to a fixture group: ${file}`);
    }
  }
  for (const file of fixtureFiles) {
    if (!files.includes(file)) {
      throw new Error(`Fixture test no longer exists: ${file}`);
    }
  }
}

/**
 * Save the files from one completed job or compare all jobs with test discovery.
 * Only report success after checking fixture assignments and file coverage.
 */
function main() {
  const operation = process.argv[2];
  if (operation === 'record') {
    const report = readJson('.tools/ci/report.json');
    const files = report.testResults.map(reportFile);
    writeFileSync(`.tools/ci/files-${process.argv[3]}.json`, JSON.stringify(files));
  } else if (operation === 'verify') {
    const listed = readJson('.tools/ci/expected.json');
    const expected = listed.map(listedFile);
    checkFixtureUse(expected);
    const groupNames = readdirSync('.tools/ci/groups');
    const groups = groupNames.map(readGroup);
    verifyFiles(expected, groups);
    console.log(`Verified ${expected.length} test files, each in exactly one job.`);
  } else {
    throw new Error('Unknown test file operation');
  }
}

if (import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main();
}
