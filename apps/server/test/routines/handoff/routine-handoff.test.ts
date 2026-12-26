/** @file Check leadership, spending limits and Computer delivery for a scheduled run. */

import assert from 'node:assert/strict';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { setTimeout as delay } from 'node:timers/promises';
import { z } from 'zod';

import { grantStream } from '@opencrane/authz/members';
import { until } from '@opencrane/authz/testing';
import { isEventStoreUnavailable } from '@opencrane/event-store/nats-connection';
import { foldRoutine } from '@opencrane/events/routine-fold';
import { getEventDefinition } from '@opencrane/events/event-lookup';
import { BudgetActor } from '@opencrane/models/budget-actor';
import { rootTotals } from '@opencrane/models/root-budget';
import { readRootStopEvidence } from '@opencrane/models/root-stop-evidence';
import { history } from '@opencrane/event-store/event-history';
import { routines } from '@opencrane/projections/routines';
import * as turns from '@opencrane/computers-lifecycle/turns';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { savedEventFields } from '@opencrane/events-envelope/testing';

import {
  dispatchRoutineCandidates, withRoutineLeadership, runRoutineScheduler, captureSession,
  holdFixtureClock, withRoutineFixtureClock,
} from '../../../../ops/test/support/routine-handoff.ts';
import {
  dispatchForRelease, observeDispatch, waitForDispatchHandler,
} from '../../support/routines/delivery/routine-dispatch-observation.ts';
import {
  exhaustRoutineBudget, otherBudgetCall,
} from '../../support/routines/delivery/routine-spending.ts';
import { expectRoutineStreamProse } from '../../support/routines/delivery/routine-prose.ts';
import { waitForDuplicateWindow } from '../../support/process/events/duplicate-window.ts';
import { routine } from '../../../../../libs/authz/main/test/routine-fixture.ts';
import * as credentials from '../../../src/chat/credentials/turn-credentials.ts';
import * as routineSession from '../../../src/routines/preparation/routine-session.ts';
import { stopUnconfirmedRoutine } from '../../../src/routines/delivery/routine-delivery-stop.ts';
import {
  createRoutineComposition, createRoutineDelivery,
} from '../../../src/routines/delivery/routine-composition.ts';
import { bindRoutineBudgetOwner } from '../../../src/routines/delivery/routine-delivery-owner.ts';
import { createRoutineWake } from '../../../src/chat/routines/routine-wake.ts';
import {
  AccessRole, ActorId, SharedEvent, SessionFrame, GrantResource,
} from '../../conversations/examples.ts';
import { observeFrames } from '../bridge-frames.ts';
import { RoutineRecord, RoutineExample } from '../examples.ts';
import {
  nats, storage, runner, databaseUrl, leadershipLogger, leadershipLogs,
  dispatchObservation, stop, binding, actor, budgetOwner, wake, preparedComputer,
  proposedEvent, clock, record, forbidden, apply, setup, cleanup, useWake,
  loseBudgetOwnership, setTime, isResume,
} from './handoff-fixture.ts';

const activeRoutine = 'active';
const projectionStageName = 'projection';
const handoffStageName = 'handoff';
const scanStageName = 'scan';
const acquisitionStageName = 'acquire';
const changedLimit = 'ceiling';
const payerLimit = 'payer_ceiling';
const assistantLimit = 'assistant_ceiling';
const reservedBudget = 'reserved';
const settledBudget = 'settled';
const overspend = 'overrun';
const exhaustedBudget = 'exhausted';
const exhaustedGlobally = 'exhausted_global_reason';
const exhaustedPayer = 'exhausted_payer_reason';
const exhaustedAssistant = 'exhausted_assistant_reason';
const exhaustedElsewhere = 'exhausted_other_reason';
const stopRequest = 'stop';
const grantChange = 'grant';
const workerLease = 'leadership';
const expiredDeadline = 'deadline';
const globalBudget = 'global';
const payingGroup = 'paying_group';
const otherAssistant = 'other-assistant';
const assistantResource = 'assistant';
const releaseAuthorised = 'routine.run_send_release_authorised';
const memberResource = 'member';
const unavailableWrite = 'unavailable';
const acceptedWrite = 'appended';
const monitorQuery = 'probe';
const expiredWork = 'expired';
const removedMember = 'removed';
const futureRun = 'future';
const missedRun = 'missed';
const startReport = 'start';
const saveReport = 'save';
const shutdownCase = 'shutdown';
const lostLease = 'lease loss';
const lostSocket = 'socket loss';
const replacementComputer = 'replacement';
const stopRequested = 'routine.run_stop_requested';
const unconfirmedStart = 'start_unconfirmed';
const installation = 'test';
const computerStream = 'computer-sales-assistant';
const budgetStream = 'budget-test';
const salesTeam = 'sales';
const ordersRoutine = 'orders';
const computerIdentity = 'computer';
const firstThread = 'native-1';
const workerIdentityId = 'routine-worker';
const leadershipRefused = { message: /Routine leadership unavailable/u };
const stopEvidenceRefused = { message: /Root stop evidence refused/u };
const exactLeadershipRefusal = { message: /^Routine leadership unavailable$/u };

beforeEach(setup);
afterEach(cleanup);

/** Resume the recorded Computer and wait for it to become ready once. */
async function recordedWake()
{
  const suspended = record('suspended', computerStream,
    'computer.suspended', { assistantId: RoutineExample.AssistantId, computerId: computerIdentity });
  await nats.seed([suspended]);
  let connections = 0;
  function connection(computerId: string, assistantId: string)
  {
    assert.equal(computerId, computerIdentity);
    assert.equal(assistantId, RoutineExample.AssistantId);
    connections++;
    return Promise.resolve(preparedComputer.link);
  }
  const service = createRoutineWake(nats.store, installation, preparedComputer.tokens,
    stop.signal, connection);
  useWake(service);
  const delivery = dispatch();
  async function resumed()
  {
    const rows = await history(nats.store, computerStream, installation);
    return rows.some(isResume);
  }
  await until(resumed);
  const ready = record('ready-after-resume', computerStream, SharedEvent.ComputerReady,
    { assistantId: RoutineExample.AssistantId, computerId: computerIdentity, generation: 1 });
  await nats.seed([ready]);
  await delivery;
  assert.equal(connections, 1);
  await until(preparedComputer.executed);
  assert.equal(preparedComputer.nativeStarts, 1);
}
it('wakes the recorded cold computer through the authenticated bridge once', recordedWake);

/** Identify the saved permission to release a turn. */
function isRelease(row: StoredEvent)
{
  return row.event.type === releaseAuthorised;
}

/** Identify an acknowledgement that grants permission to execute. */
function credentialFrame(frame: z.infer<typeof savedEventFields>)
{
  return frame['type'] === SessionFrame.Ack && frame['token'] !== undefined;
}

type Lease = Parameters<Parameters<typeof withRoutineLeadership>[1]>[0];
type Options = Parameters<typeof createRoutineComposition>[0];
type Handoff = NonNullable<Parameters<typeof dispatchRoutineCandidates>[3]>;
let leaseSignal: AbortSignal;

/** Supply approved company access for a test without credential changes. */
function syntheticCompanyPreflight(run: Parameters<NonNullable<Options['companyPreflight']>>[0],
  computerGeneration: number)
{
  function confirmCurrent()
  {
    return Promise.resolve();
  }
  function confirmCredentialUse(_authorisedVersion: string)
  {
    return Promise.resolve('1');
  }
  const company = { occurrenceId: run.occurrenceId, rootId: run.rootId,
    computerGeneration, configurationDigest: 'a'.repeat(64),
    custodyRecordVersion: '1', confirmCurrent, confirmCredentialUse };
  return Promise.resolve(company);
}

