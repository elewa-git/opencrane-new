/** @file Check that an administrator can reassign a Routine without sharing previous work. */

import assert from 'node:assert/strict';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import type { EventPayload } from '@opencrane/events-definitions/types';
import { createStore } from '@opencrane/authz/client';
import { memberAuthorisation } from '@opencrane/authz/members';
import { rebuildMembers } from '@opencrane/authz/rebuild';
import type { AppendCommand } from '@opencrane/event-store/contract';
import { event } from '@opencrane/event-store/testing';
import { foldRoutine } from '@opencrane/events/routine-fold';
import { routineControlSchema } from '@opencrane/events/routines';
import { getEventDefinition } from '@opencrane/events/event-lookup';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { createLogger } from '@opencrane/observability';
import { ProjectionRunner } from '@opencrane/projections/runner';
import { rebuildRoutineProjection } from '@opencrane/projections/routine-rebuild';
import { routines } from '@opencrane/projections/routines';
import { history } from '@opencrane/event-store/event-history';

import { openfga } from '../../../../../libs/authz/main/test/services.ts';
import { joinedMember, routine } from '../../../../../libs/authz/main/test/routine-fixture.ts';
import { database } from '../../../../../libs/projections/main/test/database.ts';
import { shortDuplicateWindowFixture, waitForDuplicateWindow } from '../../support/process/events/duplicate-window.ts';
import { reassignRoutine } from '../../../src/routines/management/routine-reassign.ts';
import { retireRoutine } from '../../../src/routines/management/routine-retire.ts';
import { RoutineRecord, RoutineExample, RefusalCase } from '../examples.ts';
import { ActorId, MessageField } from '../../conversations/examples.ts';

const refusedReassignment = { message: /^Routine reassignment refused$/u };
const unavailableReassignment = { message: /^Routine reassignment unavailable$/u };
const changedIntent = { message: /^Routine reassignment conflict$/u };

const writeWindowMs = 2000;

const teamOwner = 'team';
const adminMember = 'admin';
const roleUpdated = 'member.role_changed';
const memberAccess = 'member';
const removedMember = 'member.removed';
const caseOrdinaryOwner = 'ordinary owner';
const caseOrdinaryMember = 'ordinary member';
const caseRemovedAdmin = 'removed admin';
const caseDemotedAdmin = 'demoted admin';
const caseRemovedRecipient = 'removed recipient';
const caseMissingRecipient = 'missing recipient';
const caseSameOwner = 'same owner';
const caseOccupied = 'occupied';
const caseStopped = 'stopped';
const caseLegacy = 'legacy';
const caseRoutineReceipt = 'routine receipt';
const caseRoleReceipt = 'role receipt';
const caseRecipientReceipt = 'recipient receipt';
const caseAssistantInactive = 'assistant inactive';
const casePayerLost = 'payer lost';
const caseAssistantGroupLost = 'assistant group lost';
const caseUnappliedReceipt = 'unapplied receipt';
const ownershipReadFailed = 'demoted admin with failed ownership';
const assistantStream = 'assistant-sales-assistant';
const caseRecipientRemoved = 'recipient removed';
const caseUnrelatedActivity = 'unrelated activity';
const assistantChat = 'agent_session';
const fulfilledPromise = 'fulfilled';

let nats: Awaited<ReturnType<typeof shortDuplicateWindowFixture>>;
let fga: Awaited<ReturnType<typeof openfga>>;
let binding: Awaited<ReturnType<typeof createStore>>;
let input: { changeId: string; routineId: string; ownerId: string; expectedPosition: number;
  expectedDefinitionRevision: number; expectedScheduleRevision: number;
  expectedControlRevision: number };
const original = foldRoutine(undefined, routine(RoutineRecord.Created)).definition!;

/** Fail when a replay unexpectedly queries a live service. */
function noSql(): never
{
  throw new Error('Unexpected SQL write');
}
const db = { query: noSql };

