/** @file Check which saved Computer and budget records permit a Routine to finish. */

import assert from 'node:assert/strict';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { savedEventFields } from '@opencrane/events-envelope/testing';
import type { EventPayload } from '@opencrane/events-definitions/types';
import type { AppendCommand, AppendResult } from '@opencrane/event-store/contract';
import { event, lostReplyStore } from '@opencrane/event-store/testing';
import { foldRoutineHistory } from '@opencrane/authz/routines';
import { getEventDefinition } from '@opencrane/events/event-lookup';
import { foldRoutine, type RoutineState } from '@opencrane/events/routine-fold';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { BudgetActor } from '@opencrane/models/budget-actor';
import { budgets } from '@opencrane/budgets-accounting';
import { rebuildBudgetProjection } from '@opencrane/budgets-accounting/rebuild';
import { readBudget } from '@opencrane/budgets-pages';
import { totals } from '@opencrane/budgets-replay/totals';
import { history } from '@opencrane/event-store/event-history';
import { createLogger } from '@opencrane/observability';
import { ProjectionRunner } from '@opencrane/projections/runner';
import { rebuildRoutineProjection } from '@opencrane/projections/routine-rebuild';
import { routines } from '@opencrane/projections/routines';

import { database } from '../../../../../libs/projections/main/test/database.ts';
import { shortDuplicateWindowFixture, waitForDuplicateWindow } from '../../support/process/events/duplicate-window.ts';
import * as sender from '../../../src/routines/delivery/routine-sender.ts';
import * as cleanupCommands from '../../../src/routines/recovery/routine-stop-budget.ts';
import { RoutineRecord, RoutineExample, RefusalCase, routineFields } from '../examples.ts';
import { ActorId, Execution } from '../../conversations/examples.ts';
import { finishRoutine } from '../../../src/routines/recovery/routine-finish.ts';

const completeHistory = '';
const refusedFinish = { message: /^Routine finish refused$/u };
const stopRequested = 'routine.run_stop_requested';
const turnStarted = 'computer.turn_started';
const turnClosed = 'computer.turn_closed';
const caseNoAllocation = 'no allocation';
const caseAllocation = 'allocation';
const caseGeneration = 'generation';
const caseNoStart = 'no start';
const caseStartBinding = 'start binding';
const caseNoBudgetStop = 'no budget stop';
const budgetExhausted = 'allowance_exhausted';
const caseNoClosure = 'no closure';
const failedTurn = 'failed';
const completedTurn = 'completed';
const interruptedTurn = 'interrupted';
const caseDescendant = 'descendant';
const successfulRun = 'succeeded';
const caseAgentCompleted = 'agent completed';
const caseSocketLoss = 'socket loss';
const caseTimeout = 'timeout';
const sourceField = 'source';
const principalField = 'principal';
const caseSettlement = 'settlement';
const caseChat = 'chat';
const caseRoutineEdit = 'routine edit';
const uncertainAppend = 'uncertain';
const conflictingAppend = 'conflict';
const unchangedRejection = 'conditional_rejection_unchanged';
const caseThreadReuse = 'thread reuse';

let nats: Awaited<ReturnType<typeof shortDuplicateWindowFixture>>;
let serial: number;
let input: { routineId: string; occurrenceId: string;
  terminalEvidence: { eventId: string; position: number } };
const definition = routineFields(RoutineRecord.Created);
const created = { ...event('created', RoutineExample.RoutineStream, RoutineRecord.Created),
  commandId: 'created', source: RoutineExample.Server,
  principal: { kind: RoutineExample.Human, id: ActorId.Alice }, data: { ...definition, status: RoutineExample.Active } };
const due = { ...created, id: 'due', commandId: 'due', type: RoutineRecord.Due,
  principal: { kind: RoutineExample.System, id: RoutineExample.Server },
  data: getEventDefinition(RoutineRecord.Due)!.example };
const run = foldRoutine(foldRoutine(undefined, created), due).activeRun!;
const root = { rootId: 'allocated-root', conversationId: run.conversationId,
  turnId: run.turnId, threadId: 'private-thread', requesterId: run.definition.ownerId,
  assistantId: run.definition.assistantId, payingGroupId: run.definition.payingGroupId,
  computerId: 'computer', generation: 1, allowanceCents: 1000 };