/** Run one scan under the selected leadership and delivery conditions. */
async function dispatchWork(options: Options = { enabled: true }, continuation = false,
  onHandoff?: () => void)
{
  dispatchObservation.phase = projectionStageName;
  await runner.run(routines);
  let progress: Awaited<ReturnType<typeof dispatchRoutineCandidates>> | undefined;
  const identity = { silo: installation, binding, workerId: workerIdentityId, now: clock };
  const companyPreflight = options.companyPreflight ?? syntheticCompanyPreflight;
  const budget = { actor, owner: budgetOwner };
  const production = createRoutineDelivery(nats.store, identity, budget, wake,
    companyPreflight);
  const receive: Handoff = async function receive(due, lease)
  {
    dispatchObservation.phase = handoffStageName;
    onHandoff?.();
    assert.equal(lease.signal, leaseSignal);
    if (options.enabled === true && options.replay !== true) {
      return production(due, lease);
    }
    async function checkCurrent(deadline: number)
    {
      if (lease.signal.aborted) {
        return false;
      }
      const current = await lease.checkCurrent(deadline);
      return current && !lease.signal.aborted;
    }
    const worker = { silo: installation, binding, workerId: workerIdentityId,
      checkCurrent, signal: lease.signal, now: clock };
    const input = { routineId: due.routineId, occurrenceId: due.occurrenceId };
    const attempt = { input, senderAttemptId: due.turnId };
    const invocation = createRoutineComposition({ ...options, companyPreflight },
      nats.store, worker, attempt, actor);
    return invocation.send(wake);
  };
  async function work(lease: Lease)
  {
    dispatchObservation.phase = scanStageName;
    leaseSignal = lease.signal;
    const worker = { ...lease, silo: installation, binding, now: clock };
    progress = await dispatchRoutineCandidates(storage.db, nats.store, worker, receive);
  }
  const leadership = { databaseUrl, silo: installation, signal: stop.signal, logger: leadershipLogger };
  dispatchObservation.phase = acquisitionStageName;
  await withRoutineLeadership(leadership, work);
  if (continuation) {
    const progressCheck = expect(progress);
    progressCheck.toMatchObject({ examined: 1, continuation: { afterRoutineId: ordersRoutine } });
  }
  return progress;
}

/** Observe the dispatch without replacing the clock used by this case. */
function dispatchWithExistingClock(...args: Parameters<typeof dispatchWork>)
{
  const pending = dispatchWork(...args);
  return observeDispatch(dispatchObservation, pending);
}

/** Keep the short access checks separate from time spent waiting on test services. */
function dispatch(...args: Parameters<typeof dispatchWork>)
{
  // Control access-check time while real fixture services reply.
  if (!vi.isFakeTimers())
    holdFixtureClock();
  return dispatchWithExistingClock(...args);
}

/** Wait until projection reads recover after restarting the event store. */
async function projectionReaderReady()
{
  try {
    await nats.reader.head();
    return true;
  } catch (error) {
    if (isEventStoreUnavailable(error)) {
      return false;
    }
    throw error;
  }
}

/** Rebuild the run from its saved events. */
async function runState()
{
  const rows = await history(nats.store, RoutineExample.RoutineStream, installation);
  let state: ReturnType<typeof foldRoutine> | undefined;
  for (const row of rows) {
    state = foldRoutine(state, row.event);
  }
  if (!state) {
    throw new Error('Fixture routine unavailable');
  }
  return state;
}

/** Verify that one delivery produced one turn under one allowance. */
async function assertSingleRun()
{
  const run = (await runState()).activeRun!;
  const conversationSubject = `conversation-${run.conversationId}`;
  const subjects = [conversationSubject, budgetStream, RoutineExample.RoutineStream];
  const counts = new Map<string, number>();
  for (const subject of subjects) {
    const rows = await history(nats.store, subject, installation);
    expectRoutineStreamProse(rows, subject, conversationSubject);
    for (const row of rows) {
      counts.set(row.event.type, (counts.get(row.event.type) ?? 0) + 1);
    }
  }
  for (const type of [RoutineRecord.Due, SharedEvent.ConversationCreated, SharedEvent.MessagePosted,
    'budget.root_allowance_set', 'routine.run_activation_admitted']) {
    assert.equal(counts.get(type), 1);
  }
  const responseCheck = expect(actor.state.roots[0]);
  responseCheck.toMatchObject({ payingGroupId: salesTeam, allowanceCents: 1000 });
  const rootTotalsCheck = expect(rootTotals(actor.state, actor.state.roots[0]!.rootId));
  rootTotalsCheck.toEqual({
    settledCents: 0, heldCents: 0, availableCents: 1000 });
  return run;
}

/** Start exactly once across duplicate delivery and a restart. */
async function reachesNativeThread()
{
  holdFixtureClock();
  const dispatchCheck = expect(await dispatch());
  dispatchCheck.toMatchObject({ examined: 1 });
  await until(preparedComputer.executed);
  const original = await assertSingleRun();
  await waitForDuplicateWindow(nats);
  await nats.stop();
  await nats.restart();
  // Wait for the separate projection connection before reading through it again.
  await until(projectionReaderReady);
  await assert.rejects(dispatch(), leadershipRefused);
  const assertSingleRunCheck = expect(await assertSingleRun());
  assertSingleRunCheck.toEqual(original);
  const executedThreadsCheck = expect(preparedComputer.executedThreads);
  executedThreadsCheck.toEqual([firstThread]);
}
it('hands a checked due to its prepared thread once across duplicate delivery and restart',
  reachesNativeThread);

/** Keep the original occurrence when delivery resumes. */
async function resumesOneSavedDueAfterDeliveryWasDisabled()
{
  holdFixtureClock();
  const observed = vi.fn<() => void>();
  const disabledWake = vi.fn(forbidden);
  useWake(disabledWake);
  await assert.rejects(dispatch({}, false, observed), leadershipRefused);
  assert.equal(observed.mock.calls.length, 1);
  const disabledWakeCheck = expect(disabledWake);
  disabledWakeCheck.not.toHaveBeenCalled();
  const saved = (await runState()).activeRun!;
  assert.match(saved.occurrenceId, /^[0-9a-f]{64}$/u);
  assert.equal(saved.startBy, '2026-10-11T07:01:00.000Z');
  const framesCheck = expect(preparedComputer.frames);
  framesCheck.toEqual([]);

  await waitForDuplicateWindow(nats);
  await nats.stop();
  await nats.restart();
  await until(projectionReaderReady);
  useWake(preparedComputer.wake);
  const dispatchCheck = expect(await dispatch({ enabled: true }, false, observed));
  dispatchCheck.toMatchObject({ examined: 1 });
  await until(preparedComputer.executed);
  const assertSingleRunCheck = expect(await assertSingleRun());
  assertSingleRunCheck.toEqual(saved);
  assert.equal(observed.mock.calls.length, 2);
  assert.equal(preparedComputer.nativeStarts, 1);
  const executedThreadsCheck = expect(preparedComputer.executedThreads);
  executedThreadsCheck.toEqual([firstThread]);
  await assert.rejects(dispatch({ enabled: true }, false, observed), leadershipRefused);
  const assertSingleRunCheckAgain = expect(await assertSingleRun());
  assertSingleRunCheckAgain.toEqual(saved);
  const executedThreadsCheckAgain = expect(preparedComputer.executedThreads);
  executedThreadsCheckAgain.toEqual([firstThread]);
}
it('resumes the saved checked due once after disabled delivery and a broker restart',
  resumesOneSavedDueAfterDeliveryWasDisabled);

