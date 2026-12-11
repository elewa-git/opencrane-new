import { beforeEach, expect, it, vi } from 'vitest';
import Fastify from 'fastify';
import { registerMemoryMcp } from '../src/memory/mcp.ts';
import { testAuthConfig } from './support/test-auth-config.ts';

const warning = vi.hoisted(function warningSpy() {
  return vi.fn();
});
const information = vi.hoisted(function informationSpy() {
  return vi.fn();
});

vi.mock('@opencrane/observability', function observability() {
  function createLogger() {
    return { warn: warning, info: information };
  }
  return { createLogger };
});

import { logInitialMemoryRefusal, logMemoryToolRefusal, measureMemoryOperation }
  from '../src/memory/initial-refusal.ts';

beforeEach(function clearWarnings() {
  warning.mockClear();
  information.mockClear();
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

function privateToolError() {
  const cause = new Error('Memory input changed');
  const error = new Error('Private fact and token: do not log', { cause });
  Object.assign(error, { token: 'private-token', fact: 'private-fact' });
  logMemoryToolRefusal(error, 'execute');
  const expected = { event: 'memory.tool_refused', stage: 'execute', reason: 'input_changed' };
  expect(warning).toHaveBeenCalledExactlyOnceWith(expected, 'Memory tool refused');
  warning.mockClear();
  logMemoryToolRefusal(new Error('Private token: do not log'), 'prepare');
  const unknown = { event: 'memory.tool_refused', stage: 'prepare', reason: 'unexpected_error' };
  expect(warning).toHaveBeenCalledExactlyOnceWith(unknown, 'Memory tool refused');
}
it('logs a fixed tool refusal without private error details', privateToolError);

function appendRefusal() {
  logMemoryToolRefusal(new Error('Memory evidence conflict'), 'execute');
  const conflict = { event: 'memory.tool_refused', stage: 'execute', reason: 'evidence_conflict' };
  expect(warning).toHaveBeenCalledExactlyOnceWith(conflict, 'Memory tool refused');
  warning.mockClear();
  logMemoryToolRefusal(new Error('Memory evidence unavailable'), 'execute');
  const unavailable = { ...conflict, reason: 'evidence_unavailable' };
  expect(warning).toHaveBeenCalledExactlyOnceWith(unavailable, 'Memory tool refused');
}
it('distinguishes a conflicting evidence append from an unavailable append', appendRefusal);

async function measuresFailedOperation() {
  const clock = vi.spyOn(performance, 'now');
  clock.mockReturnValueOnce(100).mockReturnValueOnce(175);
  const failure = new Error('Private fact and token: do not log');
  Object.assign(failure, { token: 'private-token' });
  function fail() {
    return Promise.reject(failure);
  }
  try {
    await expect(measureMemoryOperation('loaded_dependencies', fail)).rejects.toBe(failure);
    const expected = { event: 'memory.operation', operation: 'loaded_dependencies',
      durationMs: 75, outcome: 'refused', reason: 'unexpected_error' };
    expect(warning).toHaveBeenCalledExactlyOnceWith(expected, 'Memory operation finished');
  } finally {
    clock.mockRestore();
  }
}
it('times a failed Memory operation without logging its private error', measuresFailedOperation);

async function measuresCompletedOperation() {
  const clock = vi.spyOn(performance, 'now');
  clock.mockReturnValueOnce(100).mockReturnValueOnce(125);
  const result = { privateFact: 'Do not log this result' };
  function complete() {
    return Promise.resolve(result);
  }
  try {
    expect(await measureMemoryOperation('append', complete)).toBe(result);
    const expected = { event: 'memory.operation', operation: 'append',
      durationMs: 25, outcome: 'complete' };
    expect(information).toHaveBeenCalledExactlyOnceWith(expected, 'Memory operation finished');
    expect(warning).not.toHaveBeenCalled();
  } finally {
    clock.mockRestore();
  }
}
it('times a completed Memory operation without logging its private result', measuresCompletedOperation);

async function logsMcpRefusal(stage: 'prepare' | 'execute') {
  const app = Fastify();
  registerMemoryMcp(app, testAuthConfig());
  const url = stage === 'prepare' ? '/mcp/memory/server/prepare' : '/mcp/memory/server';
  try {
    const request = { method: 'POST' as const, url, payload: {} };
    const response = await app.inject(request);
    expect(response.statusCode).toBe(403);
    expect(response.json()).toEqual({ status: 'refused' });
    const expected = { event: 'memory.tool_refused', stage, reason: 'projection_unavailable' };
    expect(warning).toHaveBeenCalledExactlyOnceWith(expected, 'Memory tool refused');
  } finally {
    await app.close();
  }
}
it.each(['prepare', 'execute'] as const)('logs the safe reason for an MCP %s refusal',
  logsMcpRefusal);

function mcpUnavailable(wrapped: boolean) {
  const cause = new Error('MCP context unavailable');
  let error = cause;
  if (wrapped) {
    error = new Error('memory_context_unavailable', { cause });
  }
  logInitialMemoryRefusal(error, 'load');
  const expected = { event: 'memory.initial_refused', stage: 'load',
    reason: 'mcp_context_unavailable' };
  expect(warning).toHaveBeenCalledExactlyOnceWith(expected, 'Initial personal Memory refused');
}
it.each([false, true])('names an unavailable MCP catalogue (wrapped: %s)', mcpUnavailable);
