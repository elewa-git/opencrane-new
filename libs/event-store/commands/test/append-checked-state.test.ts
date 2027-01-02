import { expect, test, vi } from 'vitest';
import { appendCheckedState } from '../src/append-checked-state.ts';
import type { AppendCommand } from '@opencrane/event-store/models/append-command';
import type { AppendResult } from '@opencrane/event-store/models/append-result';

function request() {
  return {
    event: { id: 'original' },
    expectedSequence: 1,
    expectedGlobalSequence: 4,
    deadline: performance.now() + 2000,
  };
}

function fixture() {
  const append = vi.fn<(command: AppendCommand) => Promise<AppendResult>>();
  append.mockResolvedValueOnce({ status: 'conflict' });
  append.mockResolvedValue({ status: 'appended', sequence: 7 });
  const head = vi.fn().mockResolvedValue(6);
  const unchanged = vi.fn().mockResolvedValue(true);
  return { append, head, unchanged };
}

async function checksOnRetry() {
  const store = fixture();
  const command = request();
  const result = await appendCheckedState(store, command, store.unchanged);
  expect(result).toEqual({ status: 'appended', sequence: 7 });
  expect(store.unchanged).toHaveBeenCalledTimes(2);
  expect(store.head).toHaveBeenCalledWith(undefined, command.deadline);
  expect(store.append).toHaveBeenNthCalledWith(1, command);
  expect(store.append).toHaveBeenNthCalledWith(2, { ...command, expectedGlobalSequence: 6 });
}

test('checks again before retrying at a later log position with the original deadline', checksOnRetry);

async function refusesChangedAccess() {
  const store = fixture();
  store.unchanged.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
  const result = await appendCheckedState(store, request(), store.unchanged);
  expect(result.status).toBe('conflict');
  expect(store.append).toHaveBeenCalledTimes(1);
}

test('stops before the second append when access changes', refusesChangedAccess);

async function refusesUnchangedPosition() {
  const store = fixture();
  store.head.mockResolvedValue(4);
  const result = await appendCheckedState(store, request(), store.unchanged);
  expect(result.status).toBe('conflict');
  expect(store.append).toHaveBeenCalledTimes(1);
}

test('does not retry a conflict at the same position', refusesUnchangedPosition);

async function respectsDeadline() {
  const store = fixture();
  const command = { ...request(), deadline: 0 };
  const result = await appendCheckedState(store, command, store.unchanged);
  expect(result.status).toBe('unavailable');
  expect(store.append).not.toHaveBeenCalled();
  expect(store.unchanged).not.toHaveBeenCalled();
}

test('does not start an expired check', respectsDeadline);