/** Reject a competing worker before it can release the turn. */
async function heldLeadershipRefusesBeforeRelease(freezeClock: boolean)
{
  if (freezeClock)
    holdFixtureClock();
  async function holdLock()
  {
    let handedOff = false;
    function handoff()
    {
      handedOff = true;
    }
    const entered = Promise.withResolvers<void>();
    const pending = dispatchWithExistingClock({ enabled: true }, false, handoff);
    await assert.rejects(waitForDispatchHandler(dispatchObservation, entered.promise, pending),
      /Dispatch rejected before turn start; phase=acquire;.*acquire/u);
    await assert.rejects(pending, exactLeadershipRefusal);
    assert.equal(dispatchObservation.outcome, 'rejected');
    assert.equal(dispatchObservation.phase, acquisitionStageName);
    assert.equal(handedOff, false, 'Lock acquisition must refuse before handing off a due');
    const logged = leadershipLogs.lines()[0];
    const loggedCheck = expect(logged);
    loggedCheck.toMatchObject({ phase: acquisitionStageName,
      err: { message: 'Database lock acquisition cancelled or expired' } });
    const rows = await history(nats.store, RoutineExample.RoutineStream, installation);
    const eventTypes: string[] = [];
    for (const row of rows) eventTypes.push(row.event.type);
    const eventTypesCheck = expect(eventTypes);
    eventTypesCheck.not.toContain(RoutineRecord.Due);
    const eventTypesCheckAgain = expect(eventTypes);
    eventTypesCheckAgain.not.toContain(releaseAuthorised);
    const framesCheck = expect(preparedComputer.frames);
    framesCheck.toEqual([]);
  }
  // Keep a real competing session locked until dispatch has exceeded its one-second limit.
  await storage.db.lock!('routine-leader:test', holdLock);
}
it.each([false, true])(
  'distinguishes lock acquisition refusal from the final release (clock frozen: %s)',
  heldLeadershipRefusesBeforeRelease);

type ReleaseChange = typeof changedLimit | typeof payerLimit | typeof assistantLimit |
  typeof reservedBudget | typeof settledBudget | typeof overspend | typeof exhaustedBudget | typeof exhaustedGlobally |
  typeof exhaustedPayer | typeof exhaustedAssistant | typeof exhaustedElsewhere |
  typeof stopRequest | typeof grantChange | typeof workerLease | typeof expiredDeadline;

/** Use the selected spending limit before allowing delivery. */
async function exhaustLimit(kind: string)
{
  if (kind === exhaustedGlobally) {
    await exhaustRoutineBudget(actor, { scope: globalBudget });
  } else if (kind === exhaustedPayer) {
    await exhaustRoutineBudget(actor, { scope: payingGroup, scopeId: salesTeam });
  } else {
    const assistant = (await runState()).activeRun!.definition.assistantId;
    const scopeId = kind === exhaustedAssistant ? assistant : otherAssistant;
    await exhaustRoutineBudget(actor, { scope: assistantResource, scopeId });
  }
}

/** Change a spending or access condition during the last check. */
async function changeBeforeFinalRelease(kind: ReleaseChange)
{
  let earlierReservation: string | undefined;
  if (kind === settledBudget || kind === overspend) {
    earlierReservation = await actor.beginCall(otherBudgetCall());
  }
  const append = nats.store.append.bind(nats.store);
  let changed = false;
  let releaseResult: Awaited<ReturnType<typeof append>> | undefined;
  async function interruptRelease(...supplied: Parameters<typeof append>)
  {
    const proposed = proposedEvent.parse(supplied[0].event);
    if (proposed.type === releaseAuthorised && !changed) {
      if (kind === changedLimit) {
        const limit = { scope: globalBudget, ceilingCents: 0,
          dailyCeilingCents: 0, setBy: AccessRole.Admin };
        await actor.configure(limit);
      } else if (kind === payerLimit) {
        const limit = { scope: payingGroup, scopeId: salesTeam,
          ceilingCents: 0, setBy: AccessRole.Admin };
        await actor.configure(limit);
      } else if (kind === assistantLimit) {
        const limit = { scope: assistantResource, scopeId: RoutineExample.AssistantId,
          ceilingCents: 0, setBy: AccessRole.Admin };
        await actor.configure(limit);
      } else if (kind === reservedBudget) {
        await actor.beginCall(otherBudgetCall());
      } else if (kind === settledBudget || kind === overspend) {
        const settlement = record('settlement-before-release', budgetStream,
          'budget.settled', { reservationId: earlierReservation,
            permitId: earlierReservation, settledCents: kind === overspend ? 10_001 : 9001 });
        await nats.seed([settlement]);
      } else if (kind === exhaustedBudget) {
        const exhausted = record('exhausted-before-release', budgetStream,
          'budget.exhausted', { scope: assistantResource, scopeId: RoutineExample.AssistantId });
        await nats.seed([exhausted]);
      } else if (kind.startsWith('exhausted_')) {
        await exhaustLimit(kind);
      } else if (kind === stopRequest) {
        const run = (await runState()).activeRun!;
        const example = getEventDefinition(stopRequested)!.example;
        const data = { ...savedEventFields.parse(example), routineId: run.routineId,
          occurrenceId: run.occurrenceId, rootId: run.rootId,
          conversationId: run.conversationId, messageId: run.messageId,
          turnId: run.turnId };
        const stopped = record('stop-before-release', RoutineExample.RoutineStream,
          stopRequested, data);
        await nats.seed([stopped]);
      } else if (kind === grantChange) {
        const data = { resourceType: GrantResource.Model, resourceId: 'gpt-6.1-sol',
          granteeKind: memberResource, granteeId: ActorId.Alice, revokedBy: AccessRole.Admin };
        const revoked = record('revoked-before-release',
          grantStream(GrantResource.Model, 'gpt-6.1-sol'), 'grant.revoked', data);
        await nats.seed([revoked]);
      } else if (kind === expiredDeadline) {
        await vi.advanceTimersByTimeAsync(2001);
      } else {
        stop.abort();
      }
      changed = true;
    }
    const result = await append(...supplied);
    if (proposed.type === releaseAuthorised)
      releaseResult = result;
    return result;
  }
  const appendSpy = vi.spyOn(nats.store, 'append');
  appendSpy.mockImplementation(interruptRelease);
  const shouldRefuse = ![reservedBudget, settledBudget, exhaustedElsewhere].includes(kind);
  await dispatchForRelease(dispatch, shouldRefuse);
  if (!shouldRefuse)
    await until(preparedComputer.executed);
  assert.equal(changed, true, 'The final release change must finish before refusing');
  const expectedStatus = shouldRefuse ? unavailableWrite : acceptedWrite;
  const finalWrite = expect(releaseResult, 'Refusal must come from the final release append');
  finalWrite.toMatchObject({ status: expectedStatus });
  await assertReleaseEffects(kind, shouldRefuse);
}