const computerSubject = `computer-${root.assistantId}`;
const turn = { ...root, task: 'chat_turn', messageId: run.messageId, executionMode: Execution.Restricted };
const { generation: _generation, allowanceCents: _allowance, ...started } = turn;
const { executionMode: _mode, ...closedIdentity } = started;

/** Attribute each saved fact to the service expected to produce it. */
function record(subject: string, type: string, data: EventPayload): EventEnvelope
{
  const id = `fixture-${++serial}`;
  let actor: string = RoutineExample.Server;
  let kind: typeof RoutineExample.Human | typeof RoutineExample.System = RoutineExample.System;
  if (type === RoutineRecord.Created || type === stopRequested) {
    actor = ActorId.Alice;
    kind = RoutineExample.Human;
  } else if (type === turnStarted || type === turnClosed) {
    actor = 'turn-lifecycle';
  }
  return { ...event(id, subject, type), commandId: id, source: RoutineExample.Server,
    principal: { kind, id: actor }, data };
}

/** Seed the event and return its exact position for later checks. */
async function save(subject: string, type: string, data: EventPayload)
{
  const saved = record(subject, type, data);
  await nats.seed([saved]);
  return { eventId: saved.id, position: await nats.store.head(subject) };
}

/** Start with a due occurrence and a fresh event store. */
async function setup()
{
  serial = 0;
  nats = await shortDuplicateWindowFixture();
  await nats.seed([created]);
  await save(RoutineExample.RoutineStream, RoutineRecord.Due, run);
  input = { routineId: 'orders', occurrenceId: RoutineExample.Occurrence,
    terminalEvidence: { eventId: 'missing', position: 1 } };
}

/** Restore the real readers and close the temporary store. */
async function cleanup()
{
  vi.restoreAllMocks();
  await nats?.close();
}
beforeEach(setup);
afterEach(cleanup);

/** Save the selected allocation, Computer start and closure for this run. */
async function evidence(changes: EventPayload = {}, kind = completeHistory)
{
  if (kind !== caseNoAllocation) {
    const allocation = kind === caseAllocation ? { ...root, requesterId: ActorId.Bob } : root;
    await save('budget-test', 'budget.root_allowance_set', allocation);
  }
  await save(computerSubject, 'computer.ready', { assistantId: root.assistantId,
    computerId: root.computerId, generation: kind === caseGeneration ? 2 : 1 });
  if (kind !== caseNoStart) {
    const start = kind === caseStartBinding ? { ...started, threadId: RoutineExample.Other } : started;
    await save(computerSubject, turnStarted, start);
  }
  await save(RoutineExample.RoutineStream, stopRequested,
    getEventDefinition(stopRequested)!.example);
  if (kind !== caseNoBudgetStop) {
    await save('budget-test', 'budget.root_stopped', { rootId: root.rootId,
      reason: budgetExhausted, attemptedBoundCents: 1001, availableCents: 0 });
  }
  if (kind !== caseNoClosure) {
    input.terminalEvidence = await save(computerSubject, turnClosed,
      { ...closedIdentity, status: failedTurn, nativeTermination: 'turn_completed', ...changes });
  }
}

/** Try to finish the occurrence with the fixture’s saved evidence. */
function finish(store = nats.store, request = input, silo: string = RoutineExample.Silo)
{
  return finishRoutine(store, silo, request, { enabled: true });
}

/** Rebuild the Routine from the changes saved for this test. */
async function folded()
{
  let state: RoutineState | undefined;
  const completed = new Map<string, NonNullable<RoutineState['activeRun']>>();
  for (const row of await history(nats.store, RoutineExample.RoutineStream, RoutineExample.Silo)) {
    state = foldRoutineHistory(state, row.event, completed);
  }
  return state!;
}

/** Refuse an invalid finish without adding any events. */
async function refused(request = input, silo: string = RoutineExample.Silo)
{
  const before = await nats.store.head();
  await assert.rejects(finish(nats.store, request, silo), refusedFinish);
  assert.equal(await nats.store.head(), before);
  const responseCheck = expect((await folded()).activeRun);
  responseCheck.toEqual(run);
}

