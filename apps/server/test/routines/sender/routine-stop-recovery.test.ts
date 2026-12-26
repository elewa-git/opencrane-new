/** @file Check how a running Routine stops and how saved evidence permits recovery. */

import assert from 'node:assert/strict';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { WebSocket } from 'ws';

import { until } from '@opencrane/authz/testing';
import { foldRoutineHistory } from '@opencrane/authz/routines';
import { memberAuthorisation } from '@opencrane/authz/members';
import { foldRoutine, type RoutineState } from '@opencrane/events/routine-fold';
import { rootTotals } from '@opencrane/models/root-budget';
import { priceTableId } from '@opencrane/models-pricing';
import { history } from '@opencrane/event-store/event-history';
import type { StoredEvent } from '@opencrane/event-store/contract';

import { routineEvent as record } from '../../support/routines/history/routine-event.ts';
import { conversationId, input, selection, turnId } from '../../support/routines/sender-identity.ts';
import { sendWithFixtureTime } from '../../support/routines/delivery/routine-sender-clock.ts';
import { finishRoutine } from '../../../src/routines/recovery/routine-finish.ts';
import { routineLifecycle } from '../../../src/routines/recovery/routine-lifecycle.ts';
import { routineBridge } from '../../../src/routines/delivery/routine-bridge.ts';
import { applyRoutineStop } from '../../../src/routines/recovery/routine-stop-budget.ts';
import { joinedMember } from '../../../../../libs/authz/main/test/routine-fixture.ts';
import * as credentials from '../../../src/chat/credentials/turn-credentials.ts';
import {
  nats, binding, actor, preparedComputer, frameSchema, restartBudgetActor, loseWorker,
  onProjection, forbidden, advanceFixtureTime, apply, projectionComplete, setup,
  cleanup, requireLifecycleLeader,
} from '../../support/routines/sender-fixture.ts';
import {
  admit, inspect, changes, sender, startRunning,
} from '../../support/routines/sender-admission.ts';
import {
  saveProhibition, pollRoutine, interruptedOnce, runningNeighbour,
  expectInterruptedRoutine,
} from '../../support/routines/sender-prohibition.ts';
import {
  savedCompanySuccess, completedNativeTurn,
} from '../../support/routines/sender-company-result.ts';
import {
  AccessRole, ActorId, SharedEvent, SessionFrame, Execution, MessageField,
} from '../../conversations/examples.ts';

const assistantResource = 'assistant';
/** Keep an unresolved send distinct from a confirmed start. */
const unconfirmedSend = 'unknown';
const ordersStream = 'routine-orders';
const releaseAuthorised = 'routine.run_send_release_authorised';
const sentTurn = 'sent';
const stopWork = 'Stop';
const sendFrame = 'send';
const changedPayer = 'payer';
const pauseWork = 'Pause';
const retireWork = 'Retire';
const lostAccess = 'Access';
const deniedAdmission = 'Denied';
const expiredApproval = 'Expired';
const adminChange = 'Admin';
const runFinished = 'routine.run_finished';
const successfulRun = 'succeeded';
const budgetSettled = 'budget.settled';
const toolFinished = 'agent.tool_call_finished';
const unconfirmedResponse = 'unknown_response';
const missingSettlement = 'missing_settlement';
const wrongPermit = 'unmatched_permit';
const groupBudget = 'paying_group';
const salesTeam = 'sales';
const salesAssistant = 'sales-assistant';
const cleanupFailure = 'cleanup';
const outputCleared = 'private_output_cleared';
const generationChange = 'generation';
const threadChange = 'thread';
const requesterChange = 'requester';
const stopFrame = 'stop';
const slowRead = 'slow';
const readError = 'error';
const routinePaused = 'routine.paused';
const terminalClosure = 'terminal';
const timeoutCase = 'timeout';
const lostConnection = 'connection loss';
const computerClosed = 'computer.turn_closed';
const confirmedRun = 'confirmed';
const ownershipChange = 'ownership';
const interruptedRun = 'interrupted';
const budgetStopped = 'budget.root_stopped';
const settledRun = 'settled';
const providerReceipt = 'provider_receipt';
const routineStop = 'routine_stop';
const installation = 'test';
const budgetStream = 'budget-test';
const computerStream = 'computer-sales-assistant';
const ordersRoutine = 'orders';
const routineOccurrence = 'occurrence';
const finishRefusal = { message: /Routine finish refused/u };

type BridgeFrame = string | Buffer | Uint8Array;
type FrameSink = { send(data: BridgeFrame, options: { binary?: boolean }): void };

const proposedEvent = z.object({ type: z.string() });
beforeEach(setup);
afterEach(cleanup);

/** Use one fresh sender for the prepared Computer. */
function sendOnce(wake: Parameters<ReturnType<typeof sender>['send']>[0])
{
  const attempt = sender();
  return attempt.send(wake);
}

