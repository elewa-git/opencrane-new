import assert from 'node:assert/strict';
import { test } from 'node:test';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { classify, parseNumstat, ratio, weeklyChanges } from './size-report.mjs';

function classifiesTrackedPaths() {
  assert.equal(classify('apps/web/src/app/features/conversations/workspace/workspace.component.spec.ts'), 'tests');
  assert.equal(classify('apps/server/src/main.ts'), 'source');
  assert.equal(classify('libs/models/src/model.test.ts'), 'tests');
  assert.equal(classify('libs/auth/test/fixtures/token.json'), 'tests');
  assert.equal(classify('apps/web/state/people/members.store.ts'), 'source');
  assert.equal(classify('apps/web/state/people/members.store.spec.ts'), 'tests');
  assert.equal(classify('apps/web/src/styles.css'), 'source');
  assert.equal(classify('apps/web/src/index.html'), 'source');
  assert.equal(classify('docs/process/journey.png'), 'evidence');
  assert.equal(classify('scripts/ci/size-report.test.mjs'), 'other');
  assert.equal(classify('apps/server/src/config.json'), 'other');
  assert.equal(classify('apps/server/testing/example.ts'), 'other');
}
test('classify applies the shared counting rule', classifiesTrackedPaths);

function classifiesNestedPackages() {
  assert.equal(classify('tests/events/children/test/request.test.ts'), 'tests');
  assert.equal(classify('tests/integration/event-store/writes/test/append.test.ts'), 'tests');
  assert.equal(classify('tests/events/children/test/examples/request.ts'), 'tests');
  assert.equal(classify('libs/auth/main/src/session.ts'), 'source');
  assert.equal(classify('libs/agents/personal/onboarding/src/page.html'), 'source');
  assert.equal(classify('libs/agents/personal/onboarding/src/style.css'), 'source');
  assert.equal(classify('libs/agents/personal/onboarding/src/setup.spec.ts'), 'tests');
  assert.equal(classify('libs/agents/personal/onboarding/test/fixtures/member.json'), 'tests');
  assert.equal(classify('libs/agents/personal/onboarding/test/src/index.ts'), 'tests');
  assert.equal(classify('libs/agents/personal/onboarding/src/test/driver.ts'), 'source');
  assert.equal(classify('libs/agents/main/testing/input.ts'), 'other');
  assert.equal(classify('apps/server/feature/src/page.ts'), 'other');
  assert.equal(classify('apps/server/feature/test/fixture.json'), 'other');
  assert.equal(classify('apps/server/feature/request.test.ts'), 'tests');
}
test('library packages can nest while app roots stay one level deep', classifiesNestedPackages);

function parsesTextChanges() {
  const text = '12\t3\tapps/server/src/main.ts\n-\t-\tdocs/process/chat.png\n'
    + '0\t8\tlibs/auth/test/file with spaces.ts\n';
  const expected = [
    { path: 'apps/server/src/main.ts', added: 12, deleted: 3 },
    { path: 'libs/auth/test/file with spaces.ts', added: 0, deleted: 8 },
  ];
  assert.deepEqual(parseNumstat(text), expected);
}
test('parseNumstat reads text changes and skips binary files', parsesTextChanges);

function formatsRatios() {
  assert.equal(ratio({ source: 3, tests: 10 }), '3.3');
  assert.equal(ratio({ source: 1, tests: 10 }), '10.0');
  assert.equal(ratio({ source: 0, tests: 10 }), 'n/a');
  assert.equal(ratio({ source: 0, tests: 0 }), 'n/a');
}
test('ratio uses one decimal place and handles absent source', formatsRatios);

function assignsWeekBoundary() {
  const now = 1_800_000_000;
  const week = 7 * 24 * 60 * 60;
  const history = `@${now - week}\n2\t1\tapps/server/src/name@host.ts\n`
    + `@${now - week - 1}\n4\t3\tlibs/auth/test/token.json\n`
    + `@${now - 2 * week}\n1\t5\tdocs/process/receipt.md\n`
    + `@${now - 2 * week - 1}\n99\t99\tREADME.md\n`;
  const weeks = weeklyChanges(history, now);
  assert.deepEqual(weeks[0].source, { added: 2, deleted: 1 });
  assert.deepEqual(weeks[1].tests, { added: 4, deleted: 3 });
  assert.deepEqual(weeks[1].evidence, { added: 1, deleted: 5 });
  assert.deepEqual(weeks[1].other, { added: 0, deleted: 0 });
}
test('a commit exactly seven days old belongs to the last seven days', assignsWeekBoundary);

function countsLibraryMovesInHistory() {
  const now = 1_800_000_000;
  const history = `@${now}\n0\t3\tlibs/auth/src/session.ts\n`
    + '3\t0\tlibs/auth/main/src/session.ts\n'
    + '2\t0\tlibs/agents/personal/onboarding/test/fixture.json\n';
  const [recent] = weeklyChanges(history, now);
  assert.deepEqual(recent.source, { added: 3, deleted: 3 });
  assert.deepEqual(recent.tests, { added: 2, deleted: 0 });
  assert.deepEqual(recent.other, { added: 0, deleted: 0 });
}
test('weekly changes count historical paths even after a package moves', countsLibraryMovesInHistory);