/** Check the saved release and Computer activity independently. */
async function assertReleaseEffects(kind: ReleaseChange, shouldRefuse: boolean)
{
  function isTurn(frame: z.infer<typeof savedEventFields>)
  {
    return frame['type'] === SessionFrame.Turn;
  }
  assert.equal(preparedComputer.frames.some(isTurn), !shouldRefuse);
  assert.equal(preparedComputer.executedThreads.length > 0, !shouldRefuse);
  if (kind !== stopRequest) {
    const routineRows = await history(nats.store, RoutineExample.RoutineStream, installation);
    assert.equal(routineRows.some(isRelease), !shouldRefuse);
  }
}
it.each([changedLimit, payerLimit, assistantLimit, reservedBudget, settledBudget, overspend,
  exhaustedBudget, exhaustedGlobally, exhaustedPayer,
  exhaustedAssistant, exhaustedElsewhere,
  stopRequest, grantChange, workerLease, expiredDeadline] as const)(
  'checks %s before the final routine release using actual spend',
  changeBeforeFinalRelease);

/** Delay the real leadership monitor while preparing the dispatch. */
async function reachesReleaseAfterSlowMonitor(freezeClock: boolean)
{
  if (freezeClock)
    holdFixtureClock();
  const session = captureSession();
  let delayed = false;
  let heldAfterLatency: boolean | undefined;
  const attemptedTypes: string[] = [];
  let preparationFailed = false;
  const prepare = routineSession.loadRoutinePreparation;
  async function observedPreparation(...args: Parameters<typeof prepare>)
  {
    try {
      return await prepare(...args);
    } catch (error) {
      preparationFailed = true;
      throw error;
    }
  }
  const loadRoutinePreparationSpy = vi.spyOn(routineSession, 'loadRoutinePreparation');
  loadRoutinePreparationSpy.mockImplementation(observedPreparation);
  async function preflight(run: Parameters<typeof syntheticCompanyPreflight>[0],
    generation: number)
  {
    const client = session();
    const query = client.query.bind(client);
    const finished = Promise.withResolvers<void>();
    async function delayedRoundTrip<Parameter>(
      _sql: string, _parameters?: Parameter[], options?: Parameters<typeof query>[2],
    )
    {
      try {
        return await query('SELECT pg_sleep(1.2)', [], options);
      } finally {
        delayed = true;
        finished.resolve();
      }
    }
    // Hold preparation while the real background monitor encounters database latency.
    const querySpy = vi.spyOn(client, 'query');
    querySpy.mockImplementationOnce(delayedRoundTrip);
    await finished.promise;
    const queryOptions = { deadline: performance.now() + 1000 };
    await query('SELECT 1', [], queryOptions);
    heldAfterLatency = !leaseSignal.aborted;
    return syntheticCompanyPreflight(run, generation);
  }
  const append = nats.store.append.bind(nats.store);
  let changed = false;
  let releaseResult: Awaited<ReturnType<typeof append>> | undefined;
  async function stopBeforeRelease(...supplied: Parameters<typeof append>)
  {
    const proposed = proposedEvent.parse(supplied[0].event);
    attemptedTypes.push(proposed.type);
    if (proposed.type === releaseAuthorised) {
      await actor.configure({ scope: globalBudget, ceilingCents: 0, setBy: AccessRole.Admin });
      changed = true;
      releaseResult = await append(...supplied);
      return releaseResult;
    }
    return append(...supplied);
  }
  const appendSpy = vi.spyOn(nats.store, 'append');
  appendSpy.mockImplementation(stopBeforeRelease);
  const options = { enabled: true, companyPreflight: preflight };
  await assert.rejects(dispatchWithExistingClock(options), exactLeadershipRefusal);
  assert.equal(delayed, true, 'The real monitor must encounter the delayed database response');
  assert.equal(heldAfterLatency, true, 'The holder must survive the delayed monitor');
  assert.equal(preparationFailed, false);
  const diagnostic = JSON.stringify({ attemptedTypes, logs: leadershipLogs.lines() });
  assert.equal(changed, true, diagnostic);
  const releaseResultCheck = expect(releaseResult);
  releaseResultCheck.toMatchObject({ status: unavailableWrite });
  function isProbe(record: z.infer<typeof savedEventFields>)
  {
    return record['phase'] === monitorQuery;
  }
  const logRows = z.array(savedEventFields);
  const records = logRows.parse(leadershipLogs.lines());
  const probe = records.find(isProbe);
  const probeCheck = expect(probe);
  probeCheck.toMatchObject({ phase: monitorQuery, err: { message: 'Query read timeout' } });
  await assertReleaseEffects(changedLimit, true);
}
it.each([false, true])(
  'reaches the final release after a slow real monitor (clock frozen: %s)',
  reachesReleaseAfterSlowMonitor);

/** Ignore a limit change outside the selected payer. */
async function unrelatedCeilingDoesNotStopRelease()
{
  const fixedTime = performance.now();
  const nowSpy = vi.spyOn(performance, 'now');
  nowSpy.mockReturnValue(fixedTime);
  const append = nats.store.append.bind(nats.store);
  let changed = false;
  async function changeOtherGroup(...supplied: Parameters<typeof append>)
  {
    const proposed = proposedEvent.parse(supplied[0].event);
    if (proposed.type === releaseAuthorised && !changed) {
      changed = true;
      const limit = { scope: payingGroup, scopeId: RoutineExample.Other,
        ceilingCents: 0, setBy: AccessRole.Admin };
      await actor.configure(limit);
    }
    return append(...supplied);
  }
  const appendSpy = vi.spyOn(nats.store, 'append');
  appendSpy.mockImplementation(changeOtherGroup);
  const dispatchCheck = expect(await dispatch());
  dispatchCheck.toMatchObject({ examined: 1 });
  assert.equal(changed, true);
  await until(preparedComputer.executed);
  await assertSingleRun();
}
it('keeps a different group ceiling outside the fixed payer check',
  unrelatedCeilingDoesNotStopRelease);

/** Ignore a limit on a different assistant. */
async function unrelatedAssistantCeilingDoesNotStopRelease()
{
  const fixedTime = performance.now();
  const nowSpy = vi.spyOn(performance, 'now');
  nowSpy.mockReturnValue(fixedTime);
  const append = nats.store.append.bind(nats.store);
  let changed = false;
  async function changeOtherAssistant(...supplied: Parameters<typeof append>)
  {
    const proposed = proposedEvent.parse(supplied[0].event);
    if (proposed.type === releaseAuthorised && !changed) {
      changed = true;
      const limit = { scope: assistantResource, scopeId: otherAssistant,
        ceilingCents: 0, setBy: AccessRole.Admin };
      await actor.configure(limit);
    }
    return append(...supplied);
  }
  const appendSpy = vi.spyOn(nats.store, 'append');
  appendSpy.mockImplementation(changeOtherAssistant);
  const dispatchCheck = expect(await dispatch());
  dispatchCheck.toMatchObject({ examined: 1 });
  assert.equal(changed, true);
  await until(preparedComputer.executed);
  await assertSingleRun();
}
it('keeps a different assistant ceiling outside the fixed assistant check',
  unrelatedAssistantCeilingDoesNotStopRelease);

