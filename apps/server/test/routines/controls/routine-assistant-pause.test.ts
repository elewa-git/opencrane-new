/** @file Check a Routine pause against the saved assistant change and the occupied run. */

import assert from 'node:assert/strict';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { routineDueSchema } from '@opencrane/events/routines';
import { event } from '@opencrane/event-store/testing';
import type { AppendCommand } from '@opencrane/event-store/contract';
import { foldRoutine } from '@opencrane/events/routine-fold';
import { getEventDefinition } from '@opencrane/events/event-lookup';
import { BudgetActor } from '@opencrane/models/budget-actor';
import { readRootStopEvidence } from '@opencrane/models/root-stop-evidence';
import { envelope } from '@opencrane/event-store/model-event';
import { history } from '@opencrane/event-store/event-history';

import { routine } from '../../../../../libs/authz/main/test/routine-fixture.ts';
import { shortDuplicateWindowFixture, waitForDuplicateWindow }
  from '../../support/process/events/duplicate-window.ts';
import { pauseRoutineAfterDeactivation } from '../../../src/routines/restrictions/routine-assistant-pause.ts';
import { RoutineRecord, RoutineExample, RefusalCase, routineFields } from '../examples.ts';
import { ActorId, MessageField } from '../../conversations/examples.ts';

const refusedPause = { message: /^Routine assistant pause refused$/u };

const writeWindowMs = 2000;

const occurrenceField = 'occurrenceId';
const routineField = 'routineId';
const positionField = 'expectedPosition';
const causeField = 'cause';
const missingCause = 'missing';
const afterAdmission = 'admission';
const caseChangedAssistant = 'changed assistant';
const caseUnrelatedAssistant = 'unrelated assistant';

let nats: Awaited<ReturnType<typeof shortDuplicateWindowFixture>>;
let earlier: { eventId: string; position: number };
let input: { routineId: string; occurrenceId: string; expectedPosition: number;
  expectedDefinitionRevision: number; expectedScheduleRevision: number;
  expectedControlRevision: number; cause: { eventId: string; position: number } };
const due = routineDueSchema.parse(getEventDefinition(RoutineRecord.Due)!.example);

/** Record an assistant settings change and return its exact stream position. */
async function settings(active = false, assistantId: string = RoutineExample.AssistantId,
  silo: string = RoutineExample.Silo)
{
  const data = { assistantId, changedBy: 'admin', changedFields: [RoutineExample.Active], active };
  const saved = envelope(silo, `assistant-${assistantId}`, 'assistant.settings_changed', data);
  await nats.seed([saved]);
  return { eventId: saved.id, position: await nats.store.head(saved.subject) };
}

/** Save a due run between two assistant changes to test their order. */
async function setup()
{
  nats = await shortDuplicateWindowFixture();
  earlier = await settings();
  const created = routine(RoutineRecord.Created);
  const saved = { ...created, data: { ...routineFields(RoutineRecord.Created),
    status: RoutineExample.Active } };
  const claimed = { ...event('due', RoutineExample.RoutineStream, RoutineRecord.Due), data: due,
    source: RoutineExample.Server, principal: { kind: MessageField.System, id: RoutineExample.Server } };
  await nats.seed([saved, claimed]);
  input = { routineId: 'orders', occurrenceId: RoutineExample.Occurrence,
    expectedPosition: await nats.store.head(RoutineExample.RoutineStream), expectedDefinitionRevision: 1,
    expectedScheduleRevision: 1, expectedControlRevision: 1, cause: await settings() };
}

/** Restore test doubles and release the temporary event store. */
async function cleanup()
{
  vi.restoreAllMocks();
  await nats?.close();
}
beforeEach(setup);
afterEach(cleanup);

/** Ask Server to pause only the occurrence named by the supplied evidence. */
function pause(request = input)
{
  return pauseRoutineAfterDeactivation(nats.store, RoutineExample.Silo, request);
}

