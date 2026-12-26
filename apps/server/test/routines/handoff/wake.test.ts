/** @file Check cancellation and deadlines while a Routine wakes a Computer. */

import assert from 'node:assert/strict';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { until } from '@opencrane/authz/testing';
import { history } from '@opencrane/event-store/event-history';
import { resumeComputer } from '@opencrane/computers-lifecycle';

import { createRoutineWake } from '../../../src/chat/routines/routine-wake.ts';
import { SharedEvent } from '../../conversations/examples.ts';
import { RoutineExample } from '../examples.ts';
import {
  nats, stop, preparedComputer, record, setup, cleanup, isResume,
} from './handoff-fixture.ts';

const replacementComputer = 'replacement';
const installation = 'test';
const computerStream = 'computer-sales-assistant';
const computerIdentity = 'computer';
const wakeRefused = { message: /Routine computer unavailable/u };
const wakeCancelled = { message: /Computer wake cancelled/u };

beforeEach(setup);
afterEach(cleanup);

/** Refuse a replacement generation during resume. */
async function replacementDuringWake()
{
  const suspended = record('suspended', computerStream,
    'computer.suspended', { assistantId: RoutineExample.AssistantId, computerId: computerIdentity });
  await nats.seed([suspended]);
  function openRecordedBridge()
  {
    return Promise.resolve(preparedComputer.link);
  }
  const connection = vi.fn(openRecordedBridge);
  const service = createRoutineWake(nats.store, installation, preparedComputer.tokens,
    stop.signal, connection);
  const waiting = service(RoutineExample.AssistantId);
  async function resumed()
  {
    const rows = await history(nats.store, computerStream, installation);
    return rows.some(isResume);
  }
  await until(resumed);
  const replacement = record(replacementComputer, computerStream, SharedEvent.ComputerClaimed,
    { assistantId: RoutineExample.AssistantId, computerId: replacementComputer, generation: 2,
      tokenId: 'token:replacement' });
  const ready = record('replacement-ready', computerStream, SharedEvent.ComputerReady,
    { assistantId: RoutineExample.AssistantId, computerId: replacementComputer, generation: 2 });
  await nats.seed([replacement, ready]);
  await assert.rejects(waiting, wakeRefused);
  const connectionCheck = expect(connection);
  connectionCheck.not.toHaveBeenCalled();
}
it('never connects a replacement generation after a cold wake', replacementDuringWake);

/** Cancel a pending connection before it opens a bridge. */
async function cancelledWake()
{
  const suspended = record('suspended', computerStream,
    'computer.suspended', { assistantId: RoutineExample.AssistantId, computerId: computerIdentity });
  await nats.seed([suspended]);
  function openRecordedBridge()
  {
    return Promise.resolve(preparedComputer.link);
  }
  const connection = vi.fn(openRecordedBridge);
  const service = createRoutineWake(nats.store, installation, preparedComputer.tokens,
    stop.signal, connection);
  const waiting = service(RoutineExample.AssistantId);
  async function resumed()
  {
    const rows = await history(nats.store, computerStream, installation);
    return rows.some(isResume);
  }
  await until(resumed);
  stop.abort();
  await assert.rejects(waiting, wakeRefused);
  const connectionCheck = expect(connection);
  connectionCheck.not.toHaveBeenCalled();
}
it('refuses cancellation during wake without opening a bridge', cancelledWake);