/** Keep a single result across concurrent commands and exact retries. */
async function once(status: typeof failedTurn | typeof completedTurn)
{
  await evidence({ status });
  const before = await nats.store.head();
  const [first, second] = await Promise.all([finish(), finish()]);
  const secondCheck = expect(second);
  secondCheck.toEqual(first);
  await waitForDuplicateWindow(nats);
  await nats.stop();
  await nats.restart();
  const finishCheck = expect(await finish());
  finishCheck.toEqual(first);
  const rows = await history(nats.store, RoutineExample.RoutineStream, RoutineExample.Silo);
  assert.equal(rows.length, 4);
  assert.equal(rows.at(-1)?.sequence, before + 1);
  const atCheck = expect(rows.at(-1)?.event.data);
  atCheck.toMatchObject({ rootId: run.rootId,
    outcome: interruptedTurn, terminalEvidence: input.terminalEvidence });
  const state = await folded();
  assert.equal(state.activeRun, null);
  const nextCheck = expect(state.definition?.next);
  nextCheck.toEqual(run.slot);
  assert.equal(state.status, RoutineExample.Active);
  assert.equal(state.executionAvailable, false);
}
it.each([failedTurn, completedTurn] as const)(
  'finishes a stopped %s turn once across concurrent calls, deduplication expiry and restart',
  once, 20_000);

/** Retry a command after the event store lost its acknowledgement. */
async function lostReply()
{
  await evidence();
  const before = await nats.store.head();
  const lost = await lostReplyStore(nats.connection);
  lost.loseNextReply();
  const first = await finish(lost.store);
  const finishCheck = expect(await finish());
  finishCheck.toEqual(first);
  assert.equal(await nats.store.head(), before + 1);
}
it('recovers the saved finish after losing the append reply', lostReply);
const wrongFields = [
  ['computerId', RoutineExample.Other], ['threadId', RoutineExample.Other], ['turnId', RoutineExample.Other],
  ['conversationId', RoutineExample.Other], ['rootId', RoutineExample.Other], ['requesterId', ActorId.Bob],
  ['payingGroupId', RoutineExample.Other], ['assistantId', RoutineExample.Other], ['messageId', RoutineExample.Other],
  ['sharingClass', 'shared_only'],
] as const;

/** Change one identity field in an otherwise valid Computer closure. */
async function wrongClosure(field: string, value: string)
{
  await evidence({ [field]: value });
  await refused();
}
it.each(wrongFields)('refuses closure with changed %s', wrongClosure);

/** Leave the occurrence in place when part of its proof is missing. */
async function incomplete(kind: string)
{
  await evidence({}, kind);
  await refused();
}
it.each([caseNoAllocation, caseAllocation, caseGeneration, caseStartBinding, caseNoStart, caseNoBudgetStop,
  caseNoClosure])('keeps the slot for %s', incomplete);

/** Reject a command referring to a different deployment or occurrence. */
async function wrongReference(kind: string)
{
  await evidence();
  if (kind === RefusalCase.SiloField) {
    await refused(input, RoutineExample.Other);
  } else if (kind === RoutineExample.Occurrence) {
    await refused({ ...input, occurrenceId: RoutineExample.Other });
  } else {
    const terminalEvidence = { ...input.terminalEvidence, [kind]: kind === RefusalCase.Position ? 1 : RoutineExample.Other };
    await refused({ ...input, terminalEvidence });
  }
}
it.each([RefusalCase.SiloField, RoutineExample.Occurrence, 'eventId', RefusalCase.Position])('refuses wrong %s', wrongReference);

/** Add a delegation while the current run is still active. */
async function descendant(complete = false)
{
  const example = routineFields('delegation.started');
  const { version: _version, computerAdmission: _admission, ...binding } = example;
  const data = { ...binding, ...root, task: 'native_descendant',
    rootTurnId: root.turnId, rootThreadId: root.threadId,
    parentTurnId: root.turnId, parentThreadId: root.threadId,
    turnId: 'child-turn', threadId: 'child-thread' };
  const { allowanceCents: _cents, ...child } = data;
  const saved = record(computerSubject, turnStarted, child);
  saved.principal = { kind: RoutineExample.System, id: RoutineExample.Server };
  await nats.seed([saved]);
  if (complete) {
    const closed = { ...saved, id: `child-close-${serial}`, commandId: `child-close-${serial}`,
      type: turnClosed, data: { ...child, status: failedTurn } };
    await nats.seed([closed]);
  }
}