/** Check concurrent and repeated commands use a single saved pause. */
async function savesOnce()
{
  const before = await nats.store.head();
  const [first, concurrent] = await Promise.all([pause(), pause()]);
  const concurrentCheck = expect(concurrent);
  concurrentCheck.toEqual(first);
  const pauseCheck = expect(await pause());
  pauseCheck.toEqual(first);
  assert.equal(await nats.store.head(), before + 1);
  const proof = await readRootStopEvidence(nats.store, RoutineExample.RoutineStream, first.position);
  const dataCheck = expect(proof.event.data);
  dataCheck.toMatchObject({ source: 'access', reason: RoutineExample.Inactive,
    actorId: RoutineExample.Server, affectedRun: RoutineExample.Occurrence, cause: input.cause });
  const activeRunCheck = expect(proof.routine?.activeRun);
  activeRunCheck.toEqual(due);
  const definitionCheck = expect(proof.routine?.definition?.definition);
  definitionCheck.toEqual(due.definition);
  const nextCheck = expect(proof.routine?.definition?.next);
  nextCheck.toEqual(due.slot);
}
it('saves one exact assistant pause and preserves the occupied run and schedule', savesOnce);

/** Change a single field and verify that no pause was added. */
async function refusesChangedInput(field: string)
{
  let value: number | string | typeof input.cause = 2;
  if (field === occurrenceField)
    value = 'another';
  if (field === routineField)
    value = 'another';
  if (field === positionField)
    value = 0;
  if (field === causeField)
    value = { ...input.cause, eventId: 'private-forged-cause' };
  const before = await nats.store.head();
  await assert.rejects(pause({ ...input, [field]: value }), refusedPause);
  assert.equal(await nats.store.head(), before);
}
it.each([routineField, occurrenceField, positionField, 'expectedDefinitionRevision',
  'expectedScheduleRevision', 'expectedControlRevision', causeField])(
  'refuses changed %s without appending', refusesChangedInput);

/** Refuse unrecorded, unrelated or out-of-order assistant changes. */
async function invalidCause(kind: string)
{
  if (kind === RefusalCase.Assistant)
    input.cause = await settings(false, 'another');
  if (kind === RefusalCase.SiloField)
    input.cause = await settings(false, RoutineExample.AssistantId, 'foreign');
  if (kind === RoutineExample.Active)
    input.cause = await settings(true);
  if (kind === missingCause)
    input.cause.position += 100;
  if (kind === RefusalCase.TooEarly)
    input.cause = earlier;
  if (kind === afterAdmission)
    await admit();
  const before = await nats.store.head();
  await assert.rejects(pause(), refusedPause);
  assert.equal(await nats.store.head(), before);
}
it.each([RefusalCase.Assistant, RefusalCase.SiloField, RoutineExample.Active, missingCause, RefusalCase.TooEarly, afterAdmission])(
  'refuses an invalid saved cause: %s', invalidCause);

/** Recover the exact pause after the lost response and later reactivation. */
async function recovery()
{
  const append = nats.store.append.bind(nats.store);

  /** Save the event but interrupt the response to its caller. */
  async function loseReply(change: AppendCommand): Promise<never>
  {
    await append(change);
    throw new Error('private-service-canary');
  }
  const appendSpy = vi.spyOn(nats.store, 'append');
  appendSpy.mockImplementationOnce(loseReply);
  await assert.rejects(pause(), refusedPause);
  const original = await nats.store.readEvent(await nats.store.head(RoutineExample.RoutineStream));
  await settings(true);
  await waitForDuplicateWindow(nats);
  await nats.stop();
  await nats.restart();
  const before = await nats.store.head();
  const [first, concurrent] = await Promise.all([pause(), pause()]);
  const concurrentCheck = expect(concurrent);
  concurrentCheck.toEqual(first);
  const firstCheck = expect(first);
  firstCheck.toEqual({ status: RoutineExample.Confirmed, eventId: original.event.id,
    position: original.sequence });
  assert.equal(await nats.store.head(), before);
  const rows = await history(nats.store, RoutineExample.RoutineStream, RoutineExample.Silo);
  let state: ReturnType<typeof foldRoutine> | undefined;
  for (const row of rows)
    state = foldRoutine(state, row.event);
  const stateCheck = expect(state);
  stateCheck.toMatchObject({ status: RoutineExample.Paused, executionAvailable: false });
  const activeRunCheck = expect(state?.activeRun);
  activeRunCheck.toEqual(due);
  const proof = await readRootStopEvidence(nats.store, RoutineExample.RoutineStream, first.position);
  const savedRun = expect(proof.routine?.activeRun);
  savedRun.toEqual(due);
}
it('recovers a lost reply after deduplication expiry, restart and reactivation', recovery);

