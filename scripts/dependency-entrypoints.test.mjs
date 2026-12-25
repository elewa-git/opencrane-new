import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const configuration = require('../.dependency-cruiser.cjs');
const eventsSource = existsSync('libs/events/main/src') ? 'libs/events/main/src/' : 'libs/events/src/';

function checksEventEntrypoints(rule) {
  return rule.name === 'public-entry-only-libs-events';
}

/** Compare a published contract with a private Bridge implementation. */
function checkEventVisibility(publicEntrypoints)
{
  const privateBridge = publicEntrypoints.test(eventsSource + 'bridge-events.ts');
  const restricted = expect(privateBridge);
  restricted.toBe(false);
  const sharedData = publicEntrypoints.test(eventsSource + 'data.ts');
  const published = expect(sharedData);
  published.toBe(true);
}

/** Check that consumers can load the public failure contract. */
function allowsTheSharedFailureContract()
{
  const rule = configuration.forbidden.find(checksEventEntrypoints);
  expect(rule?.severity).toBe('error');
  const publicEntrypoints = new RegExp(rule.to.pathNot);
  expect(publicEntrypoints.test(eventsSource + 'bridge-failure-reason.ts')).toBe(true);
  checkEventVisibility(publicEntrypoints);
}

it('allows the public bridge failure contract and refuses private event modules',
  allowsTheSharedFailureContract);

/** Match the four declared Memory contracts and reject private paths with the same name. */
function allowsTheSharedMemoryContract()
{
  const rule = configuration.forbidden.find(checksEventEntrypoints);
  expect(rule?.severity).toBe('error');
  const publicEntrypoints = new RegExp(rule.to.pathNot);
  const modules = ['memory.ts', 'memory-recall.ts', 'memory-context.ts', 'memory-text.ts'];
  for (const name of modules)
  {
    expect(publicEntrypoints.test(eventsSource + name)).toBe(true);
    expect(publicEntrypoints.test(eventsSource + 'internal/' + name)).toBe(false);
  }
  checkEventVisibility(publicEntrypoints);
}

it('allows declared Memory contracts and refuses private event modules',
  allowsTheSharedMemoryContract);

function checksLibraryBoundary(name, from, allowed) {
  const rule = configuration.forbidden.find(candidate => candidate.name === name);
  expect(rule.severity).toBe('error');
  expect(new RegExp(rule.from.path).test(from)).toBe(true);
  const blocked = new RegExp(rule.to.path);
  expect(blocked.test(allowed)).toBe(false);
  expect(blocked.test('libs/models/src/index.ts')).toBe(true);
  expect(blocked.test('libs/another-backend/src/index.ts')).toBe(true);
}

it.each([
  ['events-are-independent', 'libs/events/src/index.ts', 'libs/events/src/data.ts'],
  ['web-only-uses-browser-contracts', 'apps/web/src/main.ts', 'libs/protocol/src/index.ts'],
])('%s also rejects model and future backend imports', checksLibraryBoundary);