/** Require a fresh check after a competing reservation. */
async function reservationAfterReleaseCheckConflicts()
{
  holdFixtureClock();
  const append = nats.store.append.bind(nats.store);
  let changed = false;
  let releaseStatus: string | undefined;
  async function interruptAfterCheck(...supplied: Parameters<typeof append>)
  {
    const command = supplied[0];
    const proposed = proposedEvent.parse(command.event);
    if (proposed.type !== releaseAuthorised || changed) {
      return append(...supplied);
    }
    if (!command.checkAccess)
      throw new Error('Release check unavailable');

    async function checkThenReserve()
    {
      assert.ok(command.checkAccess);
      await command.checkAccess();
      changed = true;
      await actor.beginCall(otherBudgetCall());
    }
    const result = await append({ ...command, checkAccess: checkThenReserve });
    releaseStatus = result.status;
    return result;
  }
  const appendSpy = vi.spyOn(nats.store, 'append');
  appendSpy.mockImplementation(interruptAfterCheck);
  await assert.rejects(dispatch(), leadershipRefused);
  assert.equal(changed, true);
  assert.equal(releaseStatus, 'conflict');
  const rows = await history(nats.store, RoutineExample.RoutineStream, installation);
  assert.equal(rows.some(isRelease), false);
  const executedThreadsCheck = expect(preparedComputer.executedThreads);
  executedThreadsCheck.toEqual([]);
}
it('conflicts on a concurrent write after the release check',
  reservationAfterReleaseCheckConflicts);

/** Run the real delivery path with the worker’s selected occurrence. */
async function productionDeliveryUsesCheckedDue()
{
  dispatchObservation.phase = projectionStageName;
  await runner.run(routines);
  const workerIdentity = { silo: installation, binding, workerId: workerIdentityId, now: clock };
  const budget = { actor, owner: budgetOwner };
  const production = createRoutineDelivery(nats.store, workerIdentity, budget, wake,
    syntheticCompanyPreflight);
  function handoff(...args: Parameters<typeof production>)
  {
    dispatchObservation.phase = handoffStageName;
    return production(...args);
  }
  async function work(lease: Lease)
  {
    dispatchObservation.phase = scanStageName;
    const worker = { ...lease, silo: installation, binding, now: clock };
    const delivery = { db: storage.db, store: nats.store, worker, handoff };
    await runRoutineScheduler({ enabled: true }, delivery);
  }
  const leadership = { databaseUrl, silo: installation, signal: stop.signal, logger: leadershipLogger };
  dispatchObservation.phase = acquisitionStageName;
  function run()
  {
    return withRoutineLeadership(leadership, work);
  }
  const pending = withRoutineFixtureClock(run);
  await observeDispatch(dispatchObservation, pending);
  await until(preparedComputer.executed);
  await assertSingleRun();
  assert.equal(preparedComputer.nativeStarts, 1);
}
it('connects the production scheduler entry to one guarded routine delivery',
  productionDeliveryUsesCheckedDue);

/** Refuse a writer that does not own this installation. */
async function refusesSeparateBudgetActor()
{
  const separate = new BudgetActor(nats.store, installation);
  await separate.start(10_000, 10_000, salesTeam);
  function requireLeader()
  {
    return Promise.resolve();
  }

  /** Attempt to attach a second writer to the current worker. */
  function bindSeparate()
  {
    return bindRoutineBudgetOwner(separate, nats.store, installation, stop.signal, requireLeader);
  }
  assert.throws(bindSeparate, /Routine budget owner unavailable/u);
  const rootsCheck = expect(separate.state.roots);
  rootsCheck.toEqual([]);
  const rootsCheckAgain = expect(actor.state.roots);
  rootsCheckAgain.toEqual([]);
}
it('keeps one routine root on the actor that also admits ordinary calls',
  refusesSeparateBudgetActor);

/** Verify budget ownership before waking the Computer. */
async function refusesLostBudgetLeader()
{
  loseBudgetOwnership();
  const forbiddenWake = vi.fn(forbidden);
  useWake(forbiddenWake);
  await assert.rejects(dispatch(), leadershipRefused);
  const forbiddenWakeCheck = expect(forbiddenWake);
  forbiddenWakeCheck.not.toHaveBeenCalled();
  const rootsCheck = expect(actor.state.roots);
  rootsCheck.toEqual([]);
}
it('refuses delivery before wake when the budget leader is lost',
  refusesLostBudgetLeader);

/** Verify budget ownership again after waking the Computer. */
async function refusesBudgetLeaderLostDuringWake()
{
  async function losingWake(assistantId: string)
  {
    loseBudgetOwnership();
    return preparedComputer.wake(assistantId);
  }
  useWake(losingWake);
  await assert.rejects(dispatch(), leadershipRefused);
  const rootsCheck = expect(actor.state.roots);
  rootsCheck.toEqual([]);
  const executedThreadsCheck = expect(preparedComputer.executedThreads);
  executedThreadsCheck.toEqual([]);
}
it('refuses root allocation when the budget leader is lost during wake',
  refusesBudgetLeaderLostDuringWake);

/** Recheck the company account after the Computer becomes ready. */
async function refusesChangedCompanyAfterWake()
{
  let woke = false;

  /** Resume the recorded Computer and wait for it to become ready once. */
  async function recordedWake(assistantId: string)
  {
    const ready = await preparedComputer.wake(assistantId);
    woke = true;
    return ready;
  }
  useWake(recordedWake);
  function unavailable(): Promise<never>
  {
    assert.equal(woke, true);
    return Promise.reject(new Error('Company binding changed'));
  }
  const companyPreflight = vi.fn(unavailable);
  await assert.rejects(dispatch({ enabled: true, companyPreflight }), leadershipRefused);
  assert.equal(companyPreflight.mock.calls.length, 1);
  const rootsCheck = expect(actor.state.roots);
  rootsCheck.toEqual([]);
  const executedThreadsCheck = expect(preparedComputer.executedThreads);
  executedThreadsCheck.toEqual([]);
}
it('checks the company after wake and refuses changed binding before allocation',
  refusesChangedCompanyAfterWake);

/** Keep replay and disabled requests from reading credentials. */
async function disabledWorkHasNoCompanyRead(replay: boolean)
{
  const companyPreflight = vi.fn(syntheticCompanyPreflight);
  useWake(vi.fn(forbidden));
  await assert.rejects(dispatch({ enabled: false, replay, companyPreflight }), leadershipRefused);
  const companyPreflightCheck = expect(companyPreflight);
  companyPreflightCheck.not.toHaveBeenCalled();
  const wakeCheck = expect(wake);
  wakeCheck.not.toHaveBeenCalled();
  const rootsCheck = expect(actor.state.roots);
  rootsCheck.toEqual([]);
}
it.each([false, true])('does not inspect company binding during disabled/replayed work, replay=%s',
  disabledWorkHasNoCompanyRead);

/** Recover the saved occurrence after a lost dispatch reply. */
async function recoversLostReply()
{
  const append = nats.store.append.bind(nats.store);
  async function loseReply(...args: Parameters<typeof append>): Promise<never>
  {
    await append(...args);
    throw new Error('private-service-canary');
  }
  const fault = vi.spyOn(nats.store, 'append');
  fault.mockImplementationOnce(loseReply);
  await assert.rejects(dispatch(), leadershipRefused);
  const original = (await runState()).activeRun!;
  assert.equal(preparedComputer.nativeStarts, 0);
  await waitForDuplicateWindow(nats);
  await nats.stop();
  await nats.restart();
  // Wait for the separate projection connection before reading through it again.
  await until(projectionReaderReady);
  const dispatchCheck = expect(await dispatch());
  dispatchCheck.toMatchObject({ examined: 1 });
  await until(preparedComputer.executed);
  const assertSingleRunCheck = expect(await assertSingleRun());
  assertSingleRunCheck.toEqual(original);
  assert.equal(original.startBy, '2026-10-11T07:01:00.000Z');
}
it('recovers a lost due reply with its original identities and start deadline', recoversLostReply);

