import assert from 'node:assert/strict';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createStore } from '@opencrane/authz/client';
import { memberAuthorisation } from '@opencrane/authz/members';
import type { AppendCommand, StoredEvent } from '@opencrane/event-store/contract';
import { event } from '@opencrane/event-store/testing';
import { foldRoutine, type RoutineState } from '@opencrane/events/routine-fold';
import { getEventDefinition } from '@opencrane/events/event-lookup';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { readRootStopEvidence } from '@opencrane/models/root-stop-evidence';
import { openfga } from '../../../../../libs/authz/main/test/services.ts';
import { joinedMember, routine } from '../../../../../libs/authz/main/test/routine-fixture.ts';
import { shortDuplicateWindowFixture, waitForDuplicateWindow }
  from '../../support/process/events/duplicate-window.ts';
import { pauseRoutineAsAdmin } from '../../../src/routines/management/routine-admin-pause.ts';

import { AccessRole, ActorId } from '../../conversations/examples.ts';
import { MemberRecord } from '../../people/wire/membership.ts';
import { RoutineRecord, RoutineExample, RefusalCase } from '../examples.ts';

let nats: Awaited<ReturnType<typeof shortDuplicateWindowFixture>>;
let fga: Awaited<ReturnType<typeof openfga>>;
let binding: Awaited<ReturnType<typeof createStore>>;
let input: { changeId: string; routineId: string; expectedPosition: number;
  expectedDefinitionRevision: number; expectedScheduleRevision: number;
  expectedControlRevision: number };
function noSql(): never
{
  throw new Error('No SQL writes');
}
const db = { query: noSql };

async function setup()
{
  nats = await shortDuplicateWindowFixture();
  fga = await openfga();
  binding = await createStore(fga.apiUrl, RoutineExample.Silo);
  const auth = memberAuthorisation(binding, nats.store);
  const members = [ActorId.Alice, AccessRole.Admin, ActorId.Bob].map(joinedMember);
  const created = routine('routine.created');
  if (!created.data || typeof created.data !== 'object') {
    throw new Error('Missing definition');
  }
  const saved = { ...created, data: { ...created.data, status: RoutineExample.Active } };
  const events = [...members, saved];
  await nats.seed(events);
  for (const record of events) {
    await auth.handler.handle(record, db);
  }
  input = { changeId: 'orders:pause-1', routineId: 'orders',
    expectedPosition: await nats.store.head(RoutineExample.RoutineStream),
    expectedDefinitionRevision: 1, expectedScheduleRevision: 1, expectedControlRevision: 1 };
}
async function cleanup()
{
  vi.restoreAllMocks();
  await fga?.close();
  await nats?.close();
}
beforeEach(setup, 30_000);
afterEach(cleanup);

async function rows()
{
  const saved: StoredEvent[] = [];
  for await (const row of nats.store.readStream(RoutineExample.RoutineStream)) {
    saved.push(row);
  }
  return saved;
}
function pause(memberId: string = AccessRole.Admin, request = input)
{
  return pauseRoutineAsAdmin(nats.store, binding, memberId, request);
}
async function occupy()
{
  const type = RoutineRecord.Due;
  const saved = { ...event('occupied', RoutineExample.RoutineStream, type), source: 'opencrane-server',
    principal: { kind: RoutineExample.System, id: 'opencrane-server' },
    data: getEventDefinition(type)!.example };
  await nats.seed([saved]);
  input.expectedPosition = await nats.store.head(RoutineExample.RoutineStream);
  return saved;
}

async function savesAdminPause()
{
  const occupied = await occupy();
  const before = await nats.store.head();
  const [first, concurrent] = await Promise.all([pause(), pause()]);
  assert.deepEqual(concurrent, first);
  assert.deepEqual(await pause(), first);
  assert.equal(await nats.store.head(), before + 1);
  const saved = await rows();
  const recordCheck = expect(saved.at(-1)?.event);
  recordCheck.toMatchObject({ type: RoutineRecord.Paused,
    principal: { kind: RoutineExample.Human, id: AccessRole.Admin }, data: { actorId: AccessRole.Admin, source: AccessRole.Admin,
      reason: RoutineExample.AdminRequested, affectedRun: RoutineExample.Occurrence, controlRevision: 2 } });
  let state: RoutineState | undefined;
  for (const row of saved) {
    state = foldRoutine(state, row.event);
  }
  const recordCheck2 = expect(state);
  recordCheck2.toMatchObject({ status: RoutineExample.Paused, executionAvailable: false });
  assert.deepEqual(state?.activeRun, occupied.data);
  assert.deepEqual(state?.definition?.definition, state?.activeRun?.definition);
  const auth = memberAuthorisation(binding, nats.store);
  assert.equal((await auth.routine(AccessRole.Admin, 'orders', 'manage')).allowed, false);
  assert.equal((await auth.conversation(AccessRole.Admin, 'conversation', 'read')).allowed, false);
}
it('saves one admin pause with the occupied run and no private access or replay effects',
  savesAdminPause);