/** Build the recorded change with the selected principal and role. */
function record(id: string, subject: string, type: string, data: EventPayload): EventEnvelope
{
  return { ...event(id, subject, type), source: RoutineExample.Server, commandId: id, data };
}

/** Apply the member or Routine event to the test authorisation store. */
async function apply(records: EventEnvelope[])
{
  await nats.seed(records);
  const auth = memberAuthorisation(binding, nats.store);
  for (const saved of records) await auth.handler.handle(saved, db);
}

/** Prepare the source owner, intended recipient and administrator. */
async function setup()
{
  nats = await shortDuplicateWindowFixture();
  fga = await openfga();
  binding = await createStore(fga.apiUrl, RoutineExample.Silo);
  const records = [ActorId.Alice, adminMember, ActorId.Bob, 'carol'].map(joinedMember);
  for (const teamId of ['sales', 'billing']) {
    records.push(record(`created-${teamId}`, `team-${teamId}`, 'team.created',
      { teamId, name: teamId, createdBy: ActorId.Alice }));
    for (const memberId of [ActorId.Alice, ActorId.Bob, 'carol']) {
      records.push(record(`added-${teamId}-${memberId}`, `team-${teamId}`, 'team.member_added',
        { teamId, memberId, addedBy: ActorId.Alice }));
    }
  }
  records.push(record(RefusalCase.Assistant, assistantStream, 'assistant.created',
    { assistantId: RoutineExample.AssistantId, kind: teamOwner, ownerId: 'billing', payingGroupId: 'sales' }));
  records.push(routine(RoutineRecord.Created));
  await apply(records);
  input = { changeId: 'orders:reassign', routineId: 'orders', ownerId: ActorId.Bob,
    expectedPosition: await nats.store.head(RoutineExample.RoutineStream), expectedDefinitionRevision: 1,
    expectedScheduleRevision: 1, expectedControlRevision: 1 };
}

/** Release the authorisation and event stores after each change. */
async function cleanup()
{
  vi.restoreAllMocks();
  await fga?.close();
  await nats?.close();
}
beforeEach(setup, 30_000);
afterEach(cleanup);

/** Submit the command under the selected member identity. */
function reassign(memberId: string = adminMember, request = input)
{
  return reassignRoutine(nats.store, binding, memberId, request);
}

/** Read the Routine’s saved changes in sequence. */
function rows()
{
  return history(nats.store, RoutineExample.RoutineStream, RoutineExample.Silo, performance.now() + 10_000);
}

/** Project the most recent saved command into authorisation. */
async function applySaved()
{
  const saved = await rows();
  const authorisation = memberAuthorisation(binding, nats.store);
  const last = saved.at(-1);
  assert.ok(last);
  await authorisation.handler.handle(last.event, db);
}

/** Record a lifecycle change and advance the expected stream position. */
async function saveRoutine(type: string)
{
  const data = getEventDefinition(type)!.example;
  const saved = record(type, RoutineExample.RoutineStream, type, data);
  let actorId: string = RoutineExample.Server;
  if ('actorId' in data)
    actorId = routineControlSchema.shape.actorId.parse(data['actorId']);
  saved.principal = { kind: actorId === RoutineExample.Server ? MessageField.System : MessageField.Human, id: actorId };
  await nats.seed([saved]);
  input.expectedPosition = await nats.store.head(RoutineExample.RoutineStream);
  let state = foldRoutine(undefined, routine(RoutineRecord.Created));
  for (const row of await rows()) state = foldRoutine(state, row.event);
  input.expectedControlRevision = state.definition!.controlRevision;
}

/** Simulate a role or membership change while the command is in flight. */
async function changeMember(memberId: string = adminMember, type = roleUpdated)
{
  let data: EventPayload = { memberId, previousRole: adminMember, newRole: memberAccess, changedBy: ActorId.Alice };
  if (type === removedMember)
    data = { memberId, removedBy: ActorId.Alice };
  const changed = record(`${memberId}-${type}`, `member-${memberId}`, type, data);
  await nats.seed([changed]);
}