/** Require disabled delivery to leave the Computer idle. */
async function disabled(options: Options)
{
  const forbiddenWake = vi.fn(forbidden);
  useWake(forbiddenWake);
  await assert.rejects(dispatch(options), leadershipRefused);
  const forbiddenWakeCheck = expect(forbiddenWake);
  forbiddenWakeCheck.not.toHaveBeenCalled();
  const rootsCheck = expect(actor.state.roots);
  rootsCheck.toEqual([]);
  const framesCheck = expect(preparedComputer.frames);
  framesCheck.toEqual([]);
}
const disabledOptions = [{}, { enabled: true, replay: true }];
it.each(disabledOptions)('keeps execution disabled: %j', disabled);

/** Keep the worker active across a slow Computer wake. */
async function fourteenSecondWake()
{
  holdFixtureClock();
  const created = routine(RoutineRecord.Created);
  const other = { ...created, id: 'second', commandId: 'second', subject: 'routine-second',
    data: { ...foldRoutine(undefined, created).definition!, routineId: 'second' } };
  await apply([other]);
  const fixedTime = performance.now();
  function later()
  {
    return fixedTime + 14_000;
  }
  async function delayed(assistantId: string)
  {
    setTime(clock() + 14_000);
    const timer = vi.spyOn(performance, 'now');
    timer.mockImplementation(later);
    return preparedComputer.wake(assistantId);
  }
  useWake(delayed);
  const enabled = { enabled: true };
  await dispatch(enabled, true);
  await until(preparedComputer.executed);
  await assertSingleRun();
  assert.ok(await nats.store.head('routine-second') > 0);
  assert.equal(preparedComputer.nativeStarts, 1);
}
it('drains a fourteen-second wake and returns before admitting another candidate',
  fourteenSecondWake);

/** Release a pending wake on shutdown or loss of leadership. */
async function cancelsWake(shutdown: boolean)
{
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  async function heldWake(assistantId: string)
  {
    entered.resolve();
    await release.promise;
    return preparedComputer.wake(assistantId);
  }
  useWake(heldWake);
  let settled = false;
  function finished()
  {
    settled = true;
  }
  const pending = dispatch();
  void pending.then(finished, finished);
  const rejected = assert.rejects(pending, leadershipRefused);
  try {
    await waitForDispatchHandler(dispatchObservation, entered.promise, pending, 'computer wake');
    if (shutdown) {
      stop.abort();
    } else {
      await terminateLease();
    }
    function cancelled()
    {
      assert.equal(leaseSignal.aborted, true);
    }
    await vi.waitFor(cancelled);
    assert.equal(settled, false);
  } finally {
    release.resolve();
  }
  await rejected;
  assert.equal(preparedComputer.nativeStarts, 0);
  const rootsCheck = expect(actor.state.roots);
  rootsCheck.toEqual([]);
}
it.each([false, true])('drains cancelled wake before releasing leadership, shutdown=%s',
  cancelsWake);

/** Stop the session that holds leadership. */
async function terminateLease()
{
  await storage.db.query(`SELECT pg_terminate_backend(pid) FROM pg_locks
    WHERE locktype = 'advisory' AND granted AND
    classid = (hashtextextended('opencrane:projection:routine-leader:test', 0) >> 32)::int
    AND database = (SELECT oid FROM pg_database WHERE datname = current_database())`);
}

/** Lose ownership during the selected delivery stage. */
async function losesLeadership(stage: string)
{
  const append = nats.store.append.bind(nats.store);
  let reached = false;
  async function interrupt(...args: Parameters<typeof append>)
  {
    if (proposedEvent.parse(args[0].event).type === stage) {
      reached = true;
      await terminateLease();
    }
    return append(...args);
  }
  const fault = vi.spyOn(nats.store, 'append');
  fault.mockImplementation(interrupt);
  await assert.rejects(dispatch(), leadershipRefused);
  assert.equal(reached, true);
  const executedThreadsCheck = expect(preparedComputer.executedThreads);
  executedThreadsCheck.toEqual([]);
  assert.equal((await runState()).activation, null);
}
it.each([SharedEvent.ConversationCreated, 'routine.run_activation_admitted'])(
  'refuses an old worker when its leadership session ends before %s', losesLeadership);

/** Invalidate authorisation before an awakened Computer starts. */
async function refusesAfterWake(kind: string)
{
  async function changed(assistantId: string)
  {
    if (kind === expiredWork) {
      setTime(clock() + 60_001);
    } else if (kind === removedMember) {
      const data = { memberId: ActorId.Alice, removedBy: AccessRole.Admin };
      const removed = record(removedMember, RoutineExample.MemberStream, 'member.removed', data);
      await nats.seed([removed]);
    } else {
      await nats.seed([routine(`routine.${kind}`)]);
    }
    return preparedComputer.wake(assistantId);
  }
  useWake(changed);
  await assert.rejects(dispatch(), leadershipRefused);
  const executedThreadsCheck = expect(preparedComputer.executedThreads);
  executedThreadsCheck.toEqual([]);
  const rootsCheck = expect(actor.state.roots);
  rootsCheck.toEqual([]);
}
it.each([expiredWork, removedMember, RoutineExample.Paused, RoutineExample.Retired])(
  'refuses %s work after wake without claiming completed progress', refusesAfterWake);

/** Keep missed and future occurrences out of delivery. */
async function ignoresNonDue(kind: string)
{
  if (kind === futureRun) {
    setTime(clock() - 1);
  } else if (kind === missedRun) {
    setTime(clock() + 60_001);
  } else {
    await nats.seed([routine(RoutineRecord.Paused)]);
  }
  useWake(vi.fn(forbidden));
  const onHandoff = vi.fn<() => void>();
  const dispatchCheck = expect(await dispatch({ enabled: true }, false, onHandoff));
  dispatchCheck.toMatchObject({ examined: 1 });
  const onHandoffCheck = expect(onHandoff);
  onHandoffCheck.not.toHaveBeenCalled();
  const wakeCheck = expect(wake);
  wakeCheck.not.toHaveBeenCalled();
  assert.equal((await runState()).activeRun, null);
}
it.each([futureRun, missedRun, 'inactive'])('does not hand off a %s candidate', ignoresNonDue);

/** Wait for the Computer report before giving up ownership. */
async function waitsForStart(stage: string)
{
  holdFixtureClock();
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const start = turns.turnCommand;
  const acknowledge = credentials.releaseTurnCredentials;
  const append = nats.store.append.bind(nats.store);
  async function heldSave(...args: Parameters<typeof append>)
  {
    const result = await append(...args);
    if (proposedEvent.parse(args[0].event).type === SharedEvent.ComputerStarted) {
      entered.resolve();
      await release.promise;
    }
    return result;
  }
  async function heldStart(...args: Parameters<typeof start>)
  {
    entered.resolve();
    await release.promise;
    return start(...args);
  }
  async function heldAcknowledgement(...args: Parameters<typeof acknowledge>)
  {
    entered.resolve();
    await release.promise;
    return acknowledge(...args);
  }
  if (stage === startReport) {
    const handler = vi.spyOn(turns, 'turnCommand');
    handler.mockImplementationOnce(heldStart);
  } else if (stage === saveReport) {
    const handler = vi.spyOn(nats.store, 'append');
    handler.mockImplementation(heldSave);
  } else {
    const handler = vi.spyOn(credentials, 'releaseTurnCredentials');
    handler.mockImplementationOnce(heldAcknowledgement);
  }
  let completed = false;
  function finished()
  {
    completed = true;
  }
  const pending = dispatch();
  void pending.then(finished, finished);
  try {
    await waitForDispatchHandler(dispatchObservation, entered.promise, pending,
      'durable start handler');
    await delay(50);
    assert.equal(completed, false);
    const executedThreadsCheck = expect(preparedComputer.executedThreads);
    executedThreadsCheck.toEqual([]);
  } finally {
    release.resolve();
    await pending;
  }
  const pendingCheck = expect(await pending);
  pendingCheck.toMatchObject({ examined: 1 });
  await assertSingleRun();
  await until(preparedComputer.executed);
  const executedThreadsCheck = expect(preparedComputer.executedThreads);
  executedThreadsCheck.toEqual([firstThread]);
}
it.each([startReport, saveReport, 'acknowledgement'])(
  'awaits durable start and its %s handler before completing dispatch', waitsForStart);

