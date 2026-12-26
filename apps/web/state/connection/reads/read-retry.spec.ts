import { afterEach, expect, it, vi } from 'vitest';

import { waitForRead } from './read-retry';

function _restoreTimers(): void
{
  vi.useRealTimers();
}

afterEach(_restoreTimers);

/** The chat session checks its own revision between reads. */
async function _waitForProjection(): Promise<void>
{
  vi.useFakeTimers();
  const resume = vi.fn<() => void>();
  const waiting = waitForRead(200).then(resume);
  await vi.advanceTimersByTimeAsync(199);
  expect(resume).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  await waiting;
  expect(resume).toHaveBeenCalledOnce();
}

/** Closing a screen releases its timer before a pending retry is due. */
async function _cancelWait(): Promise<void>
{
  vi.useFakeTimers();
  const request = new AbortController();
  const waiting = waitForRead(200, request.signal);
  request.abort();
  await waiting;
  expect(vi.getTimerCount()).toBe(0);
}

it('waits one read interval when the caller owns cancellation', _waitForProjection);
it('stops waiting when the caller cancels the request', _cancelWait);