/** Preserve the schedule and save one change across concurrent requests. */
async function savesOnce()
{
  const before = await nats.store.head();
  const [first, concurrent] = await Promise.all([reassign(), reassign()]);
  const concurrentCheck = expect(concurrent);
  concurrentCheck.toEqual(first);
  assert.equal(await nats.store.head(), before + 1);
  const keys = Object.keys(first);
  keys.sort();
  const keysCheck = expect(keys);
  keysCheck.toEqual(['changeId', 'eventId', 'position', 'status']);
  const saved = await rows();
  const atCheck = expect(saved.at(-1)!.event);
  atCheck.toMatchObject({ type: RoutineRecord.Reassigned,
    principal: { kind: MessageField.Human, id: adminMember }, data: { actorId: adminMember, source: adminMember,
      affectedRun: null, definitionRevision: 2, scheduleRevision: 1, controlRevision: 2,
      next: original.next, definition: { ...original.definition,
        ownerId: ActorId.Bob, ownerAdmissionId: 'joined-bob' } } });
  await applySaved();
  const reassignCheck = expect(await reassign());
  reassignCheck.toEqual(first);
  const auth = memberAuthorisation(binding, nats.store);
  assert.equal((await auth.routine(ActorId.Bob, 'orders', 'manage')).allowed, true);
  assert.equal((await auth.routine(ActorId.Alice, 'orders', 'read_metadata')).allowed, false);
  assert.equal((await auth.routine(adminMember, 'orders', 'manage')).allowed, false);
  assert.equal((await auth.actsFor(adminMember, RoutineExample.AssistantId)).allowed, false);
}
it('saves one paused reassignment for identical races, preserving every other definition field', savesOnce);

/** Reject a change without current membership, permission and a free Routine. */
async function refuses(kind: string)
{
  let memberId: string = adminMember;
  if (kind === caseOrdinaryOwner)
    memberId = ActorId.Alice;
  if (kind === caseOrdinaryMember)
    memberId = 'carol';
  if (kind === caseRemovedAdmin)
    await changeMember(adminMember, removedMember);
  if (kind === caseDemotedAdmin)
    await changeMember();
  if (kind === caseRemovedRecipient)
    await changeMember(ActorId.Bob, removedMember);
  if (kind === caseMissingRecipient)
    input.ownerId = 'missing';
  if (kind === caseSameOwner)
    input.ownerId = ActorId.Alice;
  if (kind === RoutineExample.Active)
    await saveRoutine('routine.resumed');
  if (kind === RoutineExample.Retired)
    await saveRoutine('routine.retired');
  if (kind === caseOccupied || kind === caseStopped) {
    await saveRoutine('routine.resumed');
    await saveRoutine(RoutineRecord.Due);
    if (kind === caseStopped)
      await saveRoutine('routine.run_stop_requested');
    await saveRoutine(RoutineRecord.Paused);
  }
  if (kind === caseLegacy) {
    const legacy = record(caseLegacy, 'routine-old', RoutineRecord.Created,
      { routineId: 'old', assistantId: RefusalCase.Assistant, schedule: '* * * * *', createdBy: ActorId.Alice });
    await apply([legacy]);
    input.routineId = 'old';
  }
  if (kind === caseRoutineReceipt)
    await nats.seed([routine(RoutineRecord.Reassigned, 'carol')]);
  if (kind === caseRoleReceipt) {
    const promoted = record('promoted', 'member-admin', roleUpdated,
      { memberId: adminMember, previousRole: adminMember, newRole: adminMember, changedBy: ActorId.Alice });
    await nats.seed([promoted]);
  }
  if (kind === caseRecipientReceipt) {
    const joined = { ...joinedMember(ActorId.Bob), id: 'joined-again', commandId: 'joined-again' };
    await nats.seed([joined]);
  }
  if (kind === caseAssistantInactive) {
    await nats.seed([record('inactive', assistantStream, 'assistant.settings_changed',
      { assistantId: RoutineExample.AssistantId, active: false, changedBy: ActorId.Alice, changedFields: [RoutineExample.Active] })]);
  }
  if (kind === casePayerLost || kind === caseAssistantGroupLost) {
    let teamId = 'sales';
    if (kind === caseAssistantGroupLost)
      teamId = 'billing';
    await nats.seed([record('lost', `team-${teamId}`, 'team.member_removed',
      { teamId, memberId: ActorId.Bob, removedBy: ActorId.Alice })]);
  }
  const before = await nats.store.head();
  await assert.rejects(reassign(memberId, { ...input, expectedPosition: 0 }), refusedReassignment);
  assert.equal(await nats.store.head(), before);
}
it.each([caseOrdinaryOwner, caseOrdinaryMember, caseRemovedAdmin, caseDemotedAdmin,
  caseRemovedRecipient, caseMissingRecipient, caseSameOwner, RoutineExample.Active, RoutineExample.Retired, caseOccupied,
  caseStopped, caseLegacy, caseRoutineReceipt, caseRoleReceipt, caseRecipientReceipt,
  caseAssistantInactive, casePayerLost, caseAssistantGroupLost])(
  'refuses %s before revealing a conflict', refuses);

