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
