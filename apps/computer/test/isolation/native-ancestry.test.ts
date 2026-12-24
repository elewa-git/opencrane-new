import { assert, it } from 'vitest';

import capture from '../../../../docs/process/p4-11-pr3a/capture.json' with { type: 'json' };
import { assertEarlyAncestry } from './native-ancestry-proof.ts';

const CaptureEntry = {
  Call: 'call',
  Read: 'read',
  Activity: 'activity',
} as const;

const startActivity = 'started';
const itemStarted = 'item/started';
const agentActivity = 'subAgentActivity';
const unsupportedItem = 'invented';
const ancestryRefusal = 'Early ancestry unproven';

// Exercise the acceptance rule with invented data, never as native proof.
function example()
{
  return {
    source: 'app-server-stdio', method: itemStarted, spawn: 'spawn-1',
    type: agentActivity, activity: startActivity,
    sender: 'root-a', receiver: 'child-a', parentTurn: 'turn-a',
    readParent: 'root-a', spawnOrder: 1, readOrder: 2, firstCallOrder: 3,
    root: 'root-a', generation: 1,
  };
}
const context = {
  root: 'root-a', parent: 'root-a', parentTurn: 'turn-a', generation: 1,
  ended: false, boundThreads: ['root-a', 'foreign-thread'],
};
function acceptsCompleteExample()
{
  function check()
  {
    assertEarlyAncestry(example(), context);
  }
  assert.doesNotThrow(check);
}
it('accepts a complete synthetic early observation', acceptsCompleteExample);

const invalid = [
  ['unknown item', { type: unsupportedItem }],
  ['ended child activity', { activity: 'completed' }],
  ['model-written ancestry', { source: 'model' }],
  ['caller header', { source: 'http' }],
  ['generated type', { source: 'generated-type' }],
  ['late completed spawn', { method: 'item/completed', spawnOrder: 4 }],
  ['late read', { readOrder: 4 }],
  ['concurrent parent', { sender: 'root-b' }],
  ['foreign thread', { readParent: 'root-b' }],
  ['reused thread', { receiver: 'foreign-thread' }],
  ['cycle', { receiver: 'root-a' }],
  ['generation change', { generation: 2 }],
  ['foreign root', { root: 'root-b' }],
  ['wrong parent turn', { parentTurn: 'turn-b' }],
  ['missing receiver', { receiver: '' }],
  ['malformed ancestry', { readParent: ['root-a'] }],
  ['missing spawn', { spawn: null }],
  ['invalid order', { firstCallOrder: NaN }],
] as const;
function refusesInvalidExample(_name: string, replacement: typeof invalid[number][1])
{
  const observation = { ...example(), ...replacement };
  function check()
  {
    assertEarlyAncestry(observation, context);
  }
  assert.throws(check, ancestryRefusal);
}
it.each(invalid)('refuses %s', refusesInvalidExample);

function refusesEndedRoot()
{
  const ended = { ...context, ended: true };
  function check()
  {
    assertEarlyAncestry(example(), ended);
  }
  assert.throws(check, ancestryRefusal);
}
it('refuses an ended root', refusesEndedRoot);

function acceptsSecondDepth()
{
  const parent = { ...context, parent: 'child-a', parentTurn: 'turn-child' };
  const observation = { ...example(), sender: 'child-a', receiver: 'grandchild-a',
    parentTurn: 'turn-child', readParent: 'child-a' };
  function checkParent()
  {
    assertEarlyAncestry(observation, parent);
  }
  assert.doesNotThrow(checkParent);
  function check()
  {
    assertEarlyAncestry(observation, context);
  }
  assert.throws(check, ancestryRefusal);
}
it('binds the second depth to its direct parent', acceptsSecondDepth);

type Observation = typeof capture.observations[number];
function callsFor(thread: string)
{
  function matches(item: Observation)
  {
    return item.kind === CaptureEntry.Call && item.thread === thread;
  }
  return capture.observations.filter(matches);
}
function checksCapturedAncestry()
{
  let children = 0;
  for (const item of capture.observations) {
    if (item.kind !== CaptureEntry.Activity || item.activity !== startActivity
      || item.method !== itemStarted)
      continue;
    children++;
    const calls = callsFor(item.receiver);
    const firstCall = calls[0]!;
    function readForChild(entry: Observation)
    {
      return entry.kind === CaptureEntry.Read && entry.thread === item.receiver;
    }
    const read = capture.observations.find(readForChild)!;
    const observed = { ...item, source: 'app-server-stdio', root: 'fixture-root',
      generation: 1, spawnOrder: item.order, readOrder: read.order,
      readParent: read.parent, firstCallOrder: firstCall.order };
    const parent = { ...context, root: 'fixture-root', parent: item.sender,
      parentTurn: item.parentTurn, boundThreads: [] };
    function check()
    {
      assertEarlyAncestry(observed, parent);
    }
    assert.doesNotThrow(check);
    const missingRead = { ...observed, readParent: undefined };
    function checkMissingRead()
    {
      assertEarlyAncestry(missingRead, parent);
    }
    assert.throws(checkMissingRead);
  }
  assert.strictEqual(children, 4);
  assert.strictEqual(capture.failure, false);
  assert.strictEqual(capture.version, 'codex-cli 0.159.2');
}
it('checks four captured links with synthetic process context only', checksCapturedAncestry);

function checksRetryAndIdentityLimits()
{
  let retries = 0;
  let distinctCalls = 0;
  for (const first of capture.observations) {
    if (first.kind !== CaptureEntry.Call)
      continue;
    const calls = callsFor(first.thread!);
    if (calls[0] !== first)
      continue;
    const next = calls[1]!;
    assert.isDefined(next);
    assert.strictEqual(next.sameInput, first.sameInput);
    assert.deepEqual(next.identities, first.identities);
    assert.deepEqual(next.metadata, first.metadata);
    if (first.lostReply) {
      assert.strictEqual(next.bytes, first.bytes);
      retries++;
    } else {
      assert.notStrictEqual(next.bytes, first.bytes);
      distinctCalls++;
    }
  }
  assert.strictEqual(retries, 2);
  assert.strictEqual(distinctCalls, 4);
}
it('records exact native retries but repeated identities on separate calls',
  checksRetryAndIdentityLimits);

function excludesPrivateValues()
{
  const saved = JSON.stringify(capture);
  assert.notMatch(saved, /offline-root|offline-child|offline-grandchild|credential-canary/u);
  assert.notMatch(saved, /Bearer |Offline fixture finished/u);
}
it('keeps prompts, replies and credential canaries out of the saved capture', excludesPrivateValues);

function keepsRefusalsSafe()
{
  const observation = { ...example(), source: 'credential-canary-private' };
  try {
    assertEarlyAncestry(observation, context);
    throw new Error('Expected refusal');
  } catch (error) {
    assert.include(String(error), ancestryRefusal);
    assert.notInclude(JSON.stringify(error), 'credential-canary-private');
    assert.notInclude(String(error), 'credential-canary-private');
  }
}
it('keeps supplied values out of refusal errors', keepsRefusalsSafe);
