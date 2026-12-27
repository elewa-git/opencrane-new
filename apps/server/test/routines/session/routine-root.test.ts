/** @file Exercise spending limits, activation and approval for a prepared Routine. */

import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createLogger } from '@opencrane/observability';
import { ProjectionRunner } from '@opencrane/projections/runner';
import { memberAuthorisation } from '@opencrane/authz/members';
import { createEventStore } from '@opencrane/event-store/jetstream';
import type { AppendCommand } from '@opencrane/event-store/contract';
import { foldRoutine } from '@opencrane/events/routine-fold';
import { savedEventFields } from '@opencrane/events-envelope/testing';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { BudgetActor } from '@opencrane/models/budget-actor';
import { budgets } from '@opencrane/budgets-accounting';
import { rootTotals } from '@opencrane/models/root-budget';
import { readBudget } from '@opencrane/budgets-pages';
import { priceTableId } from '@opencrane/models-pricing';
import { history } from '@opencrane/event-store/event-history';
import { grantStream } from '@opencrane/authz/members';

import { routineEvent as record } from '../../support/routines/history/routine-event.ts';
import {
  holdFixtureClock, withRoutineFixtureClock,
} from '../../../../ops/test/support/routine-clock.ts';
import { joinedMember, routine } from '../../../../../libs/authz/main/test/routine-fixture.ts';
import { database } from '../../../../../libs/projections/main/test/database.ts';
import { waitForDuplicateWindow } from '../../support/process/events/duplicate-window.ts';
import { applyRoutineStop } from '../../../src/routines/recovery/routine-stop-budget.ts';
import { routineAsk, routineUsedAsk } from '../../support/routine-ask.ts';
import {
  stopRoutineAfterApproval,
} from '../../../src/routines/restrictions/routine-approval-stop.ts';
import { requestRoutineStop } from '../../../src/routines/management/routine-stop.ts';
import { admitRoutineActivation } from '../../../src/routines/preparation/routine-activation.ts';
import { allocateRoutineRoot, type loadRoutineRootPreparation } from '../../../src/routines/preparation/routine-root.ts';
import {
  AccessRole, ActorId, SharedEvent, SessionFrame, WorkStatus, Execution, MessageField,
  GrantResource,
} from '../../conversations/examples.ts';
import { SessionExample } from './examples.ts';
import { RoutineRecord, RoutineExample } from '../examples.ts';
import {
  stopRunBinding, nats, fga, binding, duringCheck, activationMode, actor, selection, input,
  conversationId, clock, checkCurrent, forbiddenEffect, db, apply, due, setup, cleanup,
  prepare, rows, refusal, refuses, recovers, removeMember, losesAccess,
  losesReceiptAccess, control, changedControl, changesAtAppend, changesAfterAppend,
  expires, historyFirst, expiredWrite, unrelatedActivity, replay, noDelivery,
  stopRequest, finishedStopRun, prohibit, lostAccess, controls, changesDuringWrite, changesBeforeReply,
    prepareInput,
  prepareRoot, prepareActivation, useBudget, onAccessCheck, advanceClock,
} from './session-fixture.ts';
import { registerDispatchCases } from './dispatch-cases.ts';

const approvalGranted = 'Approved';
const approvalRequested = 'Requested';
const approvalUsed = 'Used';
const admittedRun = 'admitted';
const allocatedRun = 'allocated';
const spentAllowance = 'allowance_exhausted';
const otherRequest = 'another request';
const otherThread = 'another-thread';
const approvalTimeout = 'approval_expired';
const beforePublicationCase = 'before publication';
const allowanceSet = 'budget.root_allowance_set';
const conversationField = 'conversationId';
const earlyExpiry = 'early expiry';
const eventIdCase = 'event id';
const fulfilledResult = 'fulfilled';
const generationField = 'generation';
const globalLimit = 'global';
const changedHold = 'hold length';
const lostReplyCase = 'lost reply';
const missingRecord = 'missing';
const nonOwner = 'non-owner';
const pendingRun = 'pending';
const positionField = 'position';
const preparationField = 'preparationDigest';
const preparedRun = 'prepared';
const providerCase = 'provider';
const rejectedResult = 'rejected';
const replacedInput = 'replaced';
const requesterField = 'requesterId';
const retryCase = 'retry';
const siloField = 'silo';
const tariffCase = 'tariff';
const turnField = 'turnId';
const unpricedModel = 'unpriced-model';

beforeEach(setup, 30_000);
afterEach(cleanup);

type RootPreparation = Awaited<ReturnType<typeof loadRoutineRootPreparation>>;
type RootWriter = {
  setRootAllowance(
    binding: RootPreparation['binding'],
    fresh?: () => Promise<void>,
    deadline?: number,
  ): ReturnType<BudgetActor['setRootAllowance']>;
};

type ApprovalReference = { eventId: string; position: number };

