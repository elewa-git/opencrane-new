import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { fixtureFiles, needsFixtures, testArguments } from './fixture-tests.mjs';
import { verifyFiles } from './test-files.mjs';

function partitionsTests() {
  const image = testArguments('fixtures-image');
  const browser = testArguments('fixtures-browser');
  const imageFiles = image.filter(isTestFile);
  const browserFiles = browser.filter(isTestFile);
  assert.deepEqual(imageFiles, [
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
  ]);
  assert.deepEqual(browserFiles, [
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
  ]);
  verifyFiles(fixtureFiles, [imageFiles, browserFiles]);
  for (const group of ['1', '2', '3', '4']) {
    const shard = testArguments(group);
    assert.ok(shard.includes(`--shard=${group}/4`));
    assert.ok(shard.includes('--maxWorkers=2'), 'Bound real-service fixture concurrency');
    for (const file of fixtureFiles) {
      assert.ok(shard.includes(`--exclude=${file}`));
    }
  }
  for (const argumentsList of [image, browser]) {
    assert.ok(!argumentsList.some(isShardArgument));
  }
  assert.ok(!image.includes('--maxWorkers=1'));
  assert.ok(image.includes('--maxWorkers=2'), 'Bound native image fixture concurrency');
  assert.ok(browser.includes('--maxWorkers=1'));
}

function isTestFile(argument) {
  const testFile = argument.endsWith('.test.ts') || argument.endsWith('.test.mjs');
  return testFile && !argument.startsWith('--');
}

function isShardArgument(argument) {
  return argument.startsWith('--shard=');
}

function detectsFixtureUse() {
  assert.equal(needsFixtures("import { chromium } from 'playwright';"), true);
  assert.equal(needsFixtures("await import('playwright');"), true);
  assert.equal(needsFixtures("require('playwright');"), true);
  assert.equal(needsFixtures('await uploadComputer();'), true);
  assert.equal(needsFixtures('await screenshotDesktop();'), true);
  assert.equal(needsFixtures("'ocn-upload-computer:test'"), true);
  assert.equal(needsFixtures("inventory: ['git', 'playwright']"), false);
}

function rejectsUnknownGroup() {
  function tooManyShards() {
    testArguments('5');
  }
  function emptyGroup() {
    testArguments('');
  }
  assert.throws(tooManyShards, /Unknown test group/);
  assert.throws(emptyGroup, /Unknown test group/);
}

function acceptsCompleteRun() {
  verifyFiles(['one', 'two'], [['two'], ['one']]);
}

function rejectsMissingFile() {
  function missingFile() {
    verifyFiles(['one', 'two'], [['one']]);
  }
  assert.throws(missingFile, /Missing.*two/);
}

function rejectsDuplicateFile() {
  function duplicateFile() {
    verifyFiles(['one'], [['one'], ['one']]);
  }
  assert.throws(duplicateFile, /Duplicate.*one/);
}

function rejectsUnexpectedFile() {
  function unexpectedFile() {
    verifyFiles(['one'], [['one', 'other']]);
  }
  assert.throws(unexpectedFile, /Unexpected.*other/);
}

function checksFixtureEntriesOnEveryVerification() {
  const directory = mkdtempSync(join(tmpdir(), 'ci-files-'));
  const script = resolve('scripts/ci/test-files.mjs');
  const newTest = 'apps/server/test/new-browser.test.ts';
  const files = [...fixtureFiles, newTest];
  const directoryOptions = { recursive: true };
  const executionOptions = { cwd: directory, encoding: 'utf8' };
  function listedFile(file) {
    return { file: resolve(directory, file) };
  }
  function verify() {
    return spawnSync('node', [script, 'verify'], executionOptions);
  }
  try {
    for (const file of files) {
      const target = resolve(directory, file);
      mkdirSync(dirname(target), directoryOptions);
      writeFileSync(target, '');
    }
    const reports = join(directory, '.tools/ci');
    mkdirSync(join(reports, 'groups'), directoryOptions);
    const listed = files.map(listedFile);
    writeFileSync(join(reports, 'expected.json'), JSON.stringify(listed));
    writeFileSync(join(reports, 'groups/files.json'), JSON.stringify(files));
    assert.equal(verify().status, 0);
    const helper = resolve(directory, 'apps/server/test/helper.mjs');
    const childScript = resolve(directory, 'scripts/browser.mjs');
    mkdirSync(dirname(childScript), directoryOptions);
    writeFileSync(helper, "import './new-browser.test.ts';\nexport * from './browser.mjs';");
    writeFileSync(resolve(directory, 'apps/server/test/browser.mjs'),
      "import { chromium } from 'playwright';");
    writeFileSync(childScript, "require('playwright');");
    const sources = [
      "import { chromium } from 'playwright';",
      "import './helper.mjs';",
      "execFile(process.execPath, ['scripts/browser.mjs']);",
      "await import('./browser.mjs');",
    ];
    for (const source of sources) {
      writeFileSync(resolve(directory, newTest), source);
      const refused = verify();
      assert.notEqual(refused.status, 0, source);
      assert.match(refused.stderr, /Add this test to a fixture group/, source);
    }
    writeFileSync(resolve(directory, 'apps/server/test/browser.mjs'),
      "const image = 'ocn-upload-computer:test';");
    writeFileSync(resolve(directory, newTest), "import './helper.mjs';");
    const imageRefused = verify();
    assert.notEqual(imageRefused.status, 0);
    assert.match(imageRefused.stderr, /Add this test to a fixture group/);
    writeFileSync(childScript, "const browser = 'ordinary data';");
    writeFileSync(resolve(directory, newTest), "spawn('node', ['scripts/browser.mjs']);");
    assert.equal(verify().status, 0);
  } finally {
    const cleanupOptions = { recursive: true, force: true };
    rmSync(directory, cleanupOptions);
  }
}

