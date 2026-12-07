import { createRequire } from 'node:module';
import { expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const configuration = require('../.dependency-cruiser.cjs');

function checksEventEntrypoints(rule) {
  return rule.name === 'public-entry-only-libs-events';
}

function allowsTheSharedFailureContract() {
  const rule = configuration.forbidden.find(checksEventEntrypoints);
  expect(rule?.severity).toBe('error');
  const publicEntrypoints = new RegExp(rule.to.pathNot);
  expect(publicEntrypoints.test('libs/events/src/bridge-failure-reason.ts')).toBe(true);
  expect(publicEntrypoints.test('libs/events/src/data.ts')).toBe(false);
}

it('allows the public bridge failure contract and refuses private event modules',
  allowsTheSharedFailureContract);

function allowsTheSharedMemoryContract() {
  const rule = configuration.forbidden.find(checksEventEntrypoints);
  expect(rule?.severity).toBe('error');
  const publicEntrypoints = new RegExp(rule.to.pathNot);
  expect(publicEntrypoints.test('libs/events/src/memory-recall.ts')).toBe(true);
  expect(publicEntrypoints.test('libs/events/src/memory.ts')).toBe(false);
}

it('allows the public Memory recall contract and refuses private Memory event modules',
  allowsTheSharedMemoryContract);