async function roleChange(memberId: string = AccessRole.Admin, type: string = MemberRecord.RoleChanged, silo: string = RoutineExample.Silo)
{
  const changed: EventEnvelope = { ...event(`changed-${memberId}`, `member-${memberId}`, type), silo,
    data: { memberId, previousRole: AccessRole.Admin, newRole: AccessRole.Member, changedBy: ActorId.Alice } };
  if (type === MemberRecord.Removed) {
    changed.data = { memberId, removedBy: ActorId.Alice };
  }
  await nats.seed([changed]);
  return changed;
}
async function privateRefusal(kind: string)
{
  await occupy();
  await pause();
  let memberId: string = AccessRole.Admin;
  if (kind === RefusalCase.OrdinaryOwner)
    memberId = ActorId.Alice;
  if (kind === RefusalCase.OrdinaryMember)
    memberId = ActorId.Bob;
  if (kind === RefusalCase.Removed)
    await roleChange(AccessRole.Admin, MemberRecord.Removed);
  if (kind === RefusalCase.Demoted)
    await roleChange();
  if (kind === RefusalCase.MissingRoleReceipt) {
    const changed = await roleChange();
    const promoted = { ...changed, id: 'promoted', commandId: 'promoted',
      data: { memberId: AccessRole.Admin, previousRole: AccessRole.Member, newRole: AccessRole.Admin, changedBy: ActorId.Alice } };
    await nats.seed([promoted]);
  }
  if (kind === RefusalCase.MissingRoutineReceipt) {
    await nats.seed([routine(RoutineRecord.Reassigned, ActorId.Alice)]);
  }
  const before = await nats.store.head();
  for (const change of [{}, { expectedPosition: 0 }, { expectedDefinitionRevision: 99 },
    { changeId: 'orders:unknown' }, { changeId: 'other:pause' }]) {
    const refusal = expect(pause(memberId, { ...input, ...change }));
    await refusal
      .rejects.toThrow(/^Routine admin pause refused$/u);
  }
  assert.equal(await nats.store.head(), before);
}
it.each([RefusalCase.OrdinaryOwner, RefusalCase.OrdinaryMember, RefusalCase.Removed, RefusalCase.Demoted,
  RefusalCase.MissingRoleReceipt, RefusalCase.MissingRoutineReceipt])(
  'refuses %s before disclosing saved receipts or conflicts', privateRefusal);

async function removedBeforeOwnershipFailure()
{
  await occupy();
  await roleChange(AccessRole.Admin, MemberRecord.Removed);
  const before = await nats.store.head();
  const healthyRequest = pause();
  const refusal = expect(healthyRequest);
  await refusal.rejects.toThrow(/^Routine admin pause refused$/u);
  const healthyRefusal = await healthyRequest.catch(captureError);
  assert.equal(await nats.store.head(), before);

  const read = nats.store.readStream.bind(nats.store);
  async function* failedOwnership(subject: string, from?: number, deadline?: number)
  {
    if (subject === RoutineExample.OwnershipStream) {
      throw new Error('private ownership history failure');
    }
    yield* read(subject, from, deadline);
  }
  const readStreamSpy = vi.spyOn(nats.store, 'readStream');
  readStreamSpy.mockImplementation(failedOwnership);
  const failedRequest = pause();
  const refusal2 = expect(failedRequest);
  await refusal2.rejects.toThrow(/^Routine admin pause refused$/u);
  assert.deepEqual(await failedRequest.catch(captureError), healthyRefusal);
  assert.equal(await nats.store.head(), before);
}
function captureError(error: Error)
{
  return error;
}
it('keeps the same refusal and saves nothing after removal when ownership history fails',
  removedBeforeOwnershipFailure);