/** Apply a prohibition to a running Routine and inspect its interruption. */
async function runningProhibition(
  kind: typeof stopWork | typeof pauseWork | typeof retireWork | typeof lostAccess | typeof deniedAdmission | typeof expiredApproval | typeof adminChange,
)
{
  await startRunning();
  await saveProhibition(kind);
  const observed = performance.now();
  await pollRoutine();
  function interrupted()
  {
    const interruptedThreadsCheck = expect(preparedComputer.interruptedThreads);
    interruptedThreadsCheck.toEqual([selection.threadId]);
  }
  await vi.waitFor(interrupted);
  assert.ok(performance.now() - observed < 2000);
  await Promise.all([pollRoutine(), pollRoutine()]);
  interrupted();
  const link = await preparedComputer.wake();
  assert.equal(link.socket.readyState, link.socket.OPEN);
  assert.equal(preparedComputer.closedSessions, 0);
  const rows = await history(nats.store, ordersStream, installation);
  let state: RoutineState | undefined;
  for (const row of rows) state = foldRoutine(state, row.event);
  assert.equal(state?.activeRun?.occurrenceId, routineOccurrence);
  assert.equal(state?.lastRun, null);
}
it.each([stopWork, pauseWork, retireWork, lostAccess, deniedAdmission, expiredApproval, adminChange] as const)(
  'polls saved %s and interrupts only the accepted native routine turn once', runningProhibition);

/** Identify the saved release authorisation for the sender. */
function isRelease(row: StoredEvent)
{
  return row.event.type === releaseAuthorised;
}

/** Select the final result recorded for this run. */
function isFinish(row: StoredEvent)
{
  return row.event.type === runFinished;
}

/** Count the tool result in the private conversation. */
function isToolResult(row: StoredEvent)
{
  return row.event.type === toolFinished;
}

/** Count final charges for the run. */
function isSettlement(row: StoredEvent)
{
  return row.event.type === budgetSettled;
}

/** Require both company evidence and native closure before finishing. */
async function checkedCompanyResultToFinish()
{
  const before = await history(nats.store, ordersStream, installation);
  assert.equal(before.some(isRelease), false);
  await startRunning();
  const released = await history(nats.store, ordersStream, installation);
  assert.equal(released.some(isRelease), true);
  const proof = await savedCompanySuccess();
  const request = { routineId: ordersRoutine, occurrenceId: routineOccurrence,
    terminalEvidence: { eventId: 'missing', position: 1 },
    successEvidence: { requestId: proof.requestId,
      resultReference: proof.resultReference, reservationId: proof.reservationId } };
  await assert.rejects(finishRoutine(nats.store, installation, request, { enabled: true }), finishRefusal);
  request.terminalEvidence = await completedNativeTurn();
  const first = await finishRoutine(nats.store, installation, request, { enabled: true });
  const finishRoutineCheck = expect(await finishRoutine(nats.store, installation, request, { enabled: true }));
  finishRoutineCheck.toEqual(first);
  const rows = await history(nats.store, ordersStream, installation);
  const finished = rows.filter(isFinish);
  assert.equal(finished.length, 1);
  const dataCheck = expect(finished[0]!.event.data);
  dataCheck.toMatchObject({ outcome: successfulRun,
    resultReference: proof.resultReference, settledCents: 260, heldCents: 0 });
  const decisionPosition = await nats.store.head(`decision-${proof.requestId}`);
  const conversationPosition = await nats.store.head(`conversation-${conversationId}`);
  const completedRuns = new Map<string, NonNullable<RoutineState['activeRun']>>();
  let replayed: RoutineState | undefined;
  for (const row of rows) {
    replayed = foldRoutineHistory(replayed, row.event, completedRuns);
  }
  assert.equal(replayed?.activeRun, null);
  const lastRunCheck = expect(replayed?.lastRun);
  lastRunCheck.toMatchObject({ outcome: successfulRun,
    resultReference: proof.resultReference, settledCents: 260 });
  assert.equal(await nats.store.head(`decision-${proof.requestId}`), decisionPosition);
  assert.equal(await nats.store.head(`conversation-${conversationId}`), conversationPosition);
  assert.equal(preparedComputer.sends, 1);
  assert.equal(preparedComputer.starts, 1);
  assert.equal(actor.state.reservations.length, 1);
  const budgetRows = await history(nats.store, budgetStream, installation);
  assert.equal(budgetRows.filter(isSettlement).length, 1);
  const conversationRows = await history(nats.store, `conversation-${conversationId}`, installation);
  assert.equal(conversationRows.filter(isToolResult).length, 1);
  await apply([joinedMember(ActorId.Bob)]);
  const auth = memberAuthorisation(binding, nats.store);
  assert.equal((await auth.conversation(ActorId.Bob, conversationId, 'read')).allowed, false);
}
it('links one checked send to a private result and finished run only after native closure',
  checkedCompanyResultToFinish, 25_000);

/** Reject a response that predates permission to make the call. */
async function responseBeforeCompanyDecision()
{
  await startRunning();
  const proof = await savedCompanySuccess(true);
  const terminalEvidence = await completedNativeTurn();
  const request = { routineId: ordersRoutine, occurrenceId: routineOccurrence, terminalEvidence,
    successEvidence: { requestId: proof.requestId,
      resultReference: proof.resultReference, reservationId: proof.reservationId } };
  await assert.rejects(finishRoutine(nats.store, installation, request, { enabled: true }), finishRefusal);
  const rows = await history(nats.store, ordersStream, installation);
  assert.equal(rows.some(isFinish), false);
}
it('refuses a response saved before its company Allow decision',
  responseBeforeCompanyDecision, 25_000);