test('keeps fixture files out of all four shards', partitionsTests);
test('detects browser and image use without matching ordinary data', detectsFixtureUse);
test('refuses an unknown test group', rejectsUnknownGroup);
test('accepts every file exactly once', acceptsCompleteRun);
test('refuses missing files', rejectsMissingFile);
test('refuses duplicate files', rejectsDuplicateFile);
test('refuses unexpected files', rejectsUnexpectedFile);
test('checks new fixture use whenever CI verifies file lists', checksFixtureEntriesOnEveryVerification);

function detectsRealChatBrowserScripts() {
  const file = 'apps/web/test/conversations/chat-browser.test.ts';
  const source = readFileSync(file, 'utf8');
  assert.equal(needsFixtures(source, file), true);
  const scripts = [
    'scripts/check-chat-browser.mjs',
    'scripts/check-chat-production.mjs',
    'scripts/check-fold-loader.mjs',
  ];
  for (const script of scripts) {
    const launch = `execFile(process.execPath, ['${script}']);`;
    assert.equal(needsFixtures(launch, file), true, script);
  }
  assert.ok(fixtureFiles.includes(file));
}

function verifiesRealChatBrowserAssignment() {
  const directory = mkdtempSync(join(tmpdir(), 'ci-chat-files-'));
  const script = resolve('scripts/ci/test-files.mjs');
  const chatTest = 'apps/web/test/conversations/chat-browser.test.ts';
  const files = [...new Set([...fixtureFiles, chatTest])];
  const directoryOptions = { recursive: true };
  const executionOptions = { cwd: directory, encoding: 'utf8' };
  function listedFile(file) {
    return { file: resolve(directory, file) };
  }
  try {
    for (const file of files) {
      const target = resolve(directory, file);
      mkdirSync(dirname(target), directoryOptions);
      writeFileSync(target, '');
    }
    const chatScripts = [
      chatTest,
      'scripts/check-chat-browser.mjs',
      'scripts/check-chat-production.mjs',
      'scripts/check-fold-loader.mjs',
    ];
    for (const file of chatScripts) {
      const target = resolve(directory, file);
      mkdirSync(dirname(target), directoryOptions);
      writeFileSync(target, readFileSync(file, 'utf8'));
    }
    const reports = join(directory, '.tools/ci');
    mkdirSync(join(reports, 'groups'), directoryOptions);
    const listed = files.map(listedFile);
    writeFileSync(join(reports, 'expected.json'), JSON.stringify(listed));
    writeFileSync(join(reports, 'groups/files.json'), JSON.stringify(files));
    const result = spawnSync('node', [script, 'verify'], executionOptions);
    assert.equal(result.status, 0, result.stderr);
  } finally {
    const cleanupOptions = { recursive: true, force: true };
    rmSync(directory, cleanupOptions);
  }
}

test('detects Chromium through the real chat browser scripts', detectsRealChatBrowserScripts);
test('accepts the real chat browser suite in the fixture list', verifiesRealChatBrowserAssignment);

function verifiesApprovalHistoryAssignment() {
  const file = 'apps/server/test/tools/approvals/approval-history-fixture.test.ts';
  const source = readFileSync(file, 'utf8');
  assert.equal(needsFixtures(source, file), true);
  assert.ok(fixtureFiles.includes(file), 'Keep imported browser helpers in the fixture job');
}
test('assigns the seeded-history fixture to the browser job', verifiesApprovalHistoryAssignment);