/** Cancel the pending start when leadership or the connection changes. */
async function interruptsPendingStart(kind: string)
{
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const start = turns.turnCommand;
  async function heldStart(...args: Parameters<typeof start>)
  {
    entered.resolve();
    await release.promise;
    return start(...args);
  }
  const handler = vi.spyOn(turns, 'turnCommand');
  handler.mockImplementationOnce(heldStart);
  const pending = dispatch();
  const refused = assert.rejects(pending, leadershipRefused);
  try {
    await waitForDispatchHandler(dispatchObservation, entered.promise, pending);
    if (kind === shutdownCase) {
      stop.abort();
    }
    if (kind === lostLease) {
      await terminateLease();
    }
    if (kind === lostSocket) {
      preparedComputer.link.socket.terminate();
    }
    // Leave the real ten-second timer running while the start handler is held.
    await refused;
    const executedThreadsCheck = expect(preparedComputer.executedThreads);
    executedThreadsCheck.toEqual([]);
  } finally {
    release.resolve();
    await preparedComputer.link.settled();
    await refused;
  }
  const original = await assertSingleRun();
  if (kind !== shutdownCase) {
    await assert.rejects(dispatch(), leadershipRefused);
    const assertSingleRunCheck = expect(await assertSingleRun());
    assertSingleRunCheck.toEqual(original);
  }
  const executedThreadsCheck = expect(preparedComputer.executedThreads);
  executedThreadsCheck.toEqual([]);
  assert.equal(preparedComputer.nativeStarts, 1);
}
it.each([shutdownCase, lostLease, lostSocket, 'timeout'])(
  'settles pending delivery after %s and refuses a late start without another send',
  interruptsPendingStart);

/** Reject a start that no longer matches the selected turn. */
async function refusesStart(kind: string)
{
  const start = turns.turnCommand;
  async function changedStart(...args: Parameters<typeof start>)
  {
    if (kind === replacementComputer) {
      const data = { assistantId: RoutineExample.AssistantId, computerId: replacementComputer, generation: 2 };
      const changed = record(replacementComputer, computerStream, SharedEvent.ComputerReady, data);
      await nats.seed([changed]);
    } else {
      args[2] = { ...args[2], [kind]: 'wrong-identity' };
    }
    return start(...args);
  }
  const handler = vi.spyOn(turns, 'turnCommand');
  handler.mockImplementationOnce(changedStart);
  await assert.rejects(dispatch(), leadershipRefused);
  const original = await assertSingleRun();
  await assert.rejects(dispatch(), leadershipRefused);
  const assertSingleRunCheck = expect(await assertSingleRun());
  assertSingleRunCheck.toEqual(original);
  const executedThreadsCheck = expect(preparedComputer.executedThreads);
  executedThreadsCheck.toEqual([]);
  assert.equal(preparedComputer.nativeStarts, 1);
}
it.each(['messageId', 'rootId', 'senderAttemptId', 'threadId', replacementComputer])(
  'refuses %s start identity without completing progress or allocating twice', refusesStart);

/** Withhold permission if the recorded start loses access. */
async function refusesAcknowledgement()
{
  const acknowledge = credentials.releaseTurnCredentials;
  async function removedBeforeAcknowledgement(...args: Parameters<typeof acknowledge>)
  {
    const data = { memberId: ActorId.Alice, removedBy: AccessRole.Admin };
    const removed = record(removedMember, RoutineExample.MemberStream, 'member.removed', data);
    await nats.seed([removed]);
    return acknowledge(...args);
  }
  const handler = vi.spyOn(credentials, 'releaseTurnCredentials');
  handler.mockImplementationOnce(removedBeforeAcknowledgement);
  await assert.rejects(dispatch(), leadershipRefused);
  await assertSingleRun();
  const executedThreadsCheck = expect(preparedComputer.executedThreads);
  executedThreadsCheck.toEqual([]);
  assert.equal(preparedComputer.frames.some(credentialFrame), false);
}
it('a saved start with refused credentials cannot complete dispatch', refusesAcknowledgement);

/** Prevent a retry from delivering the same turn twice. */
async function uncertainDelivery(kind: string)
{
  // Hold fixture time so slow scheduling cannot expire access before the send fault.
  holdFixtureClock();
  const send = preparedComputer.send;
  function losesReply(bytes: Parameters<typeof send>[0])
  {
    send(bytes);
    if (typeof bytes !== 'string') {
      return;
    }
    const frame = savedEventFields.parse(JSON.parse(bytes));
    if (frame['type'] === kind) {
      forbidden();
    }
  }
  observeFrames(preparedComputer.link.socket, losesReply);
  await assert.rejects(dispatch(), leadershipRefused);
  await preparedComputer.link.settled();
  const original = await assertSingleRun();
  await assert.rejects(dispatch(), leadershipRefused);
  const assertSingleRunCheck = expect(await assertSingleRun());
  assertSingleRunCheck.toEqual(original);
  function isTurn(frame: z.infer<typeof savedEventFields>)
  {
    return frame['type'] === SessionFrame.Turn;
  }
  const turns = preparedComputer.frames.filter(isTurn);
  assert.equal(turns.length, 1);
  assert.ok(preparedComputer.executedThreads.length <= 1);
}
it.each([SessionFrame.Turn, SessionFrame.Ack])(
  'an uncertain %s write cannot complete progress or authorise another delivery', uncertainDelivery);

/** Keep repeated reports from granting another credential. */
async function repeatedReport()
{
  holdFixtureClock();
  const report = Promise.withResolvers<Buffer>();
  function received(bytes: Buffer)
  {
    const value = savedEventFields.parse(JSON.parse(bytes.toString()));
    if (value['type'] === SharedEvent.TurnStarted) {
      report.resolve(bytes);
    }
  }
  preparedComputer.link.socket.on('message', received);
  const dispatchCheck = expect(await dispatch());
  dispatchCheck.toMatchObject({ examined: 1 });
  await until(preparedComputer.executed);
  const original = await assertSingleRun();
  const bytes = await report.promise;
  preparedComputer.link.socket.emit('message', bytes);
  preparedComputer.link.socket.emit('message', bytes);
  await preparedComputer.link.settled();
  await assert.rejects(dispatch(), leadershipRefused);
  const assertSingleRunCheck = expect(await assertSingleRun());
  assertSingleRunCheck.toEqual(original);
  const executedThreadsCheck = expect(preparedComputer.executedThreads);
  executedThreadsCheck.toEqual([firstThread]);
  const acknowledgements = preparedComputer.frames.filter(credentialFrame);
  assert.equal(acknowledgements.length, 1);
}
it('duplicate start reports cannot complete another hand-off or grant execution twice',
  repeatedReport);