/** Check spending and activation after the worker saves its private input. */
function routineRootTests()
{
  let expectedHolds: BudgetActor['state']['reservations'] = [];
  let expectedStop: EventEnvelope | undefined;
  let stopping = false;
  let dispatchMode = false;

  /** Seed the input, model grants and Computer before allocating an allowance. */
  async function preparedInput()
  {
    await prepare();
    const auth = memberAuthorisation(binding, nats.store);
    const saved = await rows();
    await auth.handler.handle(saved[0]!.event, db);
    prepareInput();
    await prepare();
    for (const [granteeKind, granteeId] of [[SessionExample.Individual, ActorId.Alice],
      [SessionExample.Assistant, RoutineExample.AssistantId]]) {
      const grant = record(`grant-${granteeKind}`, grantStream(GrantResource.Model,
        SessionExample.PricedModel),
        SharedEvent.GrantGiven, { resourceType: GrantResource.Model, resourceId: SessionExample.PricedModel,
          granteeKind, granteeId, grantedBy: ActorId.Alice });
      await apply([grant]);
    }
    const ready = record(SessionFrame.Ready, 'computer-sales-assistant', SharedEvent.ComputerReady,
      { assistantId: RoutineExample.AssistantId, computerId: 'computer', generation: 1 });
    await nats.seed([ready]);
    useBudget(nats.store);
    await actor.start(10_000, 10_000, SessionExample.SalesGroup);
    prepareRoot();
    expectedHolds = [];
    expectedStop = undefined;
    stopping = false;
    dispatchMode = false;
    const fetch = globalThis.fetch;

    /** Allow only calls to the authorisation service during preparation. */
    function permissionsOnly(url: Parameters<typeof fetch>[0], options?: RequestInit)
    {
      const address = url instanceof Request ? url.url : url.toString();
      if (!address.startsWith(binding.apiUrl + '/'))
        return forbiddenEffect();
      return fetch(url, options);
    }
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    fetchSpy.mockImplementation(permissionsOnly);
  }
  beforeEach(preparedInput);
  it.each(lostAccess)('refuses allocation after losing %s', losesAccess);
  it.each(lostAccess)('withholds root receipts after losing %s', losesReceiptAccess);
  it.each(controls)('refuses allocation after %s', changedControl);
  it.each(changesDuringWrite)(
    'rechecks %s at allowance append', changesAtAppend);
  it.each(changesBeforeReply)(
    'rechecks %s before returning the root', changesAfterAppend);
  it('loads long histories before access', historyFirst);
  it('allows unrelated chat activity', unrelatedActivity);
  it('keeps the original write deadline', expiredWrite);
  it('refuses expired root receipts', expires);
  it('replays without execution', replay, 30_000);
  it.each(['computer.suspended', SharedEvent.ComputerReady])(
    'keeps allocated input idle with %s', noDelivery);

  /** Give concurrent workers the same spending receipt and charge only once. */
  async function once()
  {
    // Hold fixture time while matching requests wait for the actor's serial queue.
    holdFixtureClock();
    const before = await nats.store.head();
    const results = await Promise.all([prepare(), prepare()]);
    const responseCheck = expect(results[0]);
    responseCheck.toEqual(results[1]);
    responseCheck.toMatchObject({ executionAvailable: false, allowanceCents: 1000 });
    const prepareCheck = expect(await prepare());
    prepareCheck.toEqual(results[0]);
    assert.equal(await nats.store.head(), before + 1);
    const root = actor.state.roots[0]!;
    const rootCheck = expect(root);
    rootCheck.toMatchObject({ requesterId: ActorId.Alice, conversationId,
      turnId: 'routine-turn-occurrence', assistantId: RoutineExample.AssistantId,
      payingGroupId: SessionExample.SalesGroup, ...selection });
    const rootTotalsCheck = expect(rootTotals(actor.state, root.rootId));
    rootTotalsCheck.toEqual({
      settledCents: 0, heldCents: 0, availableCents: 1000 });
    const reservationsCheck = expect(actor.state.reservations);
    reservationsCheck.toEqual([]);
    const dispatchesCheck = expect(actor.state.dispatches);
    dispatchesCheck.toEqual([]);
  }
  it('duplicate due processing and concurrent allocation save one immutable allowance', once);

  /** Apply the control change to the allowance for this run only. */
  async function stopsAllocatedRoot(kind: string, stage: string)
  {
    stopping = true;
    if (stage !== preparedRun) {
      await prepare();
    }
    if (stage === admittedRun) {
      prepareActivation();
      await prepare();
    }
    const request = await stopRequest();
    const beforeControl = await nats.store.head();
    const receipt = await prohibit(kind, request);
    const added = kind === SessionExample.LostAuthority || kind === SessionExample.AdminChange ? 2 : 1;
    assert.equal(await nats.store.head(), beforeControl + added);
    const saved = await nats.store.readEvent(receipt.position);
    const dataCheck = expect(saved.event.data);
    dataCheck.toMatchObject({ affectedRun: RoutineExample.Occurrence });
    const reference = { routineId: 'orders', eventId: receipt.eventId, position: receipt.position };
    const before = await nats.store.head();
    const applyRoutineStopCheck = expect(await applyRoutineStop(nats.store, RoutineExample.Silo,
      reference, actor,
      { enabled: true, replay: true }));
    applyRoutineStopCheck.toEqual({ status: RoutineExample.Disabled });
    assert.equal(await nats.store.head(), before);
    const result = await applyRoutineStop(nats.store, RoutineExample.Silo, reference, actor,
      { enabled: true });
    if (stage === preparedRun) {
      const resultCheck = expect(result);
      resultCheck.toEqual({ status: pendingRun });
      const rootsCheck = expect(actor.state.roots);
      rootsCheck.toEqual([]);
    } else {
      const root = actor.state.roots[0]!;
      assert.notEqual(root.rootId, 'routine-root-occurrence');
      const stopCheck = expect(root.stop);
      stopCheck.toMatchObject({ reason: RoutineExample.Stopped, sourceEventId: receipt.eventId });
      const resultCheck = expect(result);
      resultCheck.toEqual({ status: RoutineExample.Confirmed });
      const applyRoutineStopCheck = expect(await applyRoutineStop(nats.store, RoutineExample.Silo,
        reference, actor, { enabled: true }));
      applyRoutineStopCheck.toEqual(result);
    }
    if (stage === allocatedRun) {
      prepareActivation();
    }
    await refuses();
  }
  it.each([[SessionExample.StopRun, preparedRun], [SessionExample.StopRun, allocatedRun],
    [SessionExample.StopRun, admittedRun],
    [SessionExample.PauseRun, preparedRun], [SessionExample.PauseRun, allocatedRun],
      [SessionExample.PauseRun, admittedRun],
    [SessionExample.RetireRun, preparedRun], [SessionExample.RetireRun, allocatedRun],
      [SessionExample.RetireRun, admittedRun],
    [SessionExample.LostAuthority, admittedRun], [SessionExample.AdminChange, preparedRun],
      [SessionExample.AdminChange, allocatedRun],
    [SessionExample.AdminChange, admittedRun]])(
    'saved %s prevents further admission at the %s stage', stopsAllocatedRoot);

  /** Recover a lost acknowledgement without releasing uncertain charges. */
  async function budgetStopRecovery(kind: string)
  {
    stopping = true;
    await prepare();
    if (kind === SessionExample.ApprovalDenied || kind === SessionExample.ApprovalExpired) {
      prepareActivation();
      await prepare();
    }
    const root = actor.state.roots[0]!;
    const call = { requesterId: ActorId.Alice, conversationId, turnId: root.turnId,
      assistantId: RoutineExample.AssistantId, payingGroupId: SessionExample.SalesGroup, ...selection,
      model: SessionExample.PricedModel, priceTableId, contextDigest: '0'.repeat(64) };
    const held = await actor.beginCall(call, undefined, undefined, root.rootId);
    await actor.uncertain(held, 'settle_timeout');
    let request = await stopRequest();
    if (kind === SessionExample.LostAuthority) {
      await fga.pause();
    } else if (kind !== SessionExample.ApprovalDenied && kind !== SessionExample.ApprovalExpired && kind !== SessionExample.AdminChange) {
      await apply([joinedMember(ActorId.Bob), routine(RoutineRecord.Reassigned, ActorId.Bob)]);
      request = { ...await stopRequest(), expectedDefinitionRevision: 2, expectedControlRevision: 2 };
    }
    const saved = await prohibit(kind, request, ActorId.Bob);
    if (kind === SessionExample.AdminChange) {
      const demoted = record('demoted-admin', 'member-admin', SharedEvent.MemberRoleChanged,
        { memberId: AccessRole.Admin, previousRole: AccessRole.Admin,
          newRole: SessionExample.Individual, changedBy: ActorId.Alice });
      await apply([demoted]);
    }
    const reference = { routineId: 'orders', eventId: saved.eventId, position: saved.position };
    const append = nats.store.append.bind(nats.store);

    /** Save the event before dropping its acknowledgement. */
    async function loseReply(change: AppendCommand): Promise<never>
    {
      await append(change);
      throw new Error('private-service-canary');
    }
    const appendSpy = vi.spyOn(nats.store, 'append');
    appendSpy.mockImplementationOnce(loseReply);
    await assert.rejects(applyRoutineStop(nats.store, RoutineExample.Silo, reference, actor,
      { enabled: true }), { message: /^Routine budget Stop unavailable$/u });
    vi.restoreAllMocks();
    await waitForDuplicateWindow(nats);
    await nats.stop();
    await nats.restart();
    useBudget(nats.store);
    await actor.start();
    const before = await nats.store.head();
    const results = await Promise.all([
      applyRoutineStop(nats.store, RoutineExample.Silo, reference, actor, { enabled: true }),
      applyRoutineStop(nats.store, RoutineExample.Silo, reference, actor, { enabled: true }),
    ]);
    const resultsCheck = expect(results);
    resultsCheck.toEqual([{ status: RoutineExample.Confirmed }, { status: RoutineExample.Confirmed }]);
    assert.equal(await nats.store.head(), before);
    const responseCheck = expect(actor.state.roots[0]);
    responseCheck.toMatchObject({ requesterId: ActorId.Alice, stop: {
      reason: RoutineExample.Stopped, sourceEventId: saved.eventId } });
    await assert.rejects(actor.beginCall(call, undefined, undefined, root.rootId),
      { reason: RoutineExample.Stopped });

    /** Check that the writer still has permission to charge the root. */
    async function fresh()
    {}
    const dispatch = { callId: 'free', decisionId: 'decision', bodyDigest: '0'.repeat(64),
      rootId: root.rootId, modelCall: { ...call, model: 'mcp-zero-cost' } };
    await assert.rejects(actor.admitDispatch(dispatch, fresh), { reason: RoutineExample.Stopped });
    assert.equal(rootTotals(actor.state, root.rootId).heldCents, 0);
    const resolution = record('late', `effect-${held}`, 'effect.resolved', {
      reservationId: held, permitId: held, settledCents: 1234, outcome: RoutineExample.Settled,
      resolvedBy: ActorId.Alice, evidence: [{ kind: RoutineExample.Receipt, reference: 'receipt',
        digest: '0'.repeat(64), amountCents: 1234 }] });
    resolution.principal = { kind: MessageField.Human, id: ActorId.Alice };
    await actor.settle(resolution);
    const rootTotalsCheck = expect(rootTotals(actor.state, root.rootId));
    rootTotalsCheck.toEqual({
      settledCents: 1234, heldCents: 0, availableCents: 0 });
    const other = await actor.setRootAllowance({ requesterId: ActorId.Alice, conversationId,
      turnId: RoutineExample.Other, assistantId: RoutineExample.AssistantId,
        payingGroupId: SessionExample.SalesGroup,
      ...selection, allowanceCents: 1000 });
    await actor.beginCall({ ...call, turnId: RoutineExample.Other }, undefined, undefined, other.rootId);
    const applyRoutineStopCheck = expect(await applyRoutineStop(nats.store, RoutineExample.Silo,
      reference, actor, { enabled: true }));
    applyRoutineStopCheck.toEqual({ status: RoutineExample.Confirmed });
    assert.equal(actor.state.roots[0]!.stop?.reason, RoutineExample.Stopped);
  }
  it.each([SessionExample.StopRun, SessionExample.PauseRun, SessionExample.RetireRun,
    SessionExample.LostAuthority, SessionExample.ApprovalDenied, SessionExample.ApprovalExpired,
    SessionExample.AdminChange])(
    'saved %s retains frozen people and uncertain calls through budget failure and restart',
    budgetStopRecovery);

  /** Race a stop against allocation on both sides of the write. */
  async function racingStop(kind: string, afterAllocation: boolean)
  {
    stopping = true;
    const request = await stopRequest();
    let saved: Awaited<ReturnType<typeof prohibit>>;
    const append = nats.store.append.bind(nats.store);

    /** Apply the stop immediately before or after the allowance is saved. */
    async function race(change: AppendCommand)
    {
      let result: Awaited<ReturnType<typeof append>> | undefined;
      if (afterAllocation) {
        result = await append(change);
      }
      saved = await prohibit(kind, request);
      const reference = { routineId: 'orders', eventId: saved.eventId, position: saved.position };
      const applyRoutineStopCheck = expect(await applyRoutineStop(nats.store, RoutineExample.Silo,
        reference, actor, { enabled: true }));
      applyRoutineStopCheck.toEqual({ status: pendingRun });
      if (result) {
        return result;
      }
      return append(change);
    }
    const appendSpy = vi.spyOn(nats.store, 'append');
    appendSpy.mockImplementationOnce(race);
    await assert.rejects(prepare(), /Routine root refused/u);
    const reference = { routineId: 'orders', eventId: saved!.eventId, position: saved!.position };
    await applyRoutineStop(nats.store, RoutineExample.Silo, reference, actor, { enabled: true });
    if (afterAllocation) {
      assert.equal(actor.state.roots[0]!.stop?.reason, RoutineExample.Stopped);
      useBudget(nats.store);
      await actor.start();
      const before = await nats.store.head();
      await applyRoutineStop(nats.store, RoutineExample.Silo, reference, actor, { enabled: true });
      assert.equal(await nats.store.head(), before);
      assert.equal(actor.state.roots[0]!.stop?.reason, RoutineExample.Stopped);
    } else {
      const rootsCheck = expect(actor.state.roots);
      rootsCheck.toEqual([]);
    }
    await refuses();
  }
  it.each([[SessionExample.StopRun, false], [SessionExample.StopRun, true], [SessionExample.PauseRun,
    false], [SessionExample.PauseRun, true],
    [SessionExample.RetireRun, false], [SessionExample.RetireRun, true]] as const)(
    'owner %s racing allocation is recovered, already saved: %s', racingStop);

  /** Require the recorded event, correct silo and active delivery before stopping. */
  async function stopOperationGuards()
  {
    stopping = true;
    await prepare();
    const saved = await requestRoutineStop(nats.store, binding, ActorId.Alice, await stopRequest());
    const reference = { routineId: 'orders', eventId: saved.eventId, position: saved.position };
    const before = await nats.store.head();
    const applyRoutineStopCheck = expect(await applyRoutineStop(nats.store, RoutineExample.Silo,
      reference, actor));
    applyRoutineStopCheck.toEqual({ status: RoutineExample.Disabled });
    const recoveredStop = expect(await applyRoutineStop(nats.store, RoutineExample.Silo, reference, actor,
      { enabled: true, replay: true }));
    recoveredStop.toEqual({ status: RoutineExample.Disabled });
    for (const changed of [{ ...reference, eventId: RoutineExample.Other },
      { ...reference, routineId: RoutineExample.Other }, { ...reference, position: saved.position - 1 }]) {
      await assert.rejects(applyRoutineStop(nats.store, RoutineExample.Silo, changed, actor,
        { enabled: true }), { message: /^Routine budget Stop unavailable$/u });
    }
    const foreign = new BudgetActor(nats.store, SessionExample.ForeignRun);
    await assert.rejects(applyRoutineStop(nats.store, RoutineExample.Silo, reference, foreign,
      { enabled: true }), { message: /^Routine budget Stop unavailable$/u });
    const connection = await nats.client('command');
    const otherStore = await createEventStore(connection);
    await assert.rejects(applyRoutineStop(otherStore, RoutineExample.Silo, reference, actor,
      { enabled: true }), { message: /^Routine budget Stop unavailable$/u });
    assert.equal(await nats.store.head(), before);
    assert.equal(actor.state.roots[0]!.stop, undefined);
  }
  it('owner Stop cleanup refuses changed evidence and actors, and stays inert by default',
    stopOperationGuards);

  /** Replay the stored allowance through a fresh budget writer. */
  async function recover()
  {
    const append = nats.store.append.bind(nats.store);

    /** Save the event before dropping its acknowledgement. */
    async function loseReply(command: AppendCommand): Promise<never>
    {
      await append(command);
      throw new Error('private-service-canary');
    }
    const appendSpy = vi.spyOn(nats.store, 'append');
    appendSpy.mockImplementationOnce(loseReply);
    await assert.rejects(prepare(), /Routine root refused/u);
    vi.restoreAllMocks();
    await waitForDuplicateWindow(nats);
    await nats.stop();
    await nats.restart();
    const connection = await nats.client('command');
    const store = await createEventStore(connection);
    useBudget(store);
    await actor.start();
    const before = await store.head();
    const prepareCheck = expect(await prepare(store));
    prepareCheck.toMatchObject({ rootId: actor.state.roots[0]!.rootId });
    assert.equal(actor.state.roots.length, 1);
    assert.equal(await store.head(), before);
    const storage = await database('pg');
    try {
      const logger = createLogger('routine-budget-replay', { level: 'silent' });
      const runner = new ProjectionRunner(storage.db, store, logger);
      await runner.initialise(budgets);
      await runner.rebuild(budgets);
      const readBudgetCheck = expect(await readBudget(storage.db, RoutineExample.Silo));
      readBudgetCheck.toEqual(actor.state);
      assert.equal(await store.head(), before);
    } finally {
      await storage.close();
    }
  }
  it('recovers a lost allocation reply after broker and actor restart', recover);

  /** Prepare a spending ceiling before requesting this run’s allowance. */
  async function budget(ceilingCents: number)
  {
    await actor.configure({ scope: globalLimit, ceilingCents, dailyCeilingCents: ceilingCents,
      setBy: ActorId.Alice });
    if (ceilingCents === 0) {
      await refuses();
      return;
    }
    const prepareCheck = expect(await prepare());
    prepareCheck.toMatchObject({ allowanceCents: 1000 });
    await actor.configure({ scope: globalLimit, ceilingCents: 2000, dailyCeilingCents: 2000,
      setBy: ActorId.Alice });
    const repeatedAllowance = expect(await prepare());
    repeatedAllowance.toMatchObject({ allowanceCents: 1000 });
  }
  it.each([0, 1, 700])('checks a %s cent ceiling without resizing the allowance', budget);

  /** Reject caller substitutions for the saved allowance or run. */
  async function supplied(field: string)
  {
    const request = { ...input, [field]: 'caller-choice' };
    await assert.rejects(prepare(nats.store, request), /Routine root refused/u);
    const rootsCheck = expect(actor.state.roots);
    rootsCheck.toEqual([]);
  }
  it.each(['payingGroupId', 'threadId', 'allowanceCents', GrantResource.Model])(
    'refuses caller-selected %s', supplied);

  /** Refuse missing or substituted conversations and messages. */
  async function changedRecord(kind: string)
  {
    const read = nats.store.readStream.bind(nats.store);

    /** Change only the selected record during history replay. */
    async function* altered(...args: Parameters<typeof read>)
    {
      for await (const row of read(...args)) {
        if (row.event.type === kind)
          continue;
        if (kind === SessionExample.ForeignRun && row.event.type === SharedEvent.ConversationCreated) {
          const data = savedEventFields.parse(row.event.data);
          yield { ...row, event: { ...row.event, data: { ...data, createdBy: ActorId.Bob } } };
        } else if (kind === replacedInput && row.event.type === SharedEvent.MessagePosted) {
          const data = savedEventFields.parse(row.event.data);
          const encrypted = ({ utterance: 'Replacement' });
          yield { ...row, event: { ...row.event, data: { ...data, ...encrypted } } };
        } else {
          yield row;
        }
      }
    }
    const readStreamSpy = vi.spyOn(nats.store, 'readStream');
    readStreamSpy.mockImplementation(altered);
    await refuses();
  }
  it.each([SharedEvent.ConversationCreated, SharedEvent.MessagePosted, SessionExample.ForeignRun,
    replacedInput])(
    'refuses missing or substituted %s', changedRecord);

  /** Remove the requester’s or assistant’s permission to use the model. */
  async function revokedModel(granteeKind: string)
  {
    const granteeId = granteeKind === SessionExample.Individual ? ActorId.Alice : RoutineExample.AssistantId;
    const revoked = record('revoked-model', grantStream(GrantResource.Model, SessionExample.PricedModel),
      'grant.revoked', { resourceType: GrantResource.Model, resourceId: SessionExample.PricedModel,
        granteeKind, granteeId, revokedBy: ActorId.Alice });
    await apply([revoked]);
    await refuses();
  }
  it.each([SessionExample.Individual, SessionExample.Assistant])('refuses lost %s model permission',
    revokedModel);

  /** Prevent a retry from moving the saved allowance to another thread. */
  async function changedThread()
  {
    await prepare();
    const changed = { ...selection, threadId: 'other-thread' };
    const worker = { silo: RoutineExample.Silo, binding, workerId: SessionExample.WorkerId,
      checkCurrent, now: clock };
    const before = await nats.store.head();
    const allocation = { selection: changed };
    const saving = allocateRoutineRoot(nats.store, worker, input, actor, allocation);
    await assert.rejects(saving, /Routine root refused/u);
    assert.equal(await nats.store.head(), before);
  }
  it('cannot replace the prepared thread on retry', changedThread);

  /** Change the route used to price the next model request. */
  async function provider(model: string = SessionExample.PricedModel)
  {
    const enabled = record('enabled', SessionExample.BudgetStream, 'provider.managed_calls_enabled',
      { providerId: 'primary', revision: 1, changedBy: ActorId.Alice, expectedProviderSequence: 0 });
    const chosen = record(`choice-${model}`, 'provider-primary', 'provider.model_binding_set',
      { providerId: 'primary', revision: 1, changedBy: ActorId.Alice, expectedProviderSequence: 0,
        model, state: SessionExample.ActiveRun, kind: SessionExample.Assistant,
          dependantId: RoutineExample.AssistantId,
        task: 'chat_turn', previousBindingSequence: 0 });
    await nats.seed([enabled, chosen]);
  }

  /** Refuse an unpriced model before allocating the allowance. */
  async function unknownPrice()
  {
    await provider('unknown-model');
    await refuses();
  }
  it('refuses unknown prices before allocation', unknownPrice);

  /** Change the selected provider or Computer while the worker prepares the run. */
  async function changedPreparation(kind: string)
  {
    if (kind === retryCase) {
      await prepare();
      await provider();
      await refuses();
      return;
    }
    const writer: RootWriter = actor;
    const original = writer.setRootAllowance.bind(writer);

    /** Simulate the selected change during the pending operation. */
    async function change(...args: Parameters<typeof original>)
    {
      if (kind === providerCase) {
        await provider();
      } else {
        const ready = record(SessionExample.ReplacementCase, 'computer-sales-assistant',
          SharedEvent.ComputerReady,
          { assistantId: RoutineExample.AssistantId, computerId: 'computer', generation: 2 });
        await nats.seed([ready]);
      }
      return original(...args);
    }
    const setRootAllowanceSpy = vi.spyOn(writer, 'setRootAllowance');
    setRootAllowanceSpy.mockImplementationOnce(change);
    await assert.rejects(prepare(), /Routine root refused/u);
    const rootsCheck = expect(actor.state.roots);
    rootsCheck.toEqual([]);
  }
  it.each([providerCase, generationField, retryCase])(
    'refuses changed preparation during allocation or retry: %s', changedPreparation);

  /** Compare activity in the prepared thread with unrelated Computer activity. */
  async function computerActivity(sameThread: boolean)
  {

    /** Record the intervening Computer activity. */
    async function activity()
    {
      const threadId = sameThread ? selection.threadId : otherThread;
      const started = record('other-start', 'computer-sales-assistant', SharedEvent.ComputerStarted,
        { assistantId: RoutineExample.AssistantId, computerId: 'computer', conversationId: 'another-chat',
          turnId: 'another-turn', threadId, requesterId: ActorId.Alice, task: 'chat_turn',
          executionMode: Execution.Restricted });
      await nats.seed([started]);
    }
    onAccessCheck(activity);
    if (sameThread) {
      await assert.rejects(prepare(), /Routine root refused/u);
      const rootsCheck = expect(actor.state.roots);
      rootsCheck.toEqual([]);
    } else {
      const prepareCheck = expect(await prepare());
      prepareCheck.toMatchObject({ executionAvailable: false });
    }
  }
  it.each([false, true])('checks computer activity for the selected thread only: %s', computerActivity);

  /** Keep an unresolved provider charge reserved when a run stops. */
  async function retainsHold()
  {
    await prepare();
    const root = actor.state.roots[0]!;
    const call = { requesterId: ActorId.Alice, conversationId, turnId: root.turnId,
      assistantId: RoutineExample.AssistantId, payingGroupId: SessionExample.SalesGroup, ...selection,
      model: SessionExample.PricedModel, priceTableId, contextDigest: '0'.repeat(64) };
    await actor.beginCall(call, undefined, undefined, root.rootId);
    expectedHolds = structuredClone(actor.state.reservations);
    await control(SessionExample.StopRequested);
    await refuses();
    assert.equal(rootTotals(actor.state, root.rootId).heldCents, 0);
  }
  it('retains an existing call when a stopped routine cannot recover allocation', retainsHold);

  /** Recheck the worker’s access after the allowance has been saved. */
  async function lateChange(kind: string)
  {

    /** Simulate the selected change during the pending operation. */
    async function change()
    {
      if (kind === providerCase) {
        await provider();
      } else {
        await control(SessionExample.StopRequested);
      }
    }

    /** Queue a change for the next ownership check. */
    async function arm()
    {
      await Promise.resolve();
      onAccessCheck(change);
    }
    const writer: RootWriter = actor;
    const original = writer.setRootAllowance.bind(writer);

    /** Introduce the change after the writer has reserved the allowance. */
    async function afterAllocation(...args: Parameters<typeof original>)
    {
      const root = await original(...args);
      onAccessCheck(arm);
      return root;
    }
    const setRootAllowanceSpy = vi.spyOn(writer, 'setRootAllowance');
    setRootAllowanceSpy.mockImplementationOnce(afterAllocation);
    await assert.rejects(prepare(), /Routine root refused/u);
    assert.equal(actor.state.roots.length, 1);
  }
  it.each([providerCase, 'stop'])(
    'withholds the receipt after a late %s change', lateChange);

  /** Keep the history busy and check authority again before returning a receipt. */
  async function trafficDuringConfirmation(revocation: string, computerActivity = false)
  {
    holdFixtureClock();
    let appended = 0;

    /** Write unrelated activity in the middle of an access check. */
    async function appendDuringCheck()
    {
      appended += 1;
      const otherConversation = 'another-conversation';
      const data = { conversationId: otherConversation, turnId: `other-turn-${appended}`,
        assistantId: RoutineExample.AssistantId };
      const activity = record(`other-activity-${appended}`, `conversation-${otherConversation}`,
        SharedEvent.TurnStarted, data);
      await nats.seed([activity]);
      if (computerActivity) {
        const started = record(`other-computer-turn-${appended}`, 'computer-sales-assistant',
          SharedEvent.ComputerStarted, { ...data, computerId: 'computer', threadId: otherThread,
            requesterId: ActorId.Alice, task: 'chat_turn', executionMode: Execution.Restricted });
        await nats.seed([started]);
      }
      // Keep traffic arriving on every check, including later receipt passes.
      onAccessCheck(appendDuringCheck);
      if (appended !== 2 || revocation === SessionExample.NoChanges) {
        return;
      }
      if (revocation === SessionExample.Individual) {
        const removed = record('late-removed', RoutineExample.MemberStream, 'member.removed',
          { memberId: ActorId.Alice, removedBy: AccessRole.Admin });
        await nats.seed([removed]);
      } else if (revocation === SessionExample.PayerCase) {
        const removed = record('late-payer-removed', 'team-sales', 'team.member_removed',
          { teamId: SessionExample.SalesGroup, memberId: ActorId.Alice, removedBy: AccessRole.Admin });
        await nats.seed([removed]);
      } else {
        const revoked = record('late-grant-revoked', grantStream(GrantResource.Model,
          SessionExample.PricedModel),
          'grant.revoked', { resourceType: GrantResource.Model, resourceId: SessionExample.PricedModel,
            granteeKind: SessionExample.Individual, granteeId: ActorId.Alice, revokedBy: AccessRole.Admin });
        await nats.seed([revoked]);
      }
    }
    const writer: RootWriter = actor;
    const original = writer.setRootAllowance.bind(writer);

    /** Introduce the change after the writer has reserved the allowance. */
    async function afterAllocation(...args: Parameters<typeof original>)
    {
      const root = await original(...args);
      onAccessCheck(appendDuringCheck);
      return root;
    }
    if (activationMode) {
      onAccessCheck(appendDuringCheck);
      const append = nats.store.append.bind(nats.store);

      /** Record the write that determines when the competing change can run. */
      async function publish(command: AppendCommand)
      {
        // Keep injected traffic in confirmation. Writing on every ownership check inside
        // publication would force a global append conflict on every retry.
        const action = duringCheck;
        onAccessCheck(undefined);
        try {
          return await append(command);
        } finally {
          onAccessCheck(action);
        }
      }
      const appendSpy = vi.spyOn(nats.store, 'append');
      appendSpy.mockImplementation(publish);
    } else {
      const setRootAllowanceSpy = vi.spyOn(writer, 'setRootAllowance');
      setRootAllowanceSpy.mockImplementationOnce(afterAllocation);
    }
    if (revocation === SessionExample.NoChanges) {
      const receipt = await prepare();
      const receiptCheck = expect(receipt);
      receiptCheck.toMatchObject({ status: RoutineExample.Confirmed, executionAvailable: false });
    } else {
      await assert.rejects(prepare(), refusal());
    }
    assert.ok(appended >= 2);
    assert.equal(actor.state.roots.length, 1);
    assert.equal(actor.state.roots[0]!.allowanceCents, 1000);
    const reservationsCheck = expect(actor.state.reservations);
    reservationsCheck.toEqual([]);
    const dispatchesCheck = expect(actor.state.dispatches);
    dispatchesCheck.toEqual([]);
  }

  /** Check that unrelated traffic cannot conceal a revoked permission. */
  async function confirmationRevocation(revocation: string)
  {
    await trafficDuringConfirmation(revocation);
  }
  it.each([SessionExample.NoChanges, SessionExample.Individual, SessionExample.PayerCase, 'grant'])(
    'confirms through sustained unrelated traffic unless access is revoked: %s',
    confirmationRevocation);

  /** Let a second thread continue without blocking this allocation. */
  async function otherThreadDuringConfirmation()
  {
    await trafficDuringConfirmation(SessionExample.NoChanges, true);
  }
  it('confirms through sustained activity in another computer thread', otherThreadDuringConfirmation);

  /** Require an allocated allowance for every activation attempt. */
  function activationTests()
  {

    /** Allocate the root before switching the fixture to activation. */
    async function prepareBeforeActivation()
    {
      await prepare();
    }

    /** Keep the clock fixed while preparing the run for activation. */
    async function allocated()
    {
      await withRoutineFixtureClock(prepareBeforeActivation);
      prepareActivation();
    }
    beforeEach(allocated);

    /** Bind the stop to a recorded approval and its position. */
    async function approvalInput(cause: ApprovalReference)
    {
      const { changeId: _change, ...expected } = await stopRequest();
      return { ...expected, cause };
    }

    /** Change one part of the approval evidence and require refusal. */
    async function invalidApproval(kind: string)
    {
      await prepare();
      const changed: Record<string, string> = {};
      const terminal: Partial<EventEnvelope> = {};
      let state: string = SessionExample.ApprovalDenied;
      if ([approvalRequested, approvalGranted, approvalUsed].includes(kind)) {
        state = kind;
      } else if (kind === earlyExpiry) {
        state = SessionExample.ApprovalExpired;
        terminal.time = '2026-10-11T07:14:59.999Z';
      } else if (kind === AccessRole.Admin || kind === nonOwner) {
        const person = kind === AccessRole.Admin ? AccessRole.Admin : ActorId.Bob;
        terminal.principal = { kind: MessageField.Human, id: person };
        terminal.data = { approvalId: 'ask-Denied', decision: rejectedResult, decidedBy: person };
      } else if (kind === otherRequest) {
        terminal.data = { approvalId: 'another', decision: rejectedResult, decidedBy: ActorId.Alice };
      } else if (kind === changedHold) {
        changed['expiresAt'] = '2026-10-11T07:16:00.000Z';
      } else if (kind === siloField) {
        terminal.silo = SessionExample.ForeignRun;
      } else if ([requesterField, SessionExample.AssistantField, conversationField,
        turnField].includes(kind)) {
        changed[kind] = 'another';
      }
      const cause = await routineAsk(nats.store, state, changed, terminal);
      if (kind === eventIdCase) {
        cause.eventId = 'forged';
      }
      if (kind === positionField) {
        cause.position--;
      }
      if (kind === approvalRequested) {
        const nowSpy = vi.spyOn(Date, 'now');
        nowSpy.mockReturnValue(Date.parse('2026-10-11T08:00:00Z'));
      }
      if (kind.startsWith('root ')) {
        const read = nats.store.readStream.bind(nats.store);
        const field = kind.slice(5);

        /** Present a different allowance while loading the recorded evidence. */
        async function* alteredRoot(...args: Parameters<typeof read>)
        {
          for await (const row of read(...args)) {
            if (row.event.type !== allowanceSet) {
              yield row;
              continue;
            }
            const data = savedEventFields.parse(row.event.data);
            yield { ...row, event: { ...row.event, data: { ...data, [field]: 'another' } } };
          }
        }
        const readStreamSpy = vi.spyOn(nats.store, 'readStream');
        readStreamSpy.mockImplementation(alteredRoot);
      }
      const request = await approvalInput(cause);
      if (kind === SessionExample.Routine) {
        request.routineId = 'another';
      }
      if (kind === RoutineExample.Occurrence) {
        request.occurrenceId = 'another';
      }
      const before = await nats.store.head();
      await assert.rejects(stopRoutineAfterApproval(nats.store, RoutineExample.Silo, request),
        { message: /^Routine approval Stop refused$/u });
      assert.equal(await nats.store.head(), before);
    }
    it.each([approvalRequested, approvalGranted, approvalUsed, earlyExpiry, AccessRole.Admin, nonOwner,
      siloField,
      otherRequest, changedHold,
      requesterField, SessionExample.AssistantField, conversationField, turnField, eventIdCase,
        positionField,
      SessionExample.Routine, RoutineExample.Occurrence, 'root requesterId', 'root assistantId',
        'root payingGroupId',
      'root conversationId', 'root turnId'])(
      'refuses Ask termination with %s evidence without appending', invalidApproval);

    /** Recover a stop backed by an approval after a race or lost reply. */
    async function approvalRecovery(mode: string)
    {
      await prepare();
      const denial = await routineAsk(nats.store, SessionExample.ApprovalDenied);
      const expiry = await routineAsk(nats.store, SessionExample.ApprovalExpired);
      const first = await approvalInput(denial);
      const second = { ...first, cause: expiry };
      const append = nats.store.append.bind(nats.store);

      /** Save the event before dropping its acknowledgement. */
      async function loseReply(change: AppendCommand): Promise<never>
      {
        await append(change);
        throw new Error('private-service-canary');
      }
      if (mode === lostReplyCase) {
        const appendSpy = vi.spyOn(nats.store, 'append');
        appendSpy.mockImplementationOnce(loseReply);
        await assert.rejects(stopRoutineAfterApproval(nats.store, RoutineExample.Silo, first),
          { message: /^Routine approval Stop refused$/u });
      } else {
        const race = await Promise.all([
          stopRoutineAfterApproval(nats.store, RoutineExample.Silo, first),
          stopRoutineAfterApproval(nats.store, RoutineExample.Silo, second),
        ]);
        const responseCheck = expect(race[0]);
        responseCheck.toEqual(race[1]);
      }
      const original = await nats.store.readEvent(await nats.store.head(RoutineExample.RoutineStream));
      vi.restoreAllMocks();
      await waitForDuplicateWindow(nats);
      await nats.stop();
      await nats.restart();
      const before = await nats.store.head();
      const results = await Promise.all([
        stopRoutineAfterApproval(nats.store, RoutineExample.Silo, second),
        stopRoutineAfterApproval(nats.store, RoutineExample.Silo, first),
      ]);
      const responseCheck = expect(results[0]);
      responseCheck.toEqual(results[1]);
      const source = await nats.store.readEvent(results[0].position);
      const sourceCheck = expect(source);
      sourceCheck.toEqual(original);
      assert.equal(await nats.store.head(), before);
      const reference = { routineId: 'orders', ...results[0] };
      const { status: _status, ...stop } = reference;
      const applyRoutineStopCheck = expect(await applyRoutineStop(nats.store, RoutineExample.Silo,
        stop, actor, { replay: true, enabled: true }));
      applyRoutineStopCheck.toEqual({ status: RoutineExample.Disabled });
      const rows = await history(nats.store, RoutineExample.RoutineStream, RoutineExample.Silo);
      let state: ReturnType<typeof foldRoutine> | undefined;
      for (const row of rows) {
        state = foldRoutine(state, row.event);
      }
      const stateCheck = expect(state);
      stateCheck.toMatchObject({ status: SessionExample.ActiveRun, stopRequested: true,
        activeRun: { occurrenceId: RoutineExample.Occurrence }, lastRun: null, executionAvailable: false });
      assert.equal(await nats.store.head(), before);
      const finished = finishedStopRun(RoutineExample.Occurrence);
      const nextDue = due();
      const nextData = savedEventFields.parse(nextDue.data);
      const next = { ...nextDue, id: 'next-due', commandId: 'next-due',
        data: { ...nextData, ...stopRunBinding('next') } };
      const late = { ...finished, id: 'late-finish', commandId: 'late-finish' };
      await nats.seed([finished, next, late]);
      const afterCompletion = await nats.store.head();
      const stopRoutineAfterApprovalCheck = expect(await stopRoutineAfterApproval(nats.store,
        RoutineExample.Silo, first));
      stopRoutineAfterApprovalCheck.toEqual(results[0]);
      assert.equal(await nats.store.head(), afterCompletion);
      const recoveredStop = expect(await applyRoutineStop(nats.store, RoutineExample.Silo, stop, actor,
        { enabled: true }));
      recoveredStop
        .toEqual({ status: RoutineExample.Confirmed });
      const stopCheck = expect(actor.state.roots[0]!.stop);
      stopCheck.toMatchObject({ sourceEventId: original.event.id });
      const budgetPosition = await nats.store.head(SessionExample.BudgetStream);
      expectedStop = (await nats.store.readEvent(budgetPosition)).event;
    }
    it.each([lostReplyCase, 'race'])(
      'Ask termination keeps the first cause after %s, duplicates and restart', approvalRecovery);

    /** Check whether an approval can expire once the worker has used it. */
    async function usedApprovalExpiry(kind: string, restart: boolean)
    {
      await prepare();
      const cause = await routineUsedAsk(nats.store, kind);
      const request = await approvalInput(cause);
      if (restart) {
        await nats.stop();
        await nats.restart();
      }
      const before = await nats.store.head();
      const stopped = await stopRoutineAfterApproval(nats.store, RoutineExample.Silo, request);
      assert.equal(stopped.status, RoutineExample.Confirmed);
      assert.equal(await nats.store.head(), before + 1);
      const saved = await nats.store.readEvent(stopped.position);
      const dataCheck = expect(saved.event.data);
      dataCheck.toMatchObject({ source: 'approval', reason: approvalTimeout,
        cause, occurrenceId: RoutineExample.Occurrence, conversationId, turnId: 'routine-turn-occurrence' });
      const reference = { routineId: 'orders', eventId: stopped.eventId, position: stopped.position };
      const applyRoutineStopCheck = expect(await applyRoutineStop(nats.store, RoutineExample.Silo,
        reference, actor,
        { enabled: true, replay: true }));
      applyRoutineStopCheck.toEqual({ status: RoutineExample.Disabled });
      await nats.stop();
      await nats.restart();
      const stopRoutineAfterApprovalCheck = expect(await stopRoutineAfterApproval(nats.store,
        RoutineExample.Silo, request));
      stopRoutineAfterApprovalCheck.toEqual(stopped);
      const savedRows = await history(nats.store, RoutineExample.RoutineStream, RoutineExample.Silo);
      let state: ReturnType<typeof foldRoutine> | undefined;
      for (const row of savedRows) {
        state = foldRoutine(state, row.event);
      }
      const stateCheck = expect(state);
      stateCheck.toMatchObject({ stopRequested: true, executionAvailable: false,
        activeRun: { occurrenceId: RoutineExample.Occurrence } });
      assert.equal(await nats.store.head(), before + 1);
      const dispatchesCheck = expect(actor.state.dispatches);
      dispatchesCheck.toEqual([]);
    }
    it.each([['expired', false], ['expired', true], [retryCase, true], ['retry used', true]] as const)(
      'stops after proved-unsent use and saved expiry: %s, cold replay %s', usedApprovalExpiry);

    /** Require evidence that the right run used this approval. */
    async function invalidUsedApproval(kind: string)
    {
      await prepare();
      const cause = await routineUsedAsk(nats.store, kind);
      const request = await approvalInput(cause);
      const before = await nats.store.head();
      await assert.rejects(stopRoutineAfterApproval(nats.store, RoutineExample.Silo, request),
        { message: /^Routine approval Stop refused$/u });
      assert.equal(await nats.store.head(), before);
    }
    it.each(['used only', 'missing proof', 'foreign proof', 'uncertain', 'foreign retry'])(
      'refuses used Ask expiry with %s', invalidUsedApproval);

    /** Record that this scenario checks dispatches and reservations itself. */
    function checkDispatch()
    {
      dispatchMode = true;
    }
    registerDispatchCases(checkDispatch);

    /** Let two workers recover the same receipt without authorising another sender. */
    async function admitOnce()
    {
      const before = await nats.store.head();
      const results = await Promise.all([prepare(), prepare()]);
      const responseCheck = expect(results[0]);
      responseCheck.toEqual(results[1]);
      responseCheck.toMatchObject({ status: RoutineExample.Confirmed, executionAvailable: false });
      const prepareCheck = expect(await prepare());
      prepareCheck.toEqual(results[0]);
      assert.equal(await nats.store.head(), before + 1);
      const saved = await history(nats.store, RoutineExample.RoutineStream, RoutineExample.Silo);
      const atCheck = expect(saved.at(-1)!.event);
      atCheck.toMatchObject({ type: SessionExample.ActivationAdmitted,
        data: { senderAttemptId: 'sender-attempt', occurrenceId: RoutineExample.Occurrence } });
      assert.equal(actor.state.roots.length, 1);
      const worker = { silo: RoutineExample.Silo, binding, workerId: SessionExample.WorkerId,
        checkCurrent, now: clock };
      await assert.rejects(admitRoutineActivation(nats.store, worker, input, selection,
        RoutineExample.Other), /Routine activation refused/u);
      assert.equal(await nats.store.head(), before + 1);
    }
    it('two workers recover one exact admission without granting another sender', admitOnce);
    it('recovers only the receipt after a lost reply and broker restart', recovers);
    it.each(lostAccess)('refuses activation after losing %s', losesAccess);
    it.each(lostAccess)('withholds activation receipts after losing %s', losesReceiptAccess);
    it.each(controls)('refuses activation after %s', changedControl);
    it.each(changesDuringWrite)(
      'refuses %s before admission append', changesAtAppend);
    it.each(changesDuringWrite)(
      'withholds the admission after %s while awaiting append', changesAfterAppend);
    it.each([SessionExample.Individual, SessionExample.Assistant])('refuses lost %s model grants',
      revokedModel);
    it.each([SharedEvent.ConversationCreated, SharedEvent.MessagePosted, SessionExample.ForeignRun,
      replacedInput])(
      'refuses changed prepared input: %s', changedRecord);
    it.each([SessionExample.NoChanges, SessionExample.Individual, SessionExample.PayerCase, 'grant'])(
      'admits through sustained traffic unless access changes: %s', confirmationRevocation);
    it('admits through sustained activity in another thread', otherThreadDuringConfirmation);
    it('keeps the original access deadline', expiredWrite);
    it('refuses expired admission receipts', expires);
    it('replays the admission without effects', replay, 30_000);
    it.each(['computer.suspended', SharedEvent.ComputerReady])(
      'keeps admitted input idle with %s', noDelivery);

    /** Reject an allowance with a changed requester, turn or preparation. */
    async function changedAllocation(field: string)
    {
      const read = nats.store.readStream.bind(nats.store);

      /** Change only the selected record during history replay. */
      async function* altered(...args: Parameters<typeof read>)
      {
        for await (const row of read(...args)) {
          if (row.event.type !== allowanceSet) {
            yield row;
            continue;
          }
          if (field === missingRecord)
            continue;
          const data = savedEventFields.parse(row.event.data);
          let value: string | number = 'forged';
          if (field === generationField)
            value = 2;
          if (field === preparationField)
            value = '0'.repeat(64);
          yield { ...row, event: { ...row.event, data: { ...data, [field]: value } } };
        }
      }
      const readStreamSpy = vi.spyOn(nats.store, 'readStream');
      readStreamSpy.mockImplementation(altered);
      await refuses();
    }
    it.each([missingRecord, 'rootId', preparationField, requesterField, turnField,
      'payingGroupId', generationField, 'threadId'])(
      'refuses missing or forged allocation binding: %s', changedAllocation);

    /** Recheck the provider and price selected for this allowance. */
    async function changedChoice(kind: string, late: boolean)
    {

      /** Simulate the selected change during the pending operation. */
      async function change()
      {
        if (kind === providerCase || kind === tariffCase) {
          await provider(kind === tariffCase ? unpricedModel : SessionExample.PricedModel);
        } else {
          const ready = record('replaced-computer', 'computer-sales-assistant', SharedEvent.ComputerReady,
            { assistantId: RoutineExample.AssistantId, computerId: 'computer', generation: 2 });
          await nats.seed([ready]);
        }
      }
      const before = await nats.store.head(RoutineExample.RoutineStream);
      if (late)
        onAccessCheck(change);
      else await change();
      await assert.rejects(prepare(), refusal());
      assert.equal(await nats.store.head(RoutineExample.RoutineStream), before);
    }
    const choices: [string, boolean][] = [[providerCase, false], [tariffCase, false],
      [generationField, false], [providerCase, true], [tariffCase, true], [generationField, true]];
    it.each(choices)('refuses changed %s, after awaited checks: %s', changedChoice);

    /** Wait outside the access deadline and check current access before admitting. */
    async function delayedPreparation(revoked: boolean)
    {
      const read = nats.store.readStream.bind(nats.store);
      const originalNow = performance.now.bind(performance);
      let elapsed = 0;

      /** Simulate time spent waiting for history without making the test sleep. */
      function delayedClock()
      {
        return originalNow() + elapsed;
      }

      /** Introduce a delay before the worker checks its authority. */
      async function* delayed(...args: Parameters<typeof read>)
      {
        yield* read(...args);
        if (args[0] === SessionExample.BudgetStream && args[1] === 1) {
          elapsed += 14_000;
          advanceClock(14_000);
          if (revoked)
            await removeMember();
        }
      }
      const nowSpy = vi.spyOn(performance, 'now');
      nowSpy.mockImplementation(delayedClock);
      const readStreamSpy = vi.spyOn(nats.store, 'readStream');
      readStreamSpy.mockImplementation(delayed);
      const before = await nats.store.head(RoutineExample.RoutineStream);
      if (revoked) {
        await assert.rejects(prepare(), refusal());
        assert.equal(await nats.store.head(RoutineExample.RoutineStream), before);
      } else {
        const prepareCheck = expect(await prepare());
        prepareCheck.toMatchObject({ executionAvailable: false });
      }
    }
    it.each([false, true])('waits 14 seconds outside access, then revoked: %s', delayedPreparation);

    /** Preserve an unresolved charge and the original sender on retry. */
    async function uncertainHold()
    {
      const receipt = await prepare();
      const root = actor.state.roots[0]!;
      const call = { requesterId: ActorId.Alice, conversationId, turnId: root.turnId,
        assistantId: RoutineExample.AssistantId, payingGroupId: SessionExample.SalesGroup, ...selection,
        model: SessionExample.PricedModel, priceTableId, contextDigest: '0'.repeat(64) };
      const hold = await actor.beginCall(call, undefined, undefined, root.rootId);
      await actor.uncertain(hold, 'settle_timeout');
      expectedHolds = structuredClone(actor.state.reservations);
      const prepareCheck = expect(await prepare());
      prepareCheck.toEqual(receipt);
      assert.equal(rootTotals(actor.state, root.rootId).heldCents, 0);
      await control(SessionExample.StopRequested);
      await refuses();
      assert.equal(rootTotals(actor.state, root.rootId).heldCents, 0);
    }
    it('recovers only a receipt while preserving uncertain calls and sender state', uncertainHold);

    /** Withdraw access during the last awaited budget read. */
    async function lastAwaitRevocation()
    {
      const read = nats.store.readStream.bind(nats.store);
      let removed = false;

      /** Remove permission while the worker is confirming the saved receipt. */
      async function* revoke(...args: Parameters<typeof read>)
      {
        yield* read(...args);
        if (!removed && args[0] === SessionExample.BudgetStream && args[1]! > 1) {
          removed = true;
          await removeMember();
        }
      }
      const readStreamSpy = vi.spyOn(nats.store, 'readStream');
      readStreamSpy.mockImplementation(revoke);
      const before = await nats.store.head(RoutineExample.RoutineStream);
      await assert.rejects(prepare(), refusal());
      assert.equal(removed, true);
      assert.equal(await nats.store.head(RoutineExample.RoutineStream), before);
    }
    it('refuses revocation after the last authority check while reading budget changes',
      lastAwaitRevocation);

    /** Check a competing stop against the allowance for this run. */
    async function budgetStop(timing: string, ownRoot: boolean)
    {
      let rootId = actor.state.roots[0]!.rootId;
      if (!ownRoot) {
        const binding = { requesterId: ActorId.Alice, conversationId: 'other-conversation',
          turnId: 'other-turn', assistantId: RoutineExample.AssistantId,
            payingGroupId: SessionExample.SalesGroup,
          ...selection, allowanceCents: 100 };
        const otherRoot = await actor.setRootAllowance(binding);
        rootId = otherRoot.rootId;
      }
      const append = nats.store.append.bind(nats.store);
      const read = nats.store.readStream.bind(nats.store);
      const head = nats.store.head.bind(nats.store);
      const before = await head(RoutineExample.RoutineStream);
      const beforePublication = await head();
      let admitted = false;
      let checkedBudget = false;
      let stopped = false;

      /** Record a stop at the selected point in the activation attempt. */
      async function stop()
      {
        stopped = true;
        const saved = record('late-budget-stop', SessionExample.BudgetStream, SessionExample.RootStopped, {
          rootId, reason: spentAllowance, attemptedBoundCents: 1, availableCents: 0,
        });
        saved.source = 'models';
        saved.principal = { kind: MessageField.System, id: 'models' };
        expectedStop = saved;
        await nats.seed([saved]);
      }

      /** Record the write that determines when the competing change can run. */
      async function publish(command: AppendCommand)
      {
        if (timing === beforePublicationCase)
          await stop();
        const result = await append(command);
        admitted = result.status === WorkStatus.Appended;
        return result;
      }

      /** Observe budget reads while confirming the receipt. */
      async function* readBudget(...args: Parameters<typeof read>)
      {
        yield* read(...args);
        // Insert Stop after the bounded admission read, not a provider summary read.
        if (admitted && args[0] === SessionExample.BudgetStream && args[2]! <= performance.now() + 2000) {
          checkedBudget = true;
        }
      }

      /** Interrupt confirmation with a saved stop. */
      async function stopDuringReceipt(...args: Parameters<typeof head>)
      {
        if (checkedBudget && !stopped && args[0] === RoutineExample.MemberStream)
          await stop();
        return head(...args);
      }
      const appendSpy = vi.spyOn(nats.store, 'append');
      appendSpy.mockImplementationOnce(publish);
      const readStreamSpy = vi.spyOn(nats.store, 'readStream');
      readStreamSpy.mockImplementation(readBudget);
      const headSpy = vi.spyOn(nats.store, 'head');
      headSpy.mockImplementation(stopDuringReceipt);
      const outcomes = await Promise.allSettled([prepare()]);
      assert.equal(stopped, true);
      const budget = await history(nats.store, SessionExample.BudgetStream, RoutineExample.Silo);
      const atCheck = expect(budget.at(-1)!.event);
      atCheck.toEqual(expectedStop);
      if (ownRoot) {
        const responseCheck = expect(outcomes[0]);
        responseCheck.toMatchObject({ status: rejectedResult, reason: new Error(refusal().source) });
      } else {
        const responseCheck = expect(outcomes[0]);
        responseCheck.toMatchObject({ status: fulfilledResult,
          value: { status: RoutineExample.Confirmed, executionAvailable: false } });
      }
      const expectedPosition = timing === beforePublicationCase ? before : beforePublication + 1;
      assert.equal(await head(RoutineExample.RoutineStream), expectedPosition);
    }
    const stopCases: [string, boolean][] = [
      [beforePublicationCase, true], ['during receipt confirmation', true],
      ['during receipt confirmation', false],
    ];
    it.each(stopCases)('checks budget Stop %s for its own root: %s', budgetStop);

  }
  describe('routine activation', activationTests);

  /** Check that preparation did not send a request or change unrelated reservations. */
  async function noEffects()
  {
    if (dispatchMode)
      return;
    const dispatchesCheck = expect(actor.state.dispatches);
    dispatchesCheck.toEqual([]);
    if (stopping)
      return;
    const saved = await history(nats.store, SessionExample.BudgetStream, RoutineExample.Silo);
    for (const row of saved) {
      if (row.event.type === SessionExample.RootStopped) {
        const eventCheck = expect(row.event);
        eventCheck.toEqual(expectedStop);
        continue;
      }
      assert.match(row.event.type, /^(budget\.(ceiling_set|period_started|root_allowance_set|reserved)|provider\.managed_calls_enabled)$/u);
    }
    const reservationsCheck = expect(actor.state.reservations);
    reservationsCheck.toEqual(expectedHolds);
    const finalDispatches = expect(actor.state.dispatches);
    finalDispatches.toEqual([]);
  }
  afterEach(noEffects);
}
describe('routine root', routineRootTests);