/** Require the delegated work to finish before the parent can finish. */
async function hasDescendant(complete: boolean)
{
  await evidence();
  await descendant(complete);
  await refused();
}
it.each([false, true])('refuses descendant admission, including pending agreement: closed=%s',
  hasDescendant);

/** Change relevant evidence between the final check and the append. */
async function appendRace(kind: string)
{
  await evidence();
  const append = nats.store.append.bind(nats.store);

  /** Interrupt the selected event store operation to exercise recovery. */
  async function changed(command: AppendCommand)
  {
    if (kind === caseDescendant) {
      await descendant();
    } else {
      await save(computerSubject, 'computer.ready', { assistantId: root.assistantId,
        computerId: root.computerId, generation: 2 });
    }
    return append(command);
  }
  const appendSpy = vi.spyOn(nats.store, 'append');
  appendSpy.mockImplementationOnce(changed);
  await assert.rejects(finish(), refusedFinish);
  const responseCheck = expect((await folded()).activeRun);
  responseCheck.toEqual(run);
}
it.each([caseDescendant, caseGeneration])('rechecks %s changes inside append', appendRace);

/** Refuse completion if the saved facts cannot be read. */
async function unavailableHistory(kind: string)
{
  await evidence();
  const read = nats.store.readStream.bind(nats.store);

  /** Interrupt the selected event store operation to exercise recovery. */
  async function* changed(subject: string, from = 1, deadline = Infinity)
  {
    if (subject === computerSubject) {
      if (kind === failedTurn) {
        throw new Error('private-service-canary');
      }
      const nowSpy = vi.spyOn(performance, 'now');
      nowSpy.mockReturnValue(deadline + 1);
    }
    yield* read(subject, from, deadline);
  }
  const readStreamSpy = vi.spyOn(nats.store, 'readStream');
  readStreamSpy.mockImplementation(changed);
  await refused();
}
it.each([failedTurn, 'slow'])('keeps the slot after %s history', unavailableHistory);

/** Leave the run untouched while completion is disabled. */
async function defaultReplay()
{
  await evidence();
  const before = await nats.store.head();
  const finishRoutineCheck = expect(await finishRoutine(nats.store, RoutineExample.Silo, input));
  finishRoutineCheck.toEqual({ status: RoutineExample.Disabled });
  const finishRoutineCheckAgain = expect(await finishRoutine(nats.store, RoutineExample.Silo, input, { enabled: true, replay: true }));
  finishRoutineCheckAgain
    .toEqual({ status: RoutineExample.Disabled });
  assert.equal(await nats.store.head(), before);
}
it('appends nothing by default or during replay', defaultReplay);

/** Do not let a late result for one occurrence complete its replacement. */
async function lateClosure()
{
  await evidence();
  const first = await finish();
  const replacement = { ...run, occurrenceId: 'b', conversationId: 'chat-b', turnId: 'turn-b',
    rootId: 'root-b', messageId: 'message-b' };
  await save(RoutineExample.RoutineStream, RoutineRecord.Due, replacement);
  const before = await nats.store.head();
  const finishCheck = expect(await finish());
  finishCheck.toEqual(first);
  await assert.rejects(finish(nats.store, { ...input, occurrenceId: 'b' }), refusedFinish);
  assert.equal(await nats.store.head(), before);
  const responseCheck = expect((await folded()).activeRun);
  responseCheck.toEqual(replacement);
}
it('keeps B occupied when A closure arrives again', lateClosure);

