/** @file Prove one failed check stays visible and cannot prevent independent checks running. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { checks, report, run } from './quality.mjs';

function includesRootChecks()
{
  const { scripts } = JSON.parse(readFileSync('package.json', 'utf8'));
  const names = new Set(checks('lint'));
  for (const name of Object.keys(scripts))
  {
    if (name.startsWith('lint:') && name !== 'lint:contracts')
      assert.ok(names.has(name), name);
  }
  assert.ok(names.has('check:package-licences'));
  assert.ok(names.has('lint:guides'));
  assert.ok(names.has('lint:architecture'));
  assert.ok(names.has('lint:reads'));
  assert.ok(names.has('lint:web-requests'));
  assert.ok(names.has('lint:event-writers'));
  assert.ok(names.has('lint:deps'));
  assert.ok(names.has('lint:style'));
  assert.ok(names.has('lint:style-contracts'));
  assert.ok(names.has('lint:typescript'));
  assert.ok(names.has('lint:jsdoc'));
  assert.ok(names.has('lint:readmes'));
  assert.equal(names.size, checks('lint').length);
  for (const name of checks('full'))
    assert.ok(Object.hasOwn(scripts, name), name);
}

test('cover all independent repository lint commands exactly once', includesRootChecks);

function includesTestJobs()
{
  const fast = checks('source');
  const full = checks('full');
  for (const name of ['typecheck', 'check:events', 'lint:code', 'lint:links', 'lint:unused'])
    assert.ok(fast.includes(name), name);
  for (const name of ['test', 'quality:web-build', 'quality:web-test'])
  {
    assert.ok(full.includes(name), name);
    assert.ok(!fast.includes(name), name);
  }
  const strict = checks('strict');
  for (const name of strict)
    assert.ok(Object.hasOwn(JSON.parse(readFileSync('package.json', 'utf8')).scripts, name), name);
  for (const name of [
    'audit:jsdoc', 'audit:angular', 'audit:style-contracts', 'audit:typescript',
    'lint:web-types', 'lint:protocol-types',
  ])
    assert.ok(strict.includes(name), name);
  assert.throws(() => checks('typo'));
}

test('reserve full suite and Angular verification for the complete local run', includesTestJobs);

function keepFailures()
{
  const calls = [];
  function execute(name)
  {
    calls.push(name);
    if (name === 'first')
      return { status: 1 };
    if (name === 'second')
      return { status: null, signal: 'SIGTERM' };
    return { status: 0 };
  }
  const names = ['first', 'second', 'third'];
  const result = run(names, execute);
  assert.deepEqual(calls, names);
  assert.equal(result.failed, true);
  assert.match(report(result), /first.*FAIL/);
  assert.match(report(result), /second.*FAIL/);
  assert.match(report(result), /third.*PASS/);
  assert.equal(run(['third'], execute).failed, false);
}

test('failed and interrupted commands fail the gate while independent results survive', keepFailures);

function documentationOnly()
{
  const expected = [
    'lint:docs', 'lint:readmes', 'lint:guides', 'lint:workspaces', 'lint:links', 'lint:changelog',
    'check:events',
  ];
  assert.deepEqual(checks('docs'), expected);
  for (const name of expected)
    assert.ok(checks('source').includes(name), name);
}

test('keep the documentation and graph checks in both CI paths', documentationOnly);

function comparePushWithPreviousRevision()
{
  const workflow = readFileSync('.github/workflows/ci.yml', 'utf8');
  const lint = workflow.split('\n        id: lint\n')[1].split('\n      - name:')[0];
  const base = "github.event_name == 'push' && github.event.before || github.event.pull_request.base.sha";
  assert.ok(lint.includes('          BASE_SHA: ${{ ' + base + ' }}'));
  assert.doesNotMatch(lint, /QUALITY_BASE_SHA:/u);
  assert.match(lint, /npm run lint\b/u);
}

test('use the previous revision for all lint gates on a main push', comparePushWithPreviousRevision);