/** Hold the run until all required company evidence is present. */
async function incompleteCompanyResult(failure: typeof unconfirmedResponse | typeof missingSettlement |
  typeof wrongPermit)
{
  await startRunning();
  const proof = await savedCompanySuccess(false, failure);
  const terminalEvidence = await completedNativeTurn();
  const request = { routineId: ordersRoutine, occurrenceId: routineOccurrence, terminalEvidence,
    successEvidence: { requestId: proof.requestId,
      resultReference: proof.resultReference, reservationId: proof.reservationId } };
  await assert.rejects(finishRoutine(nats.store, installation, request, { enabled: true }), finishRefusal);
  const rows = await history(nats.store, ordersStream, installation);
  assert.equal(rows.some(isFinish), false);
  assert.equal(actor.state.reservations.length, 1);
}
it.each([unconfirmedResponse, missingSettlement, wrongPermit] as const)(
  'holds a checked run when its company proof has %s', incompleteCompanyResult, 25_000);

/** Change the spending ceiling just before saving the release. */
async function ceilingChangeAtFinalRelease(scope: typeof groupBudget | typeof assistantResource)
{
  const fixtureTime = performance.now();
  const nowSpy = vi.spyOn(performance, 'now');
  nowSpy.mockReturnValue(fixtureTime);
  const append = nats.store.append.bind(nats.store);
  let changed = false;
  async function saveLimitBeforeRelease(...args: Parameters<typeof append>)
  {
    const proposed = proposedEvent.parse(args[0].event);
    if (proposed.type === releaseAuthorised && !changed) {
      changed = true;
      const scopeId = scope === groupBudget ? salesTeam : salesAssistant;
      await actor.configure({ scope, scopeId, ceilingCents: 0, setBy: AccessRole.Admin });
    }
    return append(...args);
  }
  const appendSpy = vi.spyOn(nats.store, 'append');
  appendSpy.mockImplementation(saveLimitBeforeRelease);
  const senderCheck = expect(await sendOnce(preparedComputer.wake));
  senderCheck.toEqual({ status: unconfirmedSend });
  assert.equal(changed, true);
  assert.equal(preparedComputer.sends, 0);
  assert.equal(preparedComputer.starts, 0);
  const rows = await history(nats.store, ordersStream, installation);
  assert.equal(rows.some(isRelease), false);
}
it.each([groupBudget, assistantResource] as const)(
  'refuses a %s ceiling change at the final release before native start',
  ceilingChangeAtFinalRelease, 25_000);
async function retriesRoutineStop(failure: typeof sendFrame | typeof cleanupFailure)
{
  const link = await startRunning();
  const cleared = Promise.withResolvers<z.infer<typeof frameSchema>>();
  function received(raw: Buffer)
  {
    const frame = frameSchema.parse(JSON.parse(raw.toString()));
    if (frame['type'] === outputCleared) {
      cleared.resolve(frame);
    }
  }
  link.socket.on('message', received);
  await saveProhibition(stopWork);
  if (failure === sendFrame) {
    const sendSpy = vi.spyOn(link.socket, 'send');
    sendSpy.mockImplementationOnce(forbidden);
  } else {
    preparedComputer.faults.failRemoval = true;
  }
  await pollRoutine();
  await new Promise<void>(setImmediate);
  if (failure === cleanupFailure) {
    const promiseCheck = expect(await cleared.promise);
    promiseCheck.toMatchObject({ conversationId, turnId,
      threadId: selection.threadId });
  }
  const interruptedThreadsCheck = expect(preparedComputer.interruptedThreads);
  interruptedThreadsCheck.toEqual([]);
  await pollRoutine();
  await vi.waitFor(interruptedOnce);
  assert.equal(link.socket.readyState, link.socket.OPEN);
}
it.each([sendFrame, cleanupFailure] as const)('retries failed routine Stop %s without closing neighbours',
  retriesRoutineStop);

async function delayedNativeStart()
{
  preparedComputer.faults.delayStart = true;
  await startRunning();
  await saveProhibition(pauseWork);
  await pollRoutine();
  const interruptedThreadsCheck = expect(preparedComputer.interruptedThreads);
  interruptedThreadsCheck.toEqual([]);
  preparedComputer.releaseStart();
  await vi.waitFor(interruptedOnce);
  await pollRoutine();
  interruptedOnce();
  assert.equal(preparedComputer.starts, 1);
}
it('cancels a delayed native start reply without executing another turn', delayedNativeStart);

async function boundedPrivateCleanup()
{
  const link = await startRunning();
  await runningNeighbour(link);
  preparedComputer.faults.stallInterrupt = true;
  await saveProhibition(retireWork);
  const observed = performance.now();
  await pollRoutine();
  await vi.waitFor(interruptedOnce);
  const closedThreadsCheck = expect(preparedComputer.closedThreads);
  closedThreadsCheck.toEqual([]);
  function closed()
  {
    const closedThreadsCheck = expect(preparedComputer.closedThreads);
    closedThreadsCheck.toEqual([selection.threadId]);
  }
  await vi.waitFor(closed, { timeout: 12_000 });
  assert.ok(performance.now() - observed >= 10_000);
  assert.ok(performance.now() - observed < 12_000);
  assert.equal(link.socket.readyState, link.socket.OPEN);
  assert.equal(preparedComputer.starts, 2);
  preparedComputer.finish('native-thread-2');
  await link.settled();
}
it('closes only the uncooperative private routine process after ten seconds',
  boundedPrivateCleanup, 20_000);