/** Check the two-second write deadline and recheck authority after reading history. */
async function writeWindow(kind: string)
{
  const read = nats.store.readStream.bind(nats.store);
  const append = nats.store.append.bind(nats.store);
  const now = performance.now.bind(performance);
  let elapsed = 0;
  let writing = false;

  /** Advance only the test clock while an operation is in progress. */
  function clock()
  {
    return now() + elapsed;
  }

  /** Delay the initial history read without consuming the write deadline. */
  async function* historyFirst(subject: string, from?: number, deadline?: number)
  {
    assert.equal(writing, false);
    yield* read(subject, from, deadline);
    if (subject === RoutineExample.RoutineStream)
      elapsed += 3000;
  }

  /** Delay or change authority just before saving the command. */
  async function publish(change: AppendCommand)
  {
    writing = true;
    assert.ok(change.deadline);
    assert.ok(change.deadline - clock() <= writeWindowMs);
    if (kind === RefusalCase.Expired)
      elapsed += writeWindowMs + 1;
    if (kind === caseChangedAssistant)
      await settings(true);
    if (kind === caseUnrelatedAssistant)
      await settings(false, 'another');
    return append(change);
  }
  const nowSpy = vi.spyOn(performance, 'now');
  nowSpy.mockImplementation(clock);
  const readStreamSpy = vi.spyOn(nats.store, 'readStream');
  readStreamSpy.mockImplementation(historyFirst);
  const appendSpy = vi.spyOn(nats.store, 'append');
  appendSpy.mockImplementationOnce(publish);
  if (kind === RefusalCase.SlowHistory || kind === caseUnrelatedAssistant) {
    const confirmation = expect(await pause());
    confirmation.toMatchObject({ status: RoutineExample.Confirmed });
  } else {
    await assert.rejects(pause(), refusedPause);
    assert.equal(await nats.store.head(RoutineExample.RoutineStream), input.expectedPosition);
  }
}
it.each([RefusalCase.SlowHistory, RefusalCase.Expired, caseChangedAssistant, caseUnrelatedAssistant])(
  'keeps history outside the original two-second write check: %s', writeWindow);

/** Record a matching budget and activation for the occupied run. */
async function admit()
{
  const actor = new BudgetActor(nats.store, RoutineExample.Silo);
  await actor.start(10_000, 10_000, 'sales');
  const binding = { requesterId: ActorId.Alice, assistantId: RoutineExample.AssistantId, payingGroupId: 'sales',
    conversationId: 'chat', turnId: 'turn', threadId: 'thread', computerId: 'computer',
    generation: 1, allowanceCents: 1000 };
  await actor.setRootAllowance(binding);
  const allocation = await nats.store.readEvent(await nats.store.head('budget-test'));
  const data = { ...routineFields('routine.run_activation_admitted'),
    admission: { eventId: allocation.event.id, position: allocation.sequence } };
  const admitted = { ...event('admitted', RoutineExample.RoutineStream, 'routine.run_activation_admitted'),
    source: RoutineExample.Server, principal: { kind: MessageField.System, id: RoutineExample.Server }, data };
  await nats.seed([admitted]);
  input.expectedPosition = await nats.store.head(RoutineExample.RoutineStream);
}

/** Apply a later deactivation to the admitted run. */
async function admittedRun()
{
  await admit();
  input.cause = await settings();
  await savesOnce();
}
it('accepts deactivation after the occupied run admission', admittedRun);

/** Reject a pause request based on an obsolete schedule or definition. */
async function changedLifecycle(field: string)
{
  const data = { ...routineFields(RoutineRecord.Updated), status: RoutineExample.Active, [field]: 2 };
  const updated = { ...routine(RoutineRecord.Created), id: 'updated', commandId: 'updated',
    type: RoutineRecord.Updated, data };
  await nats.seed([updated]);
  input.expectedPosition = await nats.store.head(RoutineExample.RoutineStream);
  input.cause = await settings();
  const expectedField = `expected${field[0]!.toUpperCase()}${field.slice(1)}`;
  const request = { ...input, [expectedField]: 2 };
  const before = await nats.store.head();
  await assert.rejects(pause(request), refusedPause);
  assert.equal(await nats.store.head(), before);
}
it.each(['definitionRevision', 'scheduleRevision', 'controlRevision'])(
  'refuses a later lifecycle with changed %s even with fresh expected values', changedLifecycle);
