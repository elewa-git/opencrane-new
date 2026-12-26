/** @file Check the lifetime of a desktop ticket, its permission checks and its timing reports. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { timeStage } from '@opencrane/computers-viewing/timing';
import { ViewSessions } from '../../../../src/computers/viewing/view-sessions.ts';
import { LiveViewSession } from '../../../../src/computers/viewing/view-session.ts';

const ticketLimit = 1024;
const signInLifetimeMs = 600_000;
const ticketLifetimeMs = 15_000;
const viewLimitMs = 120_000;

/** Start each ticket test at the beginning of the simulated session. */
function useFakeClock()
{
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance', 'Date'] });
  vi.setSystemTime(0);
}

/** Release the simulated clock even after a failed assertion. */
function restoreClock()
{
  vi.useRealTimers();
}

beforeEach(useFakeClock);
afterEach(restoreClock);

/** Keep a private provider failure out of the timing report. */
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

/** Give each ticket its own session with an otherwise identical member identity. */
function ticketIdentity(index: number)
{
  return {
    cookie: 'session-cookie',
    memberId: 'member',
    conversationId: 'conversation',
    sessionId: `session-${index}`,
  };
}

/**
 * Reserve every available ticket and return the next attempt.
 * The caller can advance time before using it to test expiry.
 */
function nextTicketAtCapacity()
{
  const sessions = new ViewSessions();
  for (let index = 0; index < ticketLimit; index++) {
    sessions.issueTicket(ticketIdentity(index), signInLifetimeMs);
  }

  /** Ask for one more ticket against the existing pool. */
  function issueNext()
  {
    return sessions.issueTicket(ticketIdentity(ticketLimit), signInLifetimeMs);
  }
  return issueNext;
}

/** Keep a full pool from accepting a further reservation. */
function refusesTicketAtCapacity()
{
  const issue = nextTicketAtCapacity();
  const attempt = expect(issue);
  attempt.toThrow('View capacity');
}

it('refuses a ticket after retaining 1,024 unused tickets', refusesTicketAtCapacity);

/** Check that expired reservations release their slots without a successful login. */
function reusesExpiredTickets()
{
  const issue = nextTicketAtCapacity();
  vi.setSystemTime(ticketLifetimeMs);
  const attempt = expect(issue);
  attempt.not.toThrow();
}

it('prunes expired unused tickets before admitting another ticket', reusesExpiredTickets);

/** Check the exact expiry boundary independently of the sign-in time. */
async function limitsViewingTime()
{
  const sessions = new ViewSessions();
  const key = sessions.issueTicket(ticketIdentity(0), signInLifetimeMs);
  const ticket = sessions.takeTicket(key);
  if (!ticket)
    throw new Error('Missing issued ticket');

  const stopped = vi.fn();
  const timing = vi.fn();
  const computer = { assistantId: 'assistant', computerId: 'desktop', generation: 1 };
  /** Keep the viewer authorised for the same Computer until the session times out. */
  function check()
  {
    return Promise.resolve(computer);
  }
  /** Simulate opening the desktop without a live connection. */
  function openDesktop()
  {
    // Only the expiry callback is needed here.
  }
  const steps = { check, openDesktop, stop: stopped };
  const session = new LiveViewSession(computer, ticket.expires, timing, steps);
  session.start();
  await vi.advanceTimersByTimeAsync(viewLimitMs - 1);
  const before = expect(stopped);
  before.not.toHaveBeenCalled();

  await vi.advanceTimersByTimeAsync(1);
  const after = expect(stopped);
  after.toHaveBeenCalledExactlyOnceWith('expired');
}

it('caps viewing at two minutes when sign-in lasts longer', limitsViewingTime);