async function rejectsChangedTarget(change: typeof generationChange | typeof threadChange | typeof requesterChange | typeof changedPayer)
{
  const link = await startRunning();
  await saveProhibition(stopWork);
  if (change === generationChange) {
    await changes('computer');
  } else {
    // Challenge the live connection binding; saved admission remains the authority.
    const root = actor.state.roots[0]!;
    const changed = { ...root, task: 'chat_turn' as const, executionMode: Execution.Restricted };
    if (change === threadChange) {
      changed.threadId = 'replacement-thread';
    }
    if (change === requesterChange) {
      changed.requesterId = ActorId.Bob;
    }
    if (change === changedPayer) {
      changed.payingGroupId = 'billing';
    }
    await link.routines.accept(changed);
  }
  await pollRoutine();
  const interruptedThreadsCheck = expect(preparedComputer.interruptedThreads);
  interruptedThreadsCheck.toEqual([]);
  assert.equal(preparedComputer.closedSessions, 0);
  assert.equal(link.socket.readyState, link.socket.OPEN);
}
it.each([generationChange, threadChange, requesterChange, changedPayer] as const)(
  'does not interrupt a replacement %s binding', rejectsChangedTarget);

async function disconnectedRoutineStop()
{
  const link = await startRunning();
  await saveProhibition(stopWork);
  link.socket.terminate();
  await once(link.socket, 'close');
  await pollRoutine();
  await preparedComputer.restart();
  await pollRoutine();
  assert.equal(preparedComputer.starts, 1);
  const interruptedThreadsCheck = expect(preparedComputer.interruptedThreads);
  interruptedThreadsCheck.toEqual([]);
  const senderCheck = expect(await sendOnce(preparedComputer.wake));
  senderCheck.toEqual({ status: unconfirmedSend });
}
it('lost connection and replay cannot resurrect the prohibited routine', disconnectedRoutineStop);

async function stoppedBeforeGrant()
{
  const link = await preparedComputer.wake();
  const sending = vi.spyOn<FrameSink, 'send'>(link.socket, 'send');
  const send = sending.getMockImplementation()!;
  let held: string | undefined;
  function holdGrant(bytes: BridgeFrame)
  {
    if (typeof bytes === 'string' && bytes.includes('"type":"ack"') && bytes.includes('"token"')) {
      held = bytes;
      return;
    }
    send(bytes, {});
  }
  sending.mockImplementation(holdGrant);
  const sendWithFixtureTimeCheck = expect(await sendWithFixtureTime(sender, preparedComputer.wake));
  sendWithFixtureTimeCheck.toEqual({ status: sentTurn });
  function acknowledged()
  {
    assert.notEqual(held, undefined);
  }
  await vi.waitFor(acknowledged, { timeout: 5000 });
  await saveProhibition(stopWork);
  await pollRoutine();
  function closed()
  {
    assert.equal(preparedComputer.closedSessions, 1);
  }
  await vi.waitFor(closed);
  send(held!, {});
  await pollRoutine();
  assert.equal(preparedComputer.starts, 0);
  const interruptedThreadsCheck = expect(preparedComputer.interruptedThreads);
  interruptedThreadsCheck.toEqual([]);
  assert.equal(link.socket.readyState, link.socket.OPEN);
}
it('Stop before the start grant prevents execution even when the old grant arrives', stoppedBeforeGrant);

async function wrongTerminal()
{
  const link = await startRunning();
  await saveProhibition(stopWork);
  await pollRoutine();
  await vi.waitFor(interruptedOnce);
  preparedComputer.finish(selection.threadId, 'unrelated-completed-turn');
  await new Promise<void>(setImmediate);
  await link.settled();
  assert.equal(preparedComputer.closedSessions, 0);
  preparedComputer.finish(selection.threadId);
  function closed()
  {
    assert.equal(preparedComputer.closedSessions, 1);
  }
  await vi.waitFor(closed);
  await link.settled();
  await pollRoutine();
  interruptedOnce();
}
it('retains Stopping after an unrelated terminal report and ends only the exact native turn',
  wrongTerminal);

async function prohibitionBeforeAdmission()
{
  const link = await preparedComputer.wake();
  const append = nats.store.append.bind(nats.store);
  async function prohibitAfterReport(...args: Parameters<typeof append>)
  {
    const result = await append(...args);
    if (proposedEvent.parse(args[0].event).type === SharedEvent.TurnStarted) {
      await saveProhibition(stopWork);
    }
    return result;
  }
  const appendSpy = vi.spyOn(nats.store, 'append');
  appendSpy.mockImplementation(prohibitAfterReport);
  const senderCheck = expect(await sendOnce(preparedComputer.wake));
  senderCheck.toEqual({ status: unconfirmedSend });
  function closed()
  {
    assert.equal(preparedComputer.closedSessions, 1);
  }
  await vi.waitFor(closed, { timeout: 5000 });
  assert.equal(preparedComputer.starts, 0);
  assert.equal(link.socket.readyState, link.socket.OPEN);
}
it('prohibition before start admission refuses only the routine and keeps the shared bridge',
  prohibitionBeforeAdmission);

