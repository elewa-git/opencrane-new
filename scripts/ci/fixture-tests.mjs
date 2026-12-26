/** @file Keep tests that need Chromium or the Computer image in separate CI jobs. */

import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const fixtureGroups = {
  'fixtures-image': [
    'apps/computer/test/sessions/assistant-native.test.ts',
    'apps/computer/test/sessions/codex-config.test.ts',
    'apps/computer/test/desktop/display-attacks.test.ts',
    'apps/computer/test/installation/document-tools-native.test.ts',
    'apps/computer/test/memory/private-recall-call.test.ts',
    'apps/computer/test/memory/private-write-call.test.ts',
    'apps/computer/test/supervision/supervisor-identity.test.ts',
    'apps/computer/test/supervision/supervisor-restart.test.ts',
    'apps/computer/test/supervision/supervisor-stop.test.ts',
    'apps/computer/test/desktop/terminal-environment.test.ts',
    'apps/computer/test/output/terminal-native.test.ts',
    'apps/computer/test/web/web-command-users.test.ts',
    'apps/computer/test/output/workspace-native-output.test.ts',
    'apps/server/test/conversations/bridge/reports/bridge-credentials.test.ts',
    'apps/server/test/computers/desktop/screenshot-browser.test.ts',
    'apps/server/test/files/delivery/upload.test.ts',
    'scripts/stage-b-read.test.mjs',
  ],
  'fixtures-browser': [
    'apps/server/test/tools/approvals/approval-history-fixture.test.ts',
    'apps/server/test/tools/approvals/decisions/approvals.test.ts',
    'apps/server/test/audit/audit-browser.test.ts',
    'apps/server/test/identity/bootstrap/bootstrap-browser.test.ts',
    'apps/server/test/tools/integrations/browser/browser.test.ts',
    'apps/server/test/tools/catalogue/installation/journey-integration-fixture.test.ts',
    'apps/server/test/computers/viewing/pods/live-view-k3d.test.ts',
    'apps/server/test/connections/provider/provider-login.test.ts',
    'apps/web/test/conversations/chat-browser.test.ts',
    'apps/web/test/conversations/private-reply-browser.test.ts',
  ],
};

const fixtureLists = Object.values(fixtureGroups);

/** List the tests that ordinary Vitest jobs must exclude to avoid running them twice. */
export const fixtureFiles = fixtureLists.flat();

/**
 * Look for browser or image use in the test and its local helpers.
 * Supply the test path to follow references, including scripts run in child processes.
 */
export function needsFixtures(source, file, visited = new Set()) {
  const browserImport = /\b(?:from\s*|(?:import|require)\s*\()\s*['"]playwright(?:\/[^'"]*)?['"]/;
  const imageUse = /\b(?:uploadComputer|screenshotDesktop)\b|ocn-upload-computer:test/;
  if (browserImport.test(source) || imageUse.test(source)) {
    return true;
  }
  if (!file) {
    return false;
  }
  const absoluteFile = resolve(file);
  if (visited.has(absoluteFile)) {
    return false;
  }
  // Stop circular helper imports from repeating the same source files.
  visited.add(absoluteFile);
  // Follow literal local paths, including scripts passed to a child Node process.
  const localPath = /['"`]((?:\.{1,2}\/|scripts\/)[^'"`\s]+\.(?:[cm]?js|tsx?))['"`]/g;
  for (const match of source.matchAll(localPath)) {
    const reference = match[1];
    let target;
    if (reference.startsWith('.')) {
      target = resolve(dirname(absoluteFile), reference);
    } else {
      target = resolve(reference);
    }
    if (!existsSync(target)) {
      continue;
    }
    const dependency = readFileSync(target, 'utf8');
    if (needsFixtures(dependency, target, visited)) {
      return true;
    }
  }
  return false;
}

/**
 * Select files, worker limits and report settings for one CI job.
 * Reject an unrecognised group so it cannot accidentally run the whole suite.
 */
export function testArguments(group) {
  const argumentsList = [];
  if (Object.hasOwn(fixtureGroups, group)) {
    argumentsList.push(...fixtureGroups[group]);
  } else if (['1', '2', '3', '4'].includes(group)) {
    argumentsList.push(`--shard=${group}/4`);
    for (const file of fixtureFiles) {
      argumentsList.push(`--exclude=${file}`);
    }
  } else {
    throw new Error('Unknown test group');
  }
  // Leave CPU time for native agents and the database, NATS and OpenFGA fixtures.
  let maximumWorkers = 2;
  if (group === 'fixtures-browser') {
    // Keep concurrent Angular servers within their existing startup deadlines.
    maximumWorkers = 1;
  }
  argumentsList.push(`--maxWorkers=${maximumWorkers}`);
  argumentsList.push('--reporter=default', '--reporter=json');
  argumentsList.push('--outputFile.json=.tools/ci/report.json');
  return argumentsList;
}