/** Compare the saved Routine and budget views before and after a rebuild. */
async function rebuild()
{
  await evidence();
  const storage = await database('pg');
  const logger = createLogger('routine-finish-test', { level: 'silent' });
  try {
    const modelCall = { ...root, model: 'gpt-6-luna', priceTableId: 'openai-2026-10-02-all-eur95',
      contextDigest: 'a'.repeat(64) };
    const { allowanceCents: _cents, rootId: _root, ...call } = modelCall;
    await save('budget-test', 'budget.reserved', { reservationId: 'hold', permitId: 'permit',
      amountCents: 210, payingGroupId: root.payingGroupId, assistantId: root.assistantId,
      rootId: root.rootId, modelCall: call });
    await finish();
    const priorRuns = await history(nats.store, RoutineExample.RoutineStream, RoutineExample.Silo);
    const first = priorRuns.at(-1);
    assert.ok(first);
    const duplicate = { ...first.event, id: 'duplicate-outcome', commandId: 'duplicate-outcome',
      data: { ...savedEventFields.parse(first.event.data), outcome: successfulRun } };
    await nats.seed([duplicate]);
    const runner = new ProjectionRunner(storage.db, nats.reader, logger);
    await runner.initialise(routines);
    await runner.initialise(budgets);
    await runner.run(routines);
    await runner.run(budgets);
    const before = await storage.db.query('SELECT * FROM routine_occurrences');
    const money = await readBudget(storage.db, RoutineExample.Silo);
    assert.equal(totals(money).reservedCents, 0);
    assert.notEqual(money.roots[0]?.stop, undefined);
    const append = vi.spyOn(nats.store, 'append');
    const stop = vi.spyOn(cleanupCommands, 'applyRoutineStop');
    const senderPreparation = vi.spyOn(sender, 'createRoutineSender');
    const rootStop = vi.spyOn(BudgetActor.prototype, 'stopRoot');
    for (let index = 0; index < 2; index++) {
      await rebuildRoutineProjection(storage.db, nats.reader, logger, { verify: true });
      await rebuildBudgetProjection(storage.db, nats.reader, logger, { verify: true });
      const responseCheck = expect((await storage.db.query('SELECT * FROM routine_occurrences')).rows);
      responseCheck.toEqual(before.rows);
      const readBudgetCheck = expect(await readBudget(storage.db, RoutineExample.Silo));
      readBudgetCheck.toEqual(money);
    }
    const appendCheck = expect(append);
    appendCheck.not.toHaveBeenCalled();
    const stopCheck = expect(stop);
    stopCheck.not.toHaveBeenCalled();
    const senderPreparationCheck = expect(senderPreparation);
    senderPreparationCheck.not.toHaveBeenCalled();
    const rootStopCheck = expect(rootStop);
    rootStopCheck.not.toHaveBeenCalled();
    assert.equal((await folded()).lastRun?.outcome, interruptedTurn);
    await save('budget-test', 'budget.settled', { reservationId: 'hold', permitId: 'permit', settledCents: 260 });
    await runner.run(budgets);
    await rebuildBudgetProjection(storage.db, nats.reader, logger, { verify: true });
    const settled = await readBudget(storage.db, RoutineExample.Silo);
    assert.equal(settled.reservations[0]?.settledCents, 260);
    const rebuiltStop = expect(settled.roots[0]?.stop);
    rebuiltStop.toEqual(money.roots[0]?.stop);
  } finally {
    await storage.close();
  }
}
it('rebuilds without holding legacy estimates and preserves the stopped root and late cost',
  rebuild, 30_000);

/** Require a real terminal closure before releasing the slot. */
async function nonTerminal(kind: string)
{
  await evidence({}, caseNoClosure);
  if (kind === caseAgentCompleted) {
    input.terminalEvidence = await save(`conversation-${run.conversationId}`,
      'agent.turn_completed', { conversationId: run.conversationId, turnId: run.turnId });
  } else if (kind === caseSocketLoss) {
    input.terminalEvidence = await save(computerSubject, 'computer.lost',
      { assistantId: root.assistantId, computerId: root.computerId });
  } else if (kind === caseTimeout) {
    input.terminalEvidence = await save('budget-test', 'budget.reservation_expired',
      { reservationId: uncertainAppend });
  } else {
    input.terminalEvidence.eventId = 'private_output_cleared';
  }
  await refused();
}
it.each([caseAgentCompleted, caseSocketLoss, caseTimeout, 'output clearance'])(
  'does not use %s as termination evidence', nonTerminal);

/** Reject a closure attributed to a different service or principal. */
async function forgedServerRecord(kind: string)
{
  await evidence({}, caseNoClosure);
  const closed = record(computerSubject, turnClosed, { ...started, status: failedTurn, nativeTermination: 'turn_completed' });
  if (kind === sourceField)
    closed.source = 'computer';
  if (kind === principalField)
    closed.principal = { kind: RoutineExample.System, id: 'computer' };
  await nats.seed([closed]);
  input.terminalEvidence = { eventId: closed.id, position: await nats.store.head() };
  await refused();
}
it.each([sourceField, principalField])('refuses closure from a different %s', forgedServerRecord);