/** Keep cancelled work from saving a resume or issuing a pass. */
async function cancellationInsideResume()
{
  const subject = computerStream;
  const suspended = record('suspended-for-cancellation', subject,
    'computer.suspended', { assistantId: RoutineExample.AssistantId, computerId: computerIdentity });
  await nats.seed([suspended]);
  const originalRead = nats.store.readStream.bind(nats.store);
  const readStarted = Promise.withResolvers<void>();
  const releaseRead = Promise.withResolvers<void>();
  let caller = new AbortController();
  async function* heldRead(stream: string, fromSequence = 1, deadline = Infinity,
    includeConversationCloses = false)
  {
    if (stream === subject) {
      readStarted.resolve();
      await releaseRead.promise;
    }
    yield* originalRead(stream, fromSequence, deadline, includeConversationCloses);
    if (stream === subject)
      caller.abort();
  }
  const readStreamSpy = vi.spyOn(nats.store, 'readStream');
  readStreamSpy.mockImplementation(heldRead);
  const issuedPass = vi.spyOn(preparedComputer.tokens, computerIdentity);
  const append = vi.spyOn(nats.store, 'append');
  // Keep the outer read limit out of this check so the read returns after cancellation.
  const control = { signal: caller.signal, deadline: Infinity };
  const pending = resumeComputer(nats.store, preparedComputer.tokens, installation,
    RoutineExample.AssistantId, undefined, control);
  await readStarted.promise;
  releaseRead.resolve();
  await assert.rejects(pending, wakeCancelled);
  // Check cancellation before the saved silo too, so the post-history check is required.
  caller = new AbortController();
  const changedSiloControl = { signal: caller.signal, deadline: Infinity };
  await assert.rejects(resumeComputer(nats.store, preparedComputer.tokens, RoutineExample.Other,
    RoutineExample.AssistantId, undefined, changedSiloControl), wakeCancelled);
  const rows = await history(nats.store, subject, installation);
  assert.equal(rows.some(isResume), false);
  const appendCheck = expect(append);
  appendCheck.not.toHaveBeenCalled();
  const issuedPassCheck = expect(issuedPass);
  issuedPassCheck.not.toHaveBeenCalled();
}
it('does not save a resume or issue a pass after cancellation during history',
  cancellationInsideResume);

/** Stop a stalled history read at the wake deadline. */
async function resumeHistoryHasDeadline()
{
  const subject = computerStream;
  const suspended = record('suspended-for-deadline', subject, 'computer.suspended',
    { assistantId: RoutineExample.AssistantId, computerId: computerIdentity });
  await nats.seed([suspended]);
  const originalRead = nats.store.readStream.bind(nats.store);
  const releaseRead = Promise.withResolvers<void>();
  async function* heldRead(stream: string, fromSequence = 1, deadline = Infinity,
    includeConversationCloses = false)
  {
    if (stream === subject)
      await releaseRead.promise;
    yield* originalRead(stream, fromSequence, deadline, includeConversationCloses);
  }
  const readStreamSpy = vi.spyOn(nats.store, 'readStream');
  readStreamSpy.mockImplementation(heldRead);
  const append = vi.spyOn(nats.store, 'append');
  const issuePass = vi.spyOn(preparedComputer.tokens, computerIdentity);
  const control = { signal: AbortSignal.timeout(100), deadline: performance.now() + 100 };
  const expected = { computerId: computerIdentity, generation: 1 };
  try {
    await assert.rejects(resumeComputer(nats.store, preparedComputer.tokens, installation,
      RoutineExample.AssistantId, expected, control), Error);
    const appendCheck = expect(append);
    appendCheck.not.toHaveBeenCalled();
    const issuePassCheck = expect(issuePass);
    issuePassCheck.not.toHaveBeenCalled();
  } finally {
    releaseRead.resolve();
  }
}
it('ends a held resume history read at its deadline without saving or issuing',
  resumeHistoryHasDeadline);

/** Limit the time spent waiting for the bridge. */
async function connectionWaitHasWakeDeadline()
{
  const connectionStarted = Promise.withResolvers<void>();
  const releaseConnection = Promise.withResolvers<typeof preparedComputer.link>();
  function connection()
  {
    connectionStarted.resolve();
    return releaseConnection.promise;
  }
  const service = createRoutineWake(nats.store, installation, preparedComputer.tokens,
    stop.signal, connection);
  const pending = service(RoutineExample.AssistantId);
  await connectionStarted.promise;
  try {
    await assert.rejects(pending, wakeRefused);
  } finally {
    releaseConnection.resolve(preparedComputer.link);
  }
}
it('ends a held connection wait within the 20-second wake limit',
  connectionWaitHasWakeDeadline, 25_000);