/** Keep a retry private after the caller loses authority. */
async function privateRetry(kind: string)
{
  await reassign();
  if (kind !== caseUnappliedReceipt)
    await applySaved();
  if (kind === caseRemovedAdmin)
    await changeMember(adminMember, removedMember);
  if (kind === caseDemotedAdmin || kind === ownershipReadFailed) {
    await changeMember();
  }
  if (kind === caseRemovedRecipient)
    await changeMember(ActorId.Bob, removedMember);
  const read = nats.store.readStream.bind(nats.store);
  async function* failed(subject: string, from?: number, deadline?: number)
  {
    const failedOwnership = kind === caseRemovedAdmin || kind === ownershipReadFailed;
    if (failedOwnership && subject === RoutineExample.OwnershipStream ||
        kind === caseRemovedRecipient && subject === assistantStream) {
      throw new Error('private-service-canary');
    }
    yield* read(subject, from, deadline);
  }
  const readStreamSpy = vi.spyOn(nats.store, 'readStream');
  readStreamSpy.mockImplementation(failed);
  const before = await nats.store.head();
  await assert.rejects(reassign(), refusedReassignment);
  assert.equal(await nats.store.head(), before);
}
it.each([caseRemovedAdmin, caseDemotedAdmin, ownershipReadFailed,
  caseRemovedRecipient, caseUnappliedReceipt])(
  'hides an existing receipt and keeps saved removal through dependency failure: %s', privateRetry);

/** Recover the existing receipt after restart and reject a different intent. */
async function recovery()
{
  const append = nats.store.append.bind(nats.store);

  /** Save the event but interrupt the response to its caller. */
  async function lost(change: AppendCommand): Promise<never>
  {
    await append(change);
    throw new Error('private-service-canary');
  }
  const appendSpy = vi.spyOn(nats.store, 'append');
  appendSpy.mockImplementationOnce(lost);
  await assert.rejects(reassign(), unavailableReassignment);
  await applySaved();
  await waitForDuplicateWindow(nats);
  await nats.stop();
  await nats.restart();
  const before = await nats.store.head();
  const reassignCheck = expect(await reassign());
  reassignCheck.toMatchObject({ status: RoutineExample.Confirmed,
    position: await nats.store.head(RoutineExample.RoutineStream) });
  for (const change of [{ ownerId: 'carol' }, { expectedPosition: 0 },
    { expectedDefinitionRevision: 2 }, { expectedScheduleRevision: 2 },
    { expectedControlRevision: 2 }, { changeId: 'orders:other', ownerId: 'carol' }]) {
    await assert.rejects(reassign(adminMember, { ...input, ...change }), changedIntent);
  }
  assert.equal(await nats.store.head(), before);
  assert.equal((await rows()).length, 2);
}
it('recovers a lost reply after duplicate expiry and restart, but conflicts on changed intent', recovery);