/** Refuse an allowance that predates the occurrence. */
async function reusedAllocation()
{
  await evidence();
  await finish();
  await save(RoutineExample.RoutineStream, RoutineRecord.Due, { ...run, occurrenceId: 'reused' });
  await assert.rejects(finish(nats.store, { ...input, occurrenceId: 'reused' }), refusedFinish);
  assert.equal((await folded()).activeRun?.occurrenceId, 'reused');
}
it('refuses an allocation saved before the occurrence', reusedAllocation);

/** Require confirmation that native work has stopped. */
async function unconfirmedClosure(status: typeof failedTurn | typeof completedTurn)
{
  await evidence({ status, nativeTermination: undefined });
  await refused();
}
it.each([failedTurn, completedTurn] as const)(
  'keeps the occurrence occupied when %s has no confirmed native termination',
  unconfirmedClosure);

const neighbourRoot = { ...root, rootId: 'neighbour-root', conversationId: 'neighbour-chat',
  turnId: 'neighbour-turn', threadId: 'neighbour-thread' };
type Neighbour = typeof caseAllocation | typeof caseSettlement | typeof caseChat | typeof caseRoutineEdit;

/** Save a change unrelated to the occupied run. */
async function saveNeighbour(kind: Neighbour)
{
  if (kind === caseAllocation) {
    await save('budget-test', 'budget.root_allowance_set', neighbourRoot);
  } else if (kind === caseSettlement) {
    await save('budget-test', 'budget.settled', { reservationId: 'neighbour-hold',
      permitId: 'neighbour-permit', settledCents: 260 });
  } else if (kind === caseRoutineEdit) {
    await save(RoutineExample.RoutineStream, stopRequested,
      getEventDefinition(stopRequested)!.example);
  } else {
    await save(computerSubject, turnStarted, { ...started,
      rootId: neighbourRoot.rootId, conversationId: neighbourRoot.conversationId,
      turnId: neighbourRoot.turnId, threadId: neighbourRoot.threadId, messageId: 'neighbour-input' });
  }
}

/** Prepare a second allocation and any required settlement. */
async function neighbourEvidence(kind: Neighbour)
{
  await evidence();
  if (kind === caseSettlement) {
    await save('budget-test', 'budget.root_allowance_set', neighbourRoot);
    await save('budget-test', 'budget.reserved', { reservationId: 'neighbour-hold',
      permitId: 'neighbour-permit', amountCents: 210, rootId: neighbourRoot.rootId,
      payingGroupId: root.payingGroupId, assistantId: root.assistantId });
  }
}
const neighbourCases = [
  [caseAllocation, false], [caseSettlement, false], [caseChat, false],
  [caseAllocation, true], [caseSettlement, true], [caseChat, true], [caseRoutineEdit, true],
] as const;

/** Allow unrelated changes without losing the current result. */
async function finishesWithNeighbour(kind: Neighbour, duringPublication: boolean)
{
  await neighbourEvidence(kind);
  const append = nats.store.append.bind(nats.store);
  const deadlines: number[] = [];
  let injected = false;

  /** Interleave one neighbouring event with the finish attempt. */
  async function appendWithNeighbour(command: AppendCommand)
  {
    deadlines.push(command.deadline!);
    if (injected)
      return append(command);
    injected = true;
    if (!duringPublication) {
      await saveNeighbour(kind);
      return append(command);
    }

    /** Write the selected change only after checking the original history. */
    async function checkThenChange()
    {
      await command.checkAccess!();
      await saveNeighbour(kind);
    }
    return append({ ...command, checkAccess: checkThenChange });
  }
  const appendSpy = vi.spyOn(nats.store, 'append');
  appendSpy.mockImplementation(appendWithNeighbour);
  const result = await finish();
  assert.equal(result.status, RoutineExample.Confirmed);
  assert.equal((await folded()).activeRun, null);
  const rows = await history(nats.store, RoutineExample.RoutineStream, RoutineExample.Silo);

  /** Count terminal records separately from other changes. */
  function isFinish(row: typeof rows[number])
  {
    return row.event.type === RoutineRecord.Finished;
  }
  assert.equal(rows.filter(isFinish).length, 1);
  assert.equal(new Set(deadlines).size, 1);
  if (duringPublication)
    assert.equal(deadlines.length, 2);
}
it.each(neighbourCases)('finishes despite neighbouring %s, during publication=%s',
  finishesWithNeighbour);