/** Clear private output even when completion precedes the stop check. */
async function completedRoutineClearsOutput(kind: typeof stopWork | typeof lostAccess | typeof deniedAdmission | typeof expiredApproval | typeof adminChange)
{
  const link = await startRunning();
  const send = WebSocket.prototype.send.bind(link.socket);
  let stops = 0;
  function holdAcknowledgements(data: BridgeFrame)
  {
    if (typeof data === 'string') {
      const frame = frameSchema.parse(JSON.parse(data));
      if (frame['type'] === SessionFrame.Ack)
        return;
      if (frame['type'] === stopFrame)
        stops++;
    }
    send(data);
  }
  const outgoing = vi.spyOn<FrameSink, 'send'>(link.socket, 'send');
  outgoing.mockImplementation(holdAcknowledgements);
  preparedComputer.channel.notification({ method: 'item/agentMessage/delta',
    params: { threadId: selection.threadId, itemId: 'reply', delta: 'routine-private-canary' } });
  await delay(100);
  await link.settled();
  await saveProhibition(kind);
  preparedComputer.finish(selection.threadId);
  function closed()
  {
    assert.equal(preparedComputer.closedSessions, 1);
  }
  await vi.waitFor(closed);
  await delay(100);
  await link.settled();
  await pollRoutine();
  await delay(100);
  let replayed = false;
  function inspect(raw: Buffer)
  {
    const frameText = raw.toString();
    if (frameText.includes('routine-private-canary'))
      replayed = true;
  }
  link.socket.on('message', inspect);
  send(JSON.stringify({ type: SessionFrame.Resume, since: 0 }));
  await delay(100);
  await link.settled();
  await pollRoutine();
  assert.equal(link.rejection, undefined);
  const responseCheck = expect({ stops, privateTextReplayedAfterProhibition: replayed });
  responseCheck
    .toEqual({ stops: 1, privateTextReplayedAfterProhibition: false });
  const reaction = routineLifecycle(actor, requireLifecycleLeader, { enabled: true });
  await reaction.poll();
  await expectInterruptedRoutine();
}
it.each([stopWork, lostAccess, deniedAdmission, expiredApproval, adminChange] as const)(
  'clears private routine output when completion precedes %s polling',
  completedRoutineClearsOutput);

/** Keep stopping until the Computer confirms private output was cleared. */
async function routineRetriesUntilClearance()
{
  const link = await startRunning();
  const sendSpy = vi.spyOn(link.socket, 'send');
  sendSpy.mockRestore();
  // Bind the original method to the socket that sends each frame below.
  // eslint-disable-next-line @typescript-eslint/unbound-method
  const send = WebSocket.prototype.send;
  let heldReceipt: string | undefined;
  let deliverReceipt: WebSocket['send'] | undefined;
  let stops = 0;
  function holdReceipt(this: WebSocket, data: BridgeFrame)
  {
    if (typeof data === 'string') {
      const frame = frameSchema.parse(JSON.parse(data));
      if (frame['type'] === outputCleared) {
        heldReceipt = data;
        deliverReceipt = send.bind(this);
        return;
      }
      if (frame['type'] === stopFrame)
        stops++;
    }
    send.call(this, data, {});
  }
  const outgoing = vi.spyOn<FrameSink, 'send'>(WebSocket.prototype, 'send');
  outgoing.mockImplementation(holdReceipt);
  await saveProhibition(stopWork);
  preparedComputer.finish(selection.threadId);
  await delay(100);
  await link.settled();
  await pollRoutine();
  await delay(100);
  assert.equal(stops, 1);
  assert.notEqual(heldReceipt, undefined);
  const wrongThread = { type: outputCleared, conversationId,
    turnId, threadId: 'replacement-thread' };
  deliverReceipt!(JSON.stringify(wrongThread), {});
  await delay(100);
  await pollRoutine();
  assert.equal(stops, 2);
  deliverReceipt!(heldReceipt!, {});
  await delay(100);
  await pollRoutine();
  assert.equal(stops, 2);
  assert.equal(link.rejection, undefined);
}
it('retries completed routine clearance until the exact thread receipt arrives',
  routineRetriesUntilClearance);

/** Bound the last access check even when validation fails. */
async function failedProhibitionValidation(failure: typeof slowRead | typeof readError, kind: typeof pauseWork | typeof lostAccess | typeof adminChange)
{
  const link = await startRunning();
  await saveProhibition(kind);
  const read = nats.store.readStream.bind(nats.store);
  let observedAt: number | undefined;
  let validationDeadline: number | undefined;
  let validationStartedAt: number | undefined;
  let delayed = false;
  let validationFinished = false;
  async function* slowValidation(...args: Parameters<typeof read>)
  {
    if (args[0] === ordersStream && args[1] === 1 && observedAt !== undefined && !delayed) {
      delayed = true;
      validationDeadline = args[2];
      validationStartedAt = performance.now();
      if (failure === readError) {
        throw new Error('Evidence history unavailable');
      }
      await delay(2200);
      validationFinished = true;
    }
    for await (const row of read(...args)) {
      if (row.event.type === routinePaused && observedAt === undefined) {
        observedAt = performance.now();
      }
      yield row;
    }
  }
  const reading = vi.spyOn(nats.store, 'readStream');
  reading.mockImplementation(slowValidation);
  await pollRoutine();
  assert.equal(delayed, true);
  assert.notEqual(observedAt, undefined);
  assert.ok(validationDeadline !== undefined);
  assert.ok(validationStartedAt !== undefined);
  assert.ok(validationDeadline - validationStartedAt <= 2000);
  assert.equal(validationFinished, false);
  await vi.waitFor(interruptedOnce);
  assert.ok(performance.now() - observedAt! < 2000);
  if (failure === slowRead) {
    function finished()
    {
      assert.equal(validationFinished, true);
    }
    await vi.waitFor(finished, { timeout: 2500 });
  }
  interruptedOnce();
  assert.equal(link.socket.readyState, link.socket.OPEN);
  reading.mockRestore();
  await pollRoutine();
  await vi.waitFor(interruptedOnce);
}
it.each([[slowRead, pauseWork], [readError, pauseWork], [slowRead, lostAccess], [slowRead, adminChange]] as const)(
  'interrupts the exact routine within two seconds despite %s %s prohibition evidence reads',
  failedProhibitionValidation);