const script = resolve('scripts/ci/size-report.mjs');

function git(repository, ...args) {
  return execFileSync('git', args, { cwd: repository, encoding: 'utf8' }).trim();
}

function writePackage(repository, name, source, tests) {
  const root = join(repository, name);
  mkdirSync(join(root, 'src'), { recursive: true });
  mkdirSync(join(root, 'test'), { recursive: true });
  writeFileSync(join(root, 'package.json'), '{}\n');
  writeFileSync(join(root, 'src/index.ts'), 'source\n'.repeat(source));
  writeFileSync(join(root, 'test/input.txt'), 'fixture\n'.repeat(tests));
}

function reportsWithoutGate() {
  const repository = mkdtempSync(join(tmpdir(), 'size-report-'));
  try {
    git(repository, 'init', '--quiet');
    mkdirSync(join(repository, 'apps/server/src'), { recursive: true });
    mkdirSync(join(repository, 'apps/server/test/process/startup'), { recursive: true });
    writeFileSync(join(repository, 'apps/server/package.json'), '{}\n');
    writeFileSync(join(repository, 'apps/server/src/main.ts'), 'source\n');
    writeFileSync(join(repository, 'apps/server/test/process/startup/main.test.ts'), 'test\n'.repeat(10));
    git(repository, 'add', '.');
    git(repository, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid',
      'commit', '--quiet', '-m', 'Fixture');
    const base = git(repository, 'rev-parse', 'HEAD');
    git(repository, 'update-ref', 'refs/remotes/origin/main', base);
    writeFileSync(join(repository, 'apps/server/src/main.ts'), 'changed\nsource\n');
    writePackage(repository, 'apps/server/feature', 5, 8);
    writePackage(repository, 'libs/standalone', 3, 2);
    writePackage(repository, 'tests/events/children', 0, 2);
    writePackage(repository, 'libs/agents/main', 2, 1);
    writePackage(repository, 'libs/agents/personal/onboarding', 4, 3);
    writeFileSync(join(repository, 'libs/agents/main/check.test.ts'), 'test\n');
    git(repository, 'add', '.');
    git(repository, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid',
      'commit', '--quiet', '-m', 'Change');
    const head = git(repository, 'rev-parse', 'HEAD');
    const summary = join(repository, 'summary.md');
    const env = { ...process.env, BASE_SHA: base, HEAD_SHA: head, GITHUB_STEP_SUMMARY: summary };
    const result = spawnSync(process.execPath, [script], { cwd: repository, env, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /\| apps\/server \| 2 \| 10 \| 5.0 \|/);
    assert.match(result.stdout, /Pull request changes/);
    assert.equal(readFileSync(summary, 'utf8'), result.stdout);
    const trimmed = result.stdout.trim();
    const lines = trimmed.split('\n');
    const jsonLine = lines.at(-1);
    const report = JSON.parse(jsonLine.slice('size-report:'.length));
    assert.deepEqual(report.packages, [
      { name: 'apps/server', source: 2, tests: 10 },
      { name: 'libs/agents/main', source: 2, tests: 2 },
      { name: 'libs/agents/personal/onboarding', source: 4, tests: 3 },
      { name: 'libs/standalone', source: 3, tests: 2 },
      { name: 'tests/events/children', source: 0, tests: 2 },
    ]);
    assert.deepEqual(report.total, { source: 11, tests: 19 });
    assert.deepEqual(report.pullRequest.source, { added: 10, deleted: 0 });
    assert.deepEqual(report.pullRequest.tests, { added: 9, deleted: 0 });
    const localEnv = { ...env, BASE_SHA: '', HEAD_SHA: '' };
    const local = spawnSync(process.execPath, [script], {
      cwd: repository, env: localEnv, encoding: 'utf8',
    });
    assert.match(local.stdout, new RegExp(`Through ${base};`, 'u'));
    env.BASE_SHA = '';
    env.HEAD_SHA = '';
    git(repository, 'checkout', '--quiet', base);
    const main = spawnSync(process.execPath, [script], { cwd: repository, env, encoding: 'utf8' });
    assert.equal(main.status, 0, main.stderr);
    assert.match(main.stdout, /\| Total \| 1 \| 10 \| 10.0 \|/);
    assert.doesNotMatch(main.stdout, /Pull request changes/);
    const failure = spawnSync(process.execPath, [script], {
      cwd: repository, env: { ...env, BASE_SHA: 'missing', HEAD_SHA: head }, encoding: 'utf8',
    });
    assert.equal(failure.status, 0);
    assert.match(failure.stdout, /size-report:.*error/);
  } finally {
    rmSync(repository, { recursive: true, force: true });
  }
}
test('the CLI reports a ten-to-one tree and Git errors without failing', reportsWithoutGate);