/** Retain the original reassignment receipt after retirement. */
async function recoveryAfterRetirement()
{
  const append = nats.store.append.bind(nats.store);

  /** Save the event but interrupt the response to its caller. */
  async function lost(change: AppendCommand): Promise<never>
  {
    await append(change);
    throw new Error('private-service-canary');
  }
  const appendSpy = vi.spyOn(nats.store, 'append');
  appendSpy.mockImplementationOnce(lost);
  await assert.rejects(reassign(), unavailableReassignment);
  await applySaved();
  const reassignedRows = await rows();
  const reassigned = reassignedRows.at(-1)!;
  assert.equal(reassigned.event.type, RoutineRecord.Reassigned);
  const originalReceipt = { status: RoutineExample.Confirmed, changeId: input.changeId,
    eventId: reassigned.event.id, position: reassigned.sequence };
  const retirement = { changeId: 'orders:retire', routineId: 'orders',
    expectedPosition: reassigned.sequence, expectedDefinitionRevision: 2,
    expectedScheduleRevision: 1, expectedControlRevision: 2 };
  const confirmation = expect(await retireRoutine(nats.store, binding, ActorId.Bob, retirement));
  confirmation.toMatchObject({ status: RoutineExample.Confirmed, changeId: 'orders:retire' });
  await applySaved();
  const before = await nats.store.head();
  const retiredRows = await rows();
  assert.equal(retiredRows.at(-1)!.event.type, 'routine.retired');
  const reassignCheck = expect(await reassign());
  reassignCheck.toEqual(originalReceipt);
  assert.equal(await nats.store.head(), before);
  assert.equal((await rows()).length, 3);
}
it('recovers the original lost reassignment receipt after the new owner retires the routine',
  recoveryAfterRetirement);

/** Check the two-second write deadline and recheck authority after reading history. */
async function writeWindow(kind: string)
{
  const read = nats.store.readStream.bind(nats.store);
  const append = nats.store.append.bind(nats.store);
  const now = performance.now.bind(performance);
  let elapsed = 0;

  /** Advance only the test clock while an operation is in progress. */
  function clock()
  {
    return now() + elapsed;
  }

  /** Delay history before the final write checks begin. */
  async function* slowHistory(subject: string, from?: number, deadline?: number)
  {
    yield* read(subject, from, deadline);
    if (subject === RoutineExample.RoutineStream)
      elapsed += 3000;
  }

  /** Delay or change authority just before saving the command. */
  async function publish(change: AppendCommand)
  {
    assert.ok(change.deadline);
    assert.ok(change.deadline - clock() <= writeWindowMs);
    if (kind === RefusalCase.Expired)
      elapsed += writeWindowMs + 1;
    if (kind === RefusalCase.Demoted)
      await changeMember();
    if (kind === caseRecipientRemoved)
      await changeMember(ActorId.Bob, removedMember);
    if (kind === caseUnrelatedActivity) {
      await nats.seed([event('chat', 'conversation-other', 'message.posted'),
        event('upload', 'conversation-other', 'file.uploaded')]);
    }
    return append(change);
  }
  const nowSpy = vi.spyOn(performance, 'now');
  nowSpy.mockImplementation(clock);
  const readStreamSpy = vi.spyOn(nats.store, 'readStream');
  readStreamSpy.mockImplementation(slowHistory);
  const appendSpy = vi.spyOn(nats.store, 'append');
  appendSpy.mockImplementationOnce(publish);
  if (kind === RefusalCase.SlowHistory || kind === caseUnrelatedActivity) {
    const confirmation = expect(await reassign());
    confirmation.toMatchObject({ status: RoutineExample.Confirmed });
  } else {
    await assert.rejects(reassign());
    assert.equal(await nats.store.head(RoutineExample.RoutineStream), input.expectedPosition);
  }
}
it.each([RefusalCase.SlowHistory, caseUnrelatedActivity, RefusalCase.Expired, RefusalCase.Demoted, caseRecipientRemoved])(
  'keeps the original small-stream write limit: %s', writeWindow);