/** Keep the run open until a native closure is saved. */
async function finishWithNativeEvidence(kind: typeof terminalClosure | typeof timeoutCase | typeof lostConnection)
{
  const link = await startRunning();
  await saveProhibition(stopWork);
  const reaction = routineLifecycle(actor, requireLifecycleLeader, { enabled: true });
  await reaction.poll();
  await pollRoutine();
  await vi.waitFor(interruptedOnce);
  if (kind === terminalClosure) {
    preparedComputer.finish(selection.threadId);
  } else if (kind === lostConnection) {
    link.socket.terminate();
    await once(link.socket, 'close');
    await preparedComputer.restart();
  }
  let closure: Awaited<ReturnType<typeof history>>[number] | undefined;
  async function savedClosure()
  {
    const rows = await history(nats.store, computerStream, installation);
    function closesTurn(row: typeof rows[number])
    {
      return row.event.type === computerClosed;
    }
    closure = rows.find(closesTurn);
    assert.notEqual(closure, undefined);
  }
  await vi.waitFor(savedClosure, { timeout: 12_000, interval: 50 });
  await reaction.poll();
  const request = { ...input,
    terminalEvidence: { eventId: closure!.event.id, position: closure!.sequence } };
  function complete()
  {
    return finishRoutine(nats.store, installation, request, { enabled: true });
  }
  if (kind === terminalClosure) {
    const dataCheck = expect(closure!.event.data);
    dataCheck.toMatchObject({ nativeTermination: 'turn_completed' });
    const completed = expect(await complete());
    completed.toMatchObject({ status: confirmedRun });
  } else {
    // Keep process exit withheld after the private transport has closed.
    assert.equal(preparedComputer.runningProcesses.has(selection.threadId), true);
    const dataCheck = expect(closure!.event.data);
    dataCheck.not.toHaveProperty('nativeTermination');
    await assert.rejects(complete(), { message: /^Routine finish refused$/u });
  }
  const rows = await history(nats.store, ordersStream, installation);
  let state: RoutineState | undefined;
  for (const row of rows) state = foldRoutine(state, row.event);
  if (kind === terminalClosure) {
    assert.equal(state?.activeRun, null);
    assert.equal(state?.lastRun?.outcome, interruptedRun);
  } else {
    assert.equal(state?.activeRun?.occurrenceId, routineOccurrence);
    assert.equal(state?.lastRun, null);
  }
}
it.each([terminalClosure, timeoutCase, lostConnection] as const)(
  'finishes only after saved native termination through the bridge: %s', finishWithNativeEvidence,
  25_000);

/** Check activity while the test access projection catches up. */
function delayedFixtureProjection()
{
  function delayProjectionClock()
  {
    advanceFixtureTime(2100);
  }
  function delayProjection()
  {
    onProjection(delayProjectionClock);
  }
  function restoreProjection()
  {
    onProjection(projectionComplete);
  }
  beforeAll(delayProjection);
  afterAll(restoreProjection);

  async function preparesAfterProjection()
  {
    await admit();
    const inspectCheck = expect(await inspect());
    inspectCheck.toMatchObject({ status: unconfirmedSend, executionAvailable: false });
    const rows = await history(nats.store, `conversation-${conversationId}`, installation);
    const types: string[] = [];
    for (const row of rows) types.push(row.event.type);
    const typesCheck = expect(types);
    typesCheck.toEqual([SharedEvent.ConversationCreated, SharedEvent.MessagePosted]);
    assert.equal(actor.state.roots.length, 1);
    assert.equal(actor.state.roots[0]!.allowanceCents, 1000);
    const reservationsCheck = expect(actor.state.reservations);
    reservationsCheck.toEqual([]);
    assert.equal(preparedComputer.nativeStarts, 1);
    assert.equal(preparedComputer.starts, 0);
  }
  it('prepares the sender after fixture projection takes longer than a write deadline',
    preparesAfterProjection);
}
describe('delayed fixture projection', delayedFixtureProjection);

/** Recheck access after preparing a credential. */
async function refusesAfterCredentialPreparation(kind: string)
{
  const acknowledge = credentials.releaseTurnCredentials;
  const originalNow = performance.now.bind(performance);
  async function invalidate(...args: Parameters<typeof acknowledge>)
  {
    await acknowledge(...args);
    if (kind === ownershipChange) {
      loseWorker();
    } else {
      function expired()
      {
        return originalNow() + 10_001;
      }
      const nowSpy = vi.spyOn(performance, 'now');
      nowSpy.mockImplementation(expired);
    }
  }
  const handler = vi.spyOn(credentials, 'releaseTurnCredentials');
  handler.mockImplementationOnce(invalidate);
  const senderCheck = expect(await sendOnce(preparedComputer.wake));
  senderCheck.toEqual({ status: unconfirmedSend });
  function closed()
  {
    return preparedComputer.closedSessions === 1;
  }
  await until(closed);
  const link = await preparedComputer.wake();
  await link.settled();
  assert.equal(preparedComputer.starts, 0);
}
it.each([ownershipChange, 'deadline'])(
  'checks %s after preparing credentials even without a cancellation notification',
  refusesAfterCredentialPreparation);

