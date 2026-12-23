import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const configuration = require('../.dependency-cruiser.cjs');
const eventsSource = existsSync('libs/events/main/src') ? 'libs/events/main/src/' : 'libs/events/src/';

function checksEventEntrypoints(rule) {
  return rule.name === 'public-entry-only-libs-events';
}

function allowsTheSharedFailureContract() {
  const rule = configuration.forbidden.find(checksEventEntrypoints);
  expect(rule?.severity).toBe('error');
  const publicEntrypoints = new RegExp(rule.to.pathNot);
  expect(publicEntrypoints.test(eventsSource + 'bridge-failure-reason.ts')).toBe(true);
  expect(publicEntrypoints.test(eventsSource + 'data.ts')).toBe(false);
}

it('allows the public bridge failure contract and refuses private event modules',
  allowsTheSharedFailureContract);

function allowsTheSharedMemoryContract() {
  const rule = configuration.forbidden.find(checksEventEntrypoints);
  expect(rule?.severity).toBe('error');
  const publicEntrypoints = new RegExp(rule.to.pathNot);
  expect(publicEntrypoints.test(eventsSource + 'memory-recall.ts')).toBe(true);
  expect(publicEntrypoints.test(eventsSource + 'memory.ts')).toBe(false);
}

it('allows the public Memory recall contract and refuses private Memory event modules',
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