/** Skip an occurrence in the missing hour of a clock change. */
async function skipsMissingTime()
{
  const paused = routine(RoutineRecord.Paused);
  await nats.seed([paused]);
  const created = routine(RoutineRecord.Created);
  const original = foldRoutine(undefined, created).definition!;
  const schedule = { frequency: 'daily', zone: 'Europe/Brussels', localTime: '02:30' };
  const definition = { ...original.definition, schedule };
  const effectiveAt = '2027-03-28T00:59:59.999Z';
  const data = { ...original, routineId: 'gap', definition, status: activeRoutine,
    effectiveAt, next: null };
  const gap = { ...created, id: 'gap', commandId: 'gap', subject: 'routine-gap',
    time: effectiveAt, data };
  await apply([gap]);
  setTime(Date.parse('2027-03-28T01:00:00Z'));
  useWake(vi.fn(forbidden));
  const onHandoff = vi.fn<() => void>();
  const dispatchCheck = expect(await dispatch({ enabled: true }, false, onHandoff));
  dispatchCheck.toMatchObject({ examined: 2 });
  const rows = await history(nats.store, 'routine-gap', installation);
  assert.equal(rows.at(-1)!.event.type, 'routine.occurrence_skipped');
  const onHandoffCheck = expect(onHandoff);
  onHandoffCheck.not.toHaveBeenCalled();
  const wakeCheck = expect(wake);
  wakeCheck.not.toHaveBeenCalled();
  const rootsCheck = expect(actor.state.roots);
  rootsCheck.toEqual([]);
  const framesCheck = expect(preparedComputer.frames);
  framesCheck.toEqual([]);
}
it('a checked missing-time skip invokes no execution', skipsMissingTime);

/** Cancel the pending acknowledgement before the Computer can act. */
async function cancelsAcknowledgement(kind: string)
{
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const acknowledge = credentials.releaseTurnCredentials;
  async function heldAcknowledgement(...args: Parameters<typeof acknowledge>)
  {
    if (kind === shutdownCase) {
      await acknowledge(...args);
    }
    entered.resolve();
    await release.promise;
    if (kind !== shutdownCase) {
      await acknowledge(...args);
    }
  }
  const handler = vi.spyOn(credentials, 'releaseTurnCredentials');
  handler.mockImplementationOnce(heldAcknowledgement);
  const pending = dispatch();
  const refused = assert.rejects(pending, leadershipRefused);
  try {
    await waitForDispatchHandler(dispatchObservation, entered.promise, pending,
      'credential acknowledgement');
    if (kind === shutdownCase) {
      stop.abort();
    } else if (kind === lostLease) {
      await terminateLease();
    }
    // Keep the real timer running for the timeout case.
    await refused;
    const executedThreadsCheck = expect(preparedComputer.executedThreads);
    executedThreadsCheck.toEqual([]);
  } finally {
    release.resolve();
    await preparedComputer.link.settled();
    await refused;
  }
  await assertSingleRun();
  assert.equal(preparedComputer.frames.some(credentialFrame), false);
  await delay(50);
  const executedThreadsCheck = expect(preparedComputer.executedThreads);
  executedThreadsCheck.toEqual([]);
  assert.equal(preparedComputer.nativeStarts, 1);
  const state = await runState();
  assert.equal(state.stopRequested, true);
  assert.notEqual(state.activeRun, null);
  assert.equal(state.lastRun, null);
  const rows = await history(nats.store, RoutineExample.RoutineStream, installation);
  function isStop(row: typeof rows[number])
  {
    return row.event.type === stopRequested;
  }
  const stops = rows.filter(isStop);
  assert.equal(stops.length, 1);
  const saved = stops[0]!;
  const dataCheck = expect(saved.event.data);
  dataCheck.toMatchObject({ source: 'delivery', reason: unconfirmedStart,
    occurrenceId: state.activeRun!.occurrenceId });
  const evidence = await readRootStopEvidence(nats.store, RoutineExample.RoutineStream, saved.sequence);
  assert.equal(evidence.routine?.stopRequested, true);
  const stopData = z.object({ cause: z.object({ eventId: z.string(), position: z.number() }) });
  const cause = stopData.parse(saved.event.data).cause;
  const admission = { routineId: ordersRoutine, ...cause };
  await stopUnconfirmedRoutine(nats.store, installation, admission);
  assert.equal(await nats.store.head(RoutineExample.RoutineStream), saved.sequence);

  if (kind !== shutdownCase) {
    await assert.rejects(dispatch(), leadershipRefused);
    assert.equal(await nats.store.head(RoutineExample.RoutineStream), saved.sequence);
  }
}
it.each([shutdownCase, lostLease, 'timeout'])(
  '%s while acknowledgement is held prevents credentials and execution after handling resumes',
  cancelsAcknowledgement);

/** Reject a stop record that belongs to different work. */
async function refusesForgedDeliveryEvidence()
{
  const acknowledge = credentials.releaseTurnCredentials;
  async function cancel(...args: Parameters<typeof acknowledge>)
  {
    await acknowledge(...args);
    stop.abort();
  }
  const handler = vi.spyOn(credentials, 'releaseTurnCredentials');
  handler.mockImplementationOnce(cancel);
  await assert.rejects(dispatch(), leadershipRefused);
  await preparedComputer.link.settled();
  const rows = await history(nats.store, RoutineExample.RoutineStream, installation);
  const saved = rows.at(-1)!;
  assert.equal(saved.event.type, stopRequested);
  const data = savedEventFields.parse(saved.event.data);
  const wrongCauses = [
    { eventId: 'wrong-event', position: 1 },
    { eventId: saved.event.id, position: saved.sequence },
  ];
  for (const [index, cause] of wrongCauses.entries()) {
    const id = `forged-delivery-${index}`;
    const forged = { ...saved.event, id, commandId: id, data: { ...data, cause } };
    await nats.seed([forged]);
    const position = await nats.store.head(RoutineExample.RoutineStream);
    await assert.rejects(readRootStopEvidence(nats.store, RoutineExample.RoutineStream, position), stopEvidenceRefused);
  }
  const executedThreadsCheck = expect(preparedComputer.executedThreads);
  executedThreadsCheck.toEqual([]);
  assert.equal(actor.state.roots.length, 1);
}
it('refuses delivery Stop evidence with a changed or non-admission cause',
  refusesForgedDeliveryEvidence);

/** Respect cancellation while the worker is checking ownership. */
async function cancelsDuringOwnershipCheck()
{
  holdFixtureClock();
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const bind = preparedComputer.link.bindRoutineStart;
  function holdCheck(...args: Parameters<typeof bind>)
  {
    const [turnId, check, checkCurrent, signal] = args;
    async function held(deadline: number)
    {
      const current = await checkCurrent(deadline);
      entered.resolve();
      await release.promise;
      return current;
    }
    return bind(turnId, check, held, signal);
  }
  const binding = vi.spyOn(preparedComputer.link, 'bindRoutineStart');
  binding.mockImplementationOnce(holdCheck);
  const pending = dispatch();
  const refused = assert.rejects(pending, leadershipRefused);
  try {
    await waitForDispatchHandler(dispatchObservation, entered.promise, pending, 'ownership check');
    stop.abort();
    await refused;
  } finally {
    release.resolve();
    await preparedComputer.link.settled();
    await refused;
  }
  assert.equal(preparedComputer.frames.some(credentialFrame), false);
  const executedThreadsCheck = expect(preparedComputer.executedThreads);
  executedThreadsCheck.toEqual([]);
  assert.equal((await runState()).stopRequested, true);
}
it('cancellation wins while the final ownership check holds a previously valid answer',
  cancelsDuringOwnershipCheck);
