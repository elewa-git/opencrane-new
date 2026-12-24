/** @file Check the lifetime of a desktop ticket, its permission checks and its timing reports. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { timeStage } from '@opencrane/computers-viewing/timing';
import { ViewSessions } from '../src/computers/viewing/view-sessions.ts';
import { LiveViewSession } from '../src/computers/viewing/view-session.ts';

function useFakeClock() {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance', 'Date'] });
  vi.setSystemTime(0);
}

beforeEach(useFakeClock);
afterEach(function restoreClock() { vi.useRealTimers(); });

async function preservesFailure()
{
  const reason = { detail: 'private upstream reply' };
  const onFailure = vi.fn<(error: Error | undefined, elapsedMs: number) => void>();
  const onSuccess = vi.fn<(elapsedMs: number) => void>();

  const rejectRequest = vi.fn<() => Promise<void>>();
  rejectRequest.mockRejectedValueOnce(reason);

  const result = timeStage(rejectRequest, undefined, onSuccess, onFailure);
  const rejected = expect(result).rejects;
  await rejected.toBe(reason);
  const failure = expect(onFailure);
  failure.toHaveBeenCalledExactlyOnceWith(undefined, 0);
  const success = expect(onSuccess);
  success.not.toHaveBeenCalled();
}

it('keeps a non-error failure with the caller and reports only the duration', preservesFailure);

function ticketIdentity(index: number) {
  return {
    cookie: 'session-cookie',
    memberId: 'member',
    conversationId: 'conversation',
    sessionId: `session-${index}`,
  };
}

it('refuses a ticket after retaining 1,024 unused tickets', () => {
  const sessions = new ViewSessions();
  for (let index = 0; index < 1024; index++) {
    sessions.issueTicket(ticketIdentity(index), 600_000);
  }

  expect(() => sessions.issueTicket(ticketIdentity(1024), 600_000))
    .toThrow('View capacity');
});

it('prunes expired unused tickets before admitting another ticket', () => {
  const sessions = new ViewSessions();
  for (let index = 0; index < 1024; index++) {
    sessions.issueTicket(ticketIdentity(index), 600_000);
  }

  vi.setSystemTime(15_000);

  expect(() => sessions.issueTicket(ticketIdentity(1024), 600_000)).not.toThrow();
});

it('caps viewing at two minutes when sign-in lasts longer', async () => {
  const sessions = new ViewSessions();
  const key = sessions.issueTicket(ticketIdentity(0), 600_000);
  const ticket = sessions.takeTicket(key);
  if (!ticket) throw new Error('Missing issued ticket');

  const stopped = vi.fn();
  const timing = vi.fn();
  const computer = { assistantId: 'assistant', computerId: 'desktop', generation: 1 };
  const steps = {
    check: function check() { return Promise.resolve(computer); },
    openDesktop: function openDesktop() {},
    stop: stopped,
  };
  const session = new LiveViewSession(computer, ticket.expires, timing, steps);

  session.start();
  await vi.advanceTimersByTimeAsync(119_999);
  expect(stopped).not.toHaveBeenCalled();

  await vi.advanceTimersByTimeAsync(1);

  expect(stopped).toHaveBeenCalledExactlyOnceWith('expired');
});