async function losesReply()
{
  await occupy();
  const append = nats.store.append.bind(nats.store);
  async function lost(change: AppendCommand): Promise<never>
  {
    await append(change);
    throw new Error('private-service-canary');
  }
  const appendSpy = vi.spyOn(nats.store, 'append');
  appendSpy.mockImplementationOnce(lost);
  const refusal = expect(pause());
  await refusal.rejects.toThrow(/^Routine admin pause unavailable$/u);
  await waitForDuplicateWindow(nats);
  await nats.stop();
  await nats.restart();
  const before = await nats.store.head();
  const [first, concurrent] = await Promise.all([pause(), pause()]);
  assert.deepEqual(concurrent, first);
  assert.equal(first.position, await nats.store.head(RoutineExample.RoutineStream));
  assert.equal((await rows()).length, 3);
  for (const change of [{ expectedPosition: 0 }, { expectedDefinitionRevision: 2 },
    { expectedScheduleRevision: 2 }, { expectedControlRevision: 2 },
    { changeId: 'orders:another' }, { changeId: 'another:pause' }]) {
    const refusal = expect(pause(AccessRole.Admin, { ...input, ...change }));
    await refusal
      .rejects.toThrow(/^Routine admin pause conflict$/u);
  }
  assert.equal(await nats.store.head(), before);
}
it('recovers races and lost replies after duplicate expiry and restart, with exact intent',
  losesReply);

async function writeWindow(kind: string)
{
  await occupy();
  const read = nats.store.readStream.bind(nats.store);
  const append = nats.store.append.bind(nats.store);
  const now = performance.now.bind(performance);
  let elapsed = 0;
  let writing = false;
  function clock()
  {
    return now() + elapsed;
  }
  async function* historyFirst(subject: string, from?: number, deadline?: number)
  {
    assert.equal(writing, false);
    yield* read(subject, from, deadline);
    if (subject === RoutineExample.RoutineStream)
      elapsed += 3000;
  }
  async function publish(change: AppendCommand)
  {
    writing = true;
    assert.ok(change.deadline! - clock() <= 2000);
    if (kind === RefusalCase.Expired)
      elapsed += 2001;
    if (kind === RefusalCase.Demoted)
      await roleChange();
    return append(change);
  }
  const nowSpy = vi.spyOn(performance, 'now');
  nowSpy.mockImplementation(clock);
  const readStreamSpy = vi.spyOn(nats.store, 'readStream');
  readStreamSpy.mockImplementation(historyFirst);
  const appendSpy = vi.spyOn(nats.store, 'append');
  appendSpy.mockImplementationOnce(publish);
  if (kind === RefusalCase.SlowHistory) {
    const confirmation = expect(pause());
    await confirmation.resolves.toMatchObject({ status: RoutineExample.Confirmed });
  } else {
    const refusal = expect(pause());
    await refusal.rejects.toThrow();
    vi.restoreAllMocks();
    assert.equal((await rows()).length, 2);
  }
}
it.each([RefusalCase.SlowHistory, RefusalCase.Expired, RefusalCase.Demoted])(
  'keeps history outside the two-second write check: %s', writeWindow);

async function savedAuthority(kind: string)
{
  await occupy();
  const saved = await pause();
  await roleChange(AccessRole.Admin, kind);
  const proof = await readRootStopEvidence(nats.store, RoutineExample.RoutineStream, saved.position);
  const recordCheck = expect(proof.routine);
  recordCheck.toMatchObject({ status: RoutineExample.Paused, executionAvailable: false,
    activeRun: { occurrenceId: RoutineExample.Occurrence } });
}
it.each([MemberRecord.Removed, MemberRecord.RoleChanged])(
  'validates authority at the saved pause despite later %s', savedAuthority);

async function siloOwnerPause()
{
  await occupy();
  const joined = joinedMember('owner');
  const owner = { ...joined, data: { memberId: 'owner', email: 'owner@example.test',
    displayName: 'Owner', role: AccessRole.Owner } };
  const seeded = { ...event('ownership-seed-test', RoutineExample.OwnershipStream, 'ownership.seeded'),
    data: { ownerIds: ['owner'] } };
  const auth = memberAuthorisation(binding, nats.store);
  await nats.seed([owner, seeded]);
  await auth.handler.handle(owner, db);
  await auth.handler.handle(seeded, db);
  const saved = await pause('owner');
  const proof = await readRootStopEvidence(nats.store, RoutineExample.RoutineStream, saved.position);
  const recordCheck = expect(proof.event);
  recordCheck.toMatchObject({ principal: { kind: RoutineExample.Human, id: 'owner' },
    data: { actorId: 'owner', source: AccessRole.Admin } });
  const refusal = expect(pause(AccessRole.Admin));
  await refusal.rejects.toThrow(/^Routine admin pause conflict$/u);
}
it('permits a current silo owner and binds retries to the actual actor', siloOwnerPause);