/** Finish a saved stop using the original record. */
async function savedStopFinishes(kind: typeof stopWork | typeof adminChange | typeof deniedAdmission)
{
  const link = await startRunning();
  await runningNeighbour(link);
  const source = await saveProhibition(kind);
  const reference = { routineId: ordersRoutine, eventId: source.eventId, position: source.position };
  await applyRoutineStop(nats.store, installation, reference, actor, { enabled: true });
  await pollRoutine();
  await vi.waitFor(interruptedOnce);
  const stopCheck = expect(actor.state.roots[0]!.stop);
  stopCheck.toMatchObject({ sourceEventId: source.eventId });
  const before = await history(nats.store, ordersStream, installation);
  assert.notEqual(before.at(-1)!.event.type, runFinished);
  assert.equal(preparedComputer.runningProcesses.has('native-thread-2'), true);
  preparedComputer.finish(selection.threadId);
  async function closed()
  {
    const rows = await history(nats.store, computerStream, installation);
    function terminal(row: typeof rows[number])
    {
      return row.event.type === computerClosed;
    }
    assert.equal(rows.some(terminal), true);
  }
  await vi.waitFor(closed);
  await link.settled();
  await applyRoutineStop(nats.store, installation, reference, actor, { enabled: true });
  const rows = await history(nats.store, ordersStream, installation);
  const atCheck = expect(rows.at(-1)!.event.data);
  atCheck.toMatchObject({ occurrenceId: routineOccurrence,
    outcome: interruptedRun });
  assert.equal(preparedComputer.runningProcesses.has('native-thread-2'), true);
  interruptedOnce();
}
it.each([stopWork, adminChange, deniedAdmission] as const)(
  'saved %s reaction finishes only its terminated turn and leaves its neighbour running',
  savedStopFinishes);

/** Delay acknowledgement while the stop is applied. */
async function stopHeldAcknowledgement(kind: typeof stopWork | typeof adminChange | typeof deniedAdmission)
{
  const held = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const acknowledge = credentials.releaseTurnCredentials;
  async function hold(...args: Parameters<typeof acknowledge>)
  {
    await acknowledge(...args);
    held.resolve();
    await release.promise;
  }
  const releaseTurnCredentialsSpy = vi.spyOn(credentials, 'releaseTurnCredentials');
  releaseTurnCredentialsSpy.mockImplementationOnce(hold);
  const link = await preparedComputer.wake();
  let grants = 0;
  const send = WebSocket.prototype.send.bind(link.socket);
  function recordFrame(bytes: BridgeFrame)
  {
    if (typeof bytes === 'string') {
      const frame = frameSchema.parse(JSON.parse(bytes));
      if (frame['type'] === SessionFrame.Ack && frame['token'] !== undefined)
        grants++;
    }
    send(bytes);
  }
  const outgoing = vi.spyOn<FrameSink, 'send'>(link.socket, 'send');
  outgoing.mockImplementation(recordFrame);
  const sending = sendWithFixtureTime(sender, preparedComputer.wake);
  let stopEventId: string | undefined;
  try {
    await held.promise;
    const saved = await saveProhibition(kind);
    stopEventId = saved.eventId;
    await pollRoutine();
  } finally {
    release.resolve();
  }
  const sendingCheck = expect(await sending);
  sendingCheck.toEqual({ status: unconfirmedSend });
  await link.settled();
  assert.equal(grants, 0);
  assert.equal(preparedComputer.starts, 0);
  const rows = await history(nats.store, ordersStream, installation);
  assert.equal(rows.at(-1)!.event.id, stopEventId);
}
it.each([stopWork, adminChange, deniedAdmission] as const)(
  'saved %s cancels a held start acknowledgement before credentials escape',
  stopHeldAcknowledgement);

