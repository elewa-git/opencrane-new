import { beforeEach, expect, it, vi } from 'vitest';

const warning = vi.hoisted(function warningSpy() {
  return vi.fn();
});

vi.mock('@opencrane/observability', function observability() {
  function createLogger() {
    return { warn: warning };
  }
  return { createLogger };
});

import { logInitialMemoryRefusal } from '../src/memory/initial-refusal.ts';

beforeEach(function clearWarnings() {
  warning.mockClear();
});

it('logs a fixed access refusal reason through wrapped errors', function knownRefusal() {
  const cause = new Error('Authority snapshot expired');
  const error = new Error('memory_context_unavailable', { cause });
  logInitialMemoryRefusal(error, 'load');
  expect(warning).toHaveBeenCalledExactlyOnceWith(
    { event: 'memory.initial_refused', stage: 'load', reason: 'access_check_expired' },
    'Initial personal Memory refused',
  );
});

it('never logs unexpected error text or attached private values', function privateError() {
  const error = new Error('Private fact and token: do not log');
  Object.assign(error, { token: 'private-token', key: 'private-key' });
  logInitialMemoryRefusal(error, 'prepare');
  expect(warning).toHaveBeenCalledExactlyOnceWith(
    { event: 'memory.initial_refused', stage: 'prepare', reason: 'unexpected_error' },
    'Initial personal Memory refused',
  );
});

it('names a release refusal without exposing a private consumer error', function consumerError() {
  const cause = new Error('Private fact and token: do not log');
  const error = new Error('Initial Memory consumer refused', { cause });
  logInitialMemoryRefusal(error, 'release');
  const expected = { event: 'memory.initial_refused', stage: 'release',
    reason: 'consumer_refused' };
  expect(warning).toHaveBeenCalledExactlyOnceWith(expected, 'Initial personal Memory refused');
});

it('keeps a specific release reason through a generic inner refusal', function wrappedRefusal() {
  const cause = new Error('memory_context_unavailable');
  const error = new Error('Initial Memory release expired', { cause });
  logInitialMemoryRefusal(error, 'release');
  const expected = { event: 'memory.initial_refused', stage: 'release',
    reason: 'release_access_expired' };
  expect(warning).toHaveBeenCalledExactlyOnceWith(expected, 'Initial personal Memory refused');
});