/** Rebuild ownership without changing old conversations, runs or spending. */
async function replay()
{
  const storage = await database('pg');
  try {
    await saveRoutine('routine.resumed');
    await saveRoutine(RoutineRecord.Due);
    await saveRoutine(RoutineRecord.Finished);
    await saveRoutine(RoutineRecord.Paused);
    const logger = createLogger('reassign-test', { level: 'silent' });
    const runner = new ProjectionRunner(storage.db, nats.reader, logger);
    await runner.initialise(routines);
    await runner.run(routines);
    const before = await storage.db.query('SELECT * FROM routine_occurrences');
    const responseCheck = expect(before.rows[0]?.['data']);
    responseCheck.toMatchObject({ due: { rootId: 'root',
      definition: { ownerId: ActorId.Alice, payingGroupId: 'sales' } } });
    await apply([record('chat', 'conversation-chat', 'conversation.created',
      { conversationId: 'chat', assistantId: RoutineExample.AssistantId, createdBy: ActorId.Alice,
        mode: assistantChat, payingGroupId: 'sales' })]);
    const charge = record(RoutineExample.Settled, 'budget-test', 'budget.settled',
      { reservationId: 'old-call', permitId: 'old-permit', settledCents: 1234 });
    const reserved = record('reserved', 'budget-test', 'budget.reserved',
      { reservationId: 'old-call', permitId: 'old-permit', rootId: 'root', amountCents: 1300,
        payingGroupId: 'sales', assistantId: RoutineExample.AssistantId });
    await nats.seed([reserved, charge]);
    const budgetPosition = await nats.store.head('budget-test');
    const global = await nats.store.head();
    await reassign();
    await applySaved();
    await runner.run(routines);
    const afterReassignment = expect((await storage.db.query('SELECT * FROM routine_occurrences')).rows);
    afterReassignment.toEqual(before.rows);
    const current = await storage.db.query('SELECT state FROM routines');
    const updated = expect(current.rows[0]?.['state']);
    updated.toMatchObject({ status: RoutineExample.Paused, executionAvailable: false,
      definition: { definition: { ownerId: ActorId.Bob } } });
    const auth = memberAuthorisation(binding, nats.store);
    for (const memberId of [ActorId.Bob, adminMember]) {
      assert.equal((await auth.conversation(memberId, 'chat', 'read')).allowed, false);
    }
    assert.equal((await auth.conversation(ActorId.Alice, 'chat', 'read')).allowed, true);
    assert.equal(await nats.store.head('budget-test'), budgetPosition);
    const append = vi.spyOn(nats.store, 'append');
    const options = { verifyAgainst: binding };
    assert.equal((await rebuildMembers(fga.apiUrl, RoutineExample.Silo, nats.reader, options)).verified, true);
    const verification = { verify: true };
    assert.equal((await rebuildRoutineProjection(storage.db, nats.reader, logger, verification)).verified, true);
    const rebuilt = await storage.db.query('SELECT state FROM routines');
    const replayed = expect(rebuilt.rows);
    replayed.toEqual(current.rows);
    const appendCheck = expect(append);
    appendCheck.not.toHaveBeenCalled();
    assert.equal(await nats.store.head(), global + 1);
  } finally {
    await storage.close();
  }
}
it('applies and cold-replays the saved command without changing completed runs or starting work', replay);

/** Let one administrator update the saved revision at a time. */
async function competingEditors()
{
  const alternative = { ...input, changeId: 'orders:other', ownerId: 'carol' };
  const results = await Promise.allSettled([reassign(), reassign(adminMember, alternative)]);

  /** Count only changes that finished without a conflict. */
  function succeeded(result: typeof results[number])
  {
    return result.status === fulfilledPromise;
  }
  assert.equal(results.filter(succeeded).length, 1);
  const saved = await rows();
  assert.equal(saved.length, 2);
  await applySaved();
  let stale = alternative;
  if (saved.at(-1)!.event.commandId === alternative.changeId)
    stale = input;
  await assert.rejects(reassign(adminMember, stale), changedIntent);
}
it('lets only one of two editors save their reviewed owner', competingEditors);