/** Resume a stop after losing an event store reply. */
async function restartedStopReaction(failure: typeof budgetStopped | typeof runFinished)
{
  const link = await startRunning();
  const root = actor.state.roots[0]!;
  const call = { requesterId: ActorId.Alice, conversationId, turnId,
    assistantId: salesAssistant, payingGroupId: salesTeam, ...selection,
    model: 'gpt-6.1-sol', priceTableId, contextDigest: '0'.repeat(64) };
  const hold = await actor.beginCall(call, undefined, undefined, root.rootId);
  await actor.uncertain(hold, 'settle_timeout');
  const source = await saveProhibition(stopWork);
  const reference = { routineId: ordersRoutine, eventId: source.eventId, position: source.position };
  const options = { silo: installation, store: nats.store };
  const computer = { computerId: 'computer', assistantId: salesAssistant };
  link.routines = routineBridge(options, computer, link.socket);
  const append = nats.store.append.bind(nats.store);
  let lost = false;
  async function loseFinish(...args: Parameters<typeof append>)
  {
    const result = await append(...args);
    if (proposedEvent.parse(args[0].event).type === failure && !lost) {
      lost = true;
      throw new Error('Lost reply');
    }
    return result;
  }
  const appendSpy = vi.spyOn(nats.store, 'append');
  appendSpy.mockImplementation(loseFinish);
  const reaction = routineLifecycle(actor, requireLifecycleLeader, { enabled: true });
  await reaction.poll();
  await pollRoutine();
  await vi.waitFor(interruptedOnce);
  assert.equal(rootTotals(actor.state, root.rootId).heldCents, 0);
  preparedComputer.finish(selection.threadId);
  function closed()
  {
    assert.equal(preparedComputer.closedSessions, 1);
  }
  await vi.waitFor(closed);
  await link.settled();
  await reaction.poll();
  assert.equal(lost, true);
  vi.restoreAllMocks();
  await preparedComputer.restart();
  restartBudgetActor();
  await actor.start();
  const recovered = routineLifecycle(actor, requireLifecycleLeader, { enabled: true });
  await recovered.poll();
  await applyRoutineStop(nats.store, installation, reference, actor, { enabled: true });
  const before = await nats.store.head();
  await recovered.poll();
  const replay = routineLifecycle(actor, forbidden, { enabled: true, replay: true });
  await replay.poll();
  assert.equal(await nats.store.head(), before);
  const rows = await history(nats.store, ordersStream, installation);

  /** Select the final result recorded for this run. */
  function isFinish(row: typeof rows[number])
  {
    return row.event.type === runFinished;
  }
  assert.equal(rows.filter(isFinish).length, 1);
  const stopCheck = expect(actor.state.roots[0]!.stop);
  stopCheck.toMatchObject({ sourceEventId: source.eventId });
  assert.equal(rootTotals(actor.state, root.rootId).heldCents, 0);
  const budget = await history(nats.store, budgetStream, installation);
  function isStop(row: typeof budget[number])
  {
    return row.event.type === budgetStopped;
  }
  assert.equal(budget.filter(isStop).length, 1);
  const resolution = record('late-cost', `effect-${hold}`, 'effect.resolved', {
    reservationId: hold, permitId: hold, settledCents: 1234, outcome: settledRun,
    resolvedBy: ActorId.Alice, evidence: [{ kind: providerReceipt, reference: 'receipt',
      digest: '0'.repeat(64), amountCents: 1234 }] });
  resolution.principal = { kind: MessageField.Human, id: ActorId.Alice };
  await nats.seed([resolution]);
  await actor.settle(resolution);
  await recovered.poll();
  assert.equal(rootTotals(actor.state, root.rootId).settledCents, 1234);
  const replayedStop = expect(actor.state.roots[0]!.stop);
  replayedStop.toMatchObject({ sourceEventId: source.eventId });
  await assert.rejects(actor.beginCall(call, undefined, undefined, root.rootId), {
    reason: routineStop,
  });
  interruptedOnce();
}
it.each([budgetStopped, runFinished] as const)(
  'recovers Stop and finish after reaction restart and a lost %s reply', restartedStopReaction);

/** Preserve the completed turn when a stopped worker restarts. */
async function completedBeforeStopRecovery()
{
  const link = await startRunning();
  const source = await saveProhibition(stopWork);
  preparedComputer.finish(selection.threadId);
  function closed()
  {
    assert.equal(preparedComputer.closedSessions, 1);
  }
  await vi.waitFor(closed);
  await link.settled();
  const interruptedThreadsCheck = expect(preparedComputer.interruptedThreads);
  interruptedThreadsCheck.toEqual([]);
  await preparedComputer.restart();
  restartBudgetActor();
  await actor.start();
  const reaction = routineLifecycle(actor, requireLifecycleLeader, { enabled: true });
  const append = nats.store.append.bind(nats.store);
  let lost = false;
  async function loseFinishReply(...args: Parameters<typeof append>)
  {
    const result = await append(...args);
    if (proposedEvent.parse(args[0].event).type === runFinished && !lost) {
      lost = true;
      throw new Error('Lost reply');
    }
    return result;
  }
  const appendSpy = vi.spyOn(nats.store, 'append');
  appendSpy.mockImplementation(loseFinishReply);
  await reaction.poll();
  await reaction.poll();
  await expectInterruptedRoutine();
  assert.equal(lost, true);
  vi.restoreAllMocks();
  await nats.stop();
  await nats.restart();
  restartBudgetActor();
  await actor.start();
  const recovered = routineLifecycle(actor, requireLifecycleLeader, { enabled: true });
  await recovered.poll();
  const reference = { routineId: ordersRoutine, eventId: source.eventId, position: source.position };
  const before = await nats.store.head();
  await applyRoutineStop(nats.store, installation, reference, actor, { enabled: true });
  await applyRoutineStop(nats.store, installation, reference, actor, { enabled: true });
  assert.equal(await nats.store.head(), before);
  await expectInterruptedRoutine();
  const stopCheck = expect(actor.state.roots[0]!.stop);
  stopCheck.toMatchObject({ sourceEventId: source.eventId });
  const budget = await history(nats.store, budgetStream, installation);
  function isStop(row: typeof budget[number])
  {
    return row.event.type === budgetStopped;
  }
  assert.equal(budget.filter(isStop).length, 1);
}
it('finishes a turn completed before Stop polling across restart, lost reply and retries',
  completedBeforeStopRecovery);