/** Avoid resending after an uncertain acknowledgement or expired check. */
async function uncertainOrExpiredConflict(kind: typeof uncertainAppend | typeof RefusalCase.Expired)
{
  await evidence();
  const append = nats.store.append.bind(nats.store);
  let calls = 0;

  /** Interrupt the selected event store operation to exercise recovery. */
  async function changed(command: AppendCommand): Promise<AppendResult>
  {
    calls++;

    /** Inject the conflicting evidence at the point of publication. */
    async function changeAfterCheck()
    {
      await command.checkAccess!();
      await saveNeighbour(caseChat);
    }
    const result = await append({ ...command, checkAccess: changeAfterCheck });
    assert.equal(result.status, conflictingAppend);
    if (kind === RefusalCase.Expired) {
      const nowSpy = vi.spyOn(performance, 'now');
      nowSpy.mockReturnValue(command.deadline! + 1);
      return result;
    }
    return { status: conflictingAppend, outcome: {
      kind: unchangedRejection, rows: [], possiblyPublished: true } };
  }
  const appendSpy = vi.spyOn(nats.store, 'append');
  appendSpy.mockImplementation(changed);
  await assert.rejects(finish(), refusedFinish);
  assert.equal(calls, 1);
  vi.restoreAllMocks();
  const responseCheck = expect((await folded()).activeRun);
  responseCheck.toEqual(run);
}
it.each([uncertainAppend, RefusalCase.Expired] as const)(
  'does not republish after an %s conflict', uncertainOrExpiredConflict);

/** Do not retry a finish whose binding changed under the first attempt. */
async function relevantChangeDuringRetry(kind: typeof caseThreadReuse | typeof caseAllocation | typeof caseGeneration)
{
  await evidence();
  const append = nats.store.append.bind(nats.store);
  let calls = 0;

  /** Interrupt the selected event store operation to exercise recovery. */
  async function changed(command: AppendCommand): Promise<AppendResult>
  {
    calls++;
    if (calls === 1) {

      /** Inject the conflicting evidence at the point of publication. */
      async function changeAfterCheck()
      {
        await command.checkAccess!();
        await saveNeighbour(caseChat);
      }
      return append({ ...command, checkAccess: changeAfterCheck });
    }
    if (kind === caseThreadReuse) {
      await save(computerSubject, turnStarted, { ...started,
        turnId: 'reused-thread-turn', messageId: 'other-input' });
    } else if (kind === caseAllocation) {
      await save('budget-test', 'budget.root_allowance_set', { ...root, allowanceCents: 2000 });
    } else {
      await save(computerSubject, 'computer.ready', { assistantId: root.assistantId,
        computerId: root.computerId, generation: 2 });
    }
    return append(command);
  }
  const appendSpy = vi.spyOn(nats.store, 'append');
  appendSpy.mockImplementation(changed);
  await assert.rejects(finish(), refusedFinish);
  assert.equal(calls, 2);
  const responseCheck = expect((await folded()).activeRun);
  responseCheck.toEqual(run);
}
it.each([caseThreadReuse, caseAllocation, caseGeneration] as const)(
  'rechecks relevant %s changes on a publication retry', relevantChangeDuringRetry);

/** Require ownership until the result has actually been saved. */
async function staleFinishWorker()
{
  await evidence();
  let current = true;

  /** Reject work once the fixture gives up its lease. */
  function requireCurrent()
  {
    if (!current)
      throw new Error('Worker unavailable');
    return Promise.resolve();
  }
  const append = nats.store.append.bind(nats.store);

  /** Withdraw the worker lease immediately before the append. */
  async function loseOwnership(command: AppendCommand)
  {
    current = false;
    return append(command);
  }
  const appendSpy = vi.spyOn(nats.store, 'append');
  appendSpy.mockImplementationOnce(loseOwnership);
  const options = { enabled: true, requireCurrent };
  await assert.rejects(finishRoutine(nats.store, RoutineExample.Silo, input, options), refusedFinish);
  const responseCheck = expect((await folded()).activeRun);
  responseCheck.toEqual(run);
}
it('refuses a worker that loses ownership immediately before finish publication', staleFinishWorker);
