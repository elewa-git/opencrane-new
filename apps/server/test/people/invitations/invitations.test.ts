/** @file Check who can issue, repeat and renew invitations and read their results. */
import { randomUUID } from 'node:crypto';
import { expect, it, vi } from 'vitest';

import { encodeSession } from '@opencrane/auth/session';
import { history } from '@opencrane/event-store/event-history';
import { event } from '@opencrane/event-store/testing';
import type { EventPayload } from '@opencrane/events-definitions/types';
import { PrincipalKind } from '@opencrane/events-envelope';
import { MemberRole, memberInvitedDataSchema } from '@opencrane/events-people-membership';
import { parseEventByType } from '@opencrane/events/parse';
import { groups } from '@opencrane/projections/groups';
import { members } from '@opencrane/projections/members';
import { pgDb } from '@opencrane/projections/postgres';
import { messageJsonSchema } from '@opencrane/protocol-json';
import { memberDirectorySchema } from '@opencrane/protocol-people-members';

import { MemberRecord, MemberReply, MemberRefusal } from '../wire/membership.ts';
import {
  nats,
  input,
  request,
  records,
  memberId,
  email,
  clock,
  invalidBodies,
  app,
  appendAndProject,
  setInvitationTime,
  useInvitationServer,
  server,
  changeRead,
  config,
  binding,
  dbs,
  prepareAcceptanceProjection,
  acceptInvitation,
  expireMemberCounts,
} from './issuing/invitation-server.ts';

const ReadFailure = {
  Session: 'session',
  Organisation: 'organisation',
  Silo: 'silo',
  Cap: 'cap',
  Schema: 'schema',
} as const;
const AccountState = { Active: 'active', Removed: 'removed' } as const;

const adminStream = 'member-admin';
const allMembers = 'member-*';
const CommandRace = {
  Before: 'before_snapshot',
  After: 'after_snapshot',
  During: 'during_access',
  Append: 'before_append',
} as const;

async function createsOnce(role: string)
{
  const appendSpy = vi.spyOn(nats.store, 'append');
  const body = { ...input, email: '  PERSON@EXAMPLE.TEST  ' };
  const response = await request('POST', body, role);
  const createdStatus = expect(response.statusCode);
  createdStatus.toBe(200);
  const cachePolicy = expect(response.headers['cache-control']);
  cachePolicy.toBe('no-store');
  const saved = await records();
  const savedCount = expect(saved);
  savedCount.toHaveLength(1);
  const invitationEvent = expect(saved[0]?.event);
  invitationEvent.toMatchObject({ type: MemberRecord.Invited, commandId: input.commandId,
    principal: { kind: PrincipalKind.Human, id: role }, data: { memberId, email, role: MemberRole.Member,
      invitedBy: role, personalAssistant: 'none' } });
  const data = memberInvitedDataSchema.parse(saved[0]?.event.data);
  const storedDetails = expect(data);
  storedDetails.not.toHaveProperty('invitedIdentity');
  const createdAt = Date.parse(saved[0]!.event.time);
  const recordedAt = expect(saved[0]!.event.time);
  recordedAt.toBe(clock.toISOString());
  const expiryDelay = expect(Date.parse(data.expiresAt!) - createdAt);
  expiryDelay.toBe(7 * 86_400_000);
  const appendRequest = expect(appendSpy.mock.calls[0]?.[0]);
  appendRequest.toMatchObject({ historyChecked: true,
    expectedSequence: 0 });
  const replayed = await request('POST', body, role);
  const retryBody = expect(replayed.json());
  retryBody.toEqual(response.json());
  const writeCount = expect(appendSpy);
  writeCount.toHaveBeenCalledTimes(1);
  const unchangedHistory = expect(await records());
  unchangedHistory.toEqual(saved);
  appendSpy.mockRestore();
}
it.each(['owner', 'admin'])('allows a current %s to invite once and repeat', createsOnce);
async function refusesInvalidBody(body: typeof invalidBodies[number])
{
  const invalidStatus = expect((await request('POST', body)).statusCode);
  invalidStatus.toBe(400);
  const noWrites = expect(await records());
  noWrites.toEqual([]);
}
it.each(invalidBodies)('refuses invalid or oversized invitation input %#', refusesInvalidBody);

async function refusesAccess(sub: string, org: string, origin: string)
{
  const refusedStatus = expect((await request('POST', input, sub, org, origin)).statusCode);
  refusedStatus.toBe(403);
  const noWrites = expect(await records());
  noWrites.toEqual([]);
}
it.each([
  ['member', 'org-acme', 'https://app.example.test'],
  ['unknown', 'org-acme', 'https://app.example.test'],
  ['admin', 'other-org', 'https://app.example.test'],
  ['admin', 'org-acme', 'https://evil.example.test'],
  ['admin', 'org-acme', 'https://app.example.test/'],
])('refuses stale role, identity, organisation or Origin (%s, %s, %s)', refusesAccess);

async function refusesMissingSession()
{
  const options = { method: 'POST' as const, url: '/api/invitations', payload: input };
  const noSession = expect((await app.inject(options)).statusCode);
  noSession.toBe(401);
  const noWrites = expect(await records());
  noWrites.toEqual([]);
}
it('requires an encrypted session', refusesMissingSession);
async function refusesBodyId()
{
  const body = { ...input, memberId: 'someone-else' };
  const mismatched = await request('POST', body);
  const identityRefusal = expect(mismatched.json());
  identityRefusal.toMatchObject({ reason: MemberRefusal.Identity });
  const suppliedStream = expect(await history(nats.store, 'member-someone-else', 'acme'));
  suppliedStream.toEqual([]);
}
it('requires a random UUID for a new invitation', refusesBodyId);
async function refusesActiveTarget()
{
  const data = { memberId: 'existing', displayName: 'Person', email, role: MemberRole.Member };
  await appendAndProject({
    subject: 'member-existing', type: MemberRecord.Joined, data,
  });
  const member = await request('POST');
  const existingMember = expect(member.json());
  existingMember.toMatchObject({ reason: MemberRefusal.AlreadyMember });
  const noWrites = expect(await records());
  noWrites.toEqual([]);
}
it('refuses an active projected target after checking its events', refusesActiveTarget);
async function refusesRemovedStream()
{
  await appendAndProject({
    subject: `member-${memberId}`, type: MemberRecord.Removed, data: { memberId, removedBy: 'admin' },
  });
  const before = await records();
  const body = { ...input, expectedSequence: before[0]!.sequence };
  const removed = await request('POST', body);
  const removedAccess = expect(removed.json());
  removedAccess.toMatchObject({ reason: MemberRefusal.Removed });
  const unchangedHistory = expect(await records());
  unchangedHistory.toEqual(before);
}
it('never reopens a removed invitation stream', refusesRemovedStream);

async function renews(expired: boolean)
{
  await request('POST');
  if (expired) {
    const saved = (await records())[0]!;
    const data = memberInvitedDataSchema.parse(saved.event.data);
    setInvitationTime(new Date(data.expiresAt!));
  }
  const before = await records();
  const body = { ...input, commandId: 'renew-person', role: MemberRole.Admin,
    personalAssistant: 'provision', expectedSequence: before.at(-1)!.sequence };
  const renewalStatus = expect((await request('POST', body)).statusCode);
  renewalStatus.toBe(200);
  const after = await records();
  const savedCount = expect(after);
  savedCount.toHaveLength(before.length + 1);
  const originalHistory = expect(after.slice(0, -1));
  originalHistory.toEqual(before);
  const renewedFields = expect(after.at(-1)?.event.data);
  renewedFields.toMatchObject({ email, role: MemberRole.Admin,
    personalAssistant: 'provision' });
  const prior = memberInvitedDataSchema.parse(before.at(-1)?.event.data);
  const freshId = expect(after.at(-1)?.event.data);
  freshId.not.toMatchObject({ invitationId: prior.invitationId });
}
it.each([false, true])('renews a pending or expired invitation (%s)', renews);
async function refusesChangedReplay(field: string, value: string | number)
{
  const first = await request('POST');
  const originalStatus = expect(first.statusCode);
  originalStatus.toBe(200);
  const before = await records();
  const body = { ...input, [field]: value };
  const changed = await request('POST', body);
  const reusedCommand = expect(changed.json());
  reusedCommand.toMatchObject({ reason: MemberRefusal.Reused });
  const unchangedHistory = expect(await records());
  unchangedHistory.toEqual(before);
}
it.each([['role', 'admin'], ['personalAssistant', 'provision'], ['expectedSequence', 1],
  ['email', 'changed@example.test']])(
  'refuses changed %s under the original command id', refusesChangedReplay);

async function reconcilesLostReply()
{
  const append = nats.store.append.bind(nats.store);
  async function loseReply(command: Parameters<typeof append>[0])
  {
    await append(command);
    return { status: MemberReply.Unavailable, cause: new Error('Reply lost') };
  }
  const spy = vi.spyOn(nats.store, 'append');
  spy.mockImplementation(loseReply);
  const missingStatus = expect((await request('GET')).statusCode);
  missingStatus.toBe(404);
  const unavailableStatus = expect((await request('POST')).statusCode);
  unavailableStatus.toBe(503);
  spy.mockRestore();
  await app.close();
  await nats.stop();
  await nats.restart();
  useInvitationServer(server());
  const before = await records();
  const writes = vi.spyOn(nats.store, 'append');
  const status = await request('GET');
  const recoveredStatus = expect(status.statusCode);
  recoveredStatus.toBe(200);
  const cachePolicy = expect(status.headers['cache-control']);
  cachePolicy.toBe('no-store');
  const change = await changeRead();
  const recordedChange = expect(change.json());
  recordedChange.toMatchObject({ status: MemberReply.Recorded, sequence: before[0]!.sequence,
    recordedAt: before[0]!.event.time, result: messageJsonSchema.parse(status.json()) });
  const repeated = await request('POST');
  const savedReply = expect(repeated.json());
  savedReply.toEqual(status.json());
  const duplicateWrite = expect(writes);
  duplicateWrite.not.toHaveBeenCalled();
  const unchangedHistory = expect(await records());
  unchangedHistory.toEqual(before);
  const deniedStatus = expect((await request('GET', undefined, 'member')).statusCode);
  deniedStatus.toBe(403);
  writes.mockRestore();
}
it('reads the saved command after a lost reply and restart without writing', reconcilesLostReply);

async function demotesDuringRequest(duringHistory: boolean)
{
  let changed = false;
  async function demote()
  {
    if (changed)
      return;
    changed = true;
    const data = { memberId: 'admin', previousRole: MemberRole.Admin, newRole: MemberRole.Member,
      changedBy: 'owner' };
    await appendAndProject({
      subject: 'member-admin', type: MemberRecord.RoleChanged, data, apply: true,
    });
  }
  if (duringHistory) {
    const read = nats.store.readStream.bind(nats.store);
    async function* slowHistory(...args: Parameters<typeof read>)
    {
      yield* read(...args);
      if (args[0] === `member-${memberId}`)
        await demote();
    }
    const slowHistorySpy = vi.spyOn(nats.store, 'readStream');
    slowHistorySpy.mockImplementation(slowHistory);
  } else {
    const head = nats.store.head.bind(nats.store);
    async function earlierAuthority(...args: Parameters<typeof head>)
    {
      const position = await head(...args);
      if (args[0] === adminStream)
        await demote();
      return position;
    }
    const earlierAuthoritySpy = vi.spyOn(nats.store, 'head');
    earlierAuthoritySpy.mockImplementation(earlierAuthority);
  }
  const response = await request('POST');
  const revokedStatus = expect(response.statusCode);
  revokedStatus.toBe(403);
  const noWrites = expect(await records());
  noWrites.toEqual([]);
  vi.restoreAllMocks();
}
it.each([true, false])('refuses demotion during history or the write access check (%s)',
  demotesDuringRequest);

async function refusesStaleReview()
{
  const originalStatus = expect((await request('POST')).statusCode);
  originalStatus.toBe(200);
  const before = await records();
  const body = { ...input, commandId: 'stale-review' };
  const stale = await request('POST', body);
  const staleRequest = expect(stale.json());
  staleRequest.toMatchObject({ reason: MemberRefusal.Concurrent });
  const unchangedHistory = expect(await records());
  unchangedHistory.toEqual(before);
}
it('refuses renewal at a position older than the reviewed invitation', refusesStaleReview);
async function keepsEmailAndIdentity(bound: boolean)
{
  const data = { memberId, email: 'different@example.test', role: MemberRole.Member,
    invitationId: 'earlier', invitedBy: 'admin' };
  let earlier: EventPayload = data;
  if (bound) {
    earlier = { ...data, email,
      invitedIdentity: { issuer: config.issuerUrl, sub: 'another-account' } };
  }
  await appendAndProject({
    subject: `member-${memberId}`, type: MemberRecord.Invited, data: earlier,
  });
  const before = await records();
  const body = { ...input, expectedSequence: before[0]!.sequence };
  const substituted = await request('POST', body);
  const identityChange = expect(substituted.json());
  identityChange.toMatchObject({ reason: MemberRefusal.Identity });
  const unchangedHistory = expect(await records());
  unchangedHistory.toEqual(before);
}
it.each([false, true])('refuses renewal of another email or a bound account (%s)',
  keepsEmailAndIdentity);
async function survivesSlowHistory()
{
  const read = nats.store.readStream.bind(nats.store);
  let delayed = false;
  async function* slowHistory(...args: Parameters<typeof read>)
  {
    yield* read(...args);
    if (args[0] !== `member-${memberId}` || delayed)
      return;
    delayed = true;
    function finish(resolve: () => void)
    {
      setTimeout(resolve, 2100);
    }
    await new Promise<void>(finish);
  }
  const slowHistorySpy = vi.spyOn(nats.store, 'readStream');
  slowHistorySpy.mockImplementation(slowHistory);
  const requestStatus = expect((await request('POST')).statusCode);
  requestStatus.toBe(200);
  const savedCount = expect(await records());
  savedCount.toHaveLength(1);
}
it('finishes slow target history before the two-second write check', survivesSlowHistory);
async function racesSameCommand()
{
  const responses = await Promise.all([request('POST'), request('POST')]);
  const savedCount = expect(await records());
  savedCount.toHaveLength(1);
  const first = responses[0];
  const second = responses[1];
  const initialStatus = expect(first.statusCode);
  initialStatus.toBe(200);
  const repeatedStatus = expect(second.statusCode);
  repeatedStatus.toBe(200);
  const firstReply = expect(first.json());
  firstReply.toEqual(second.json());
  const recordedStatus = expect((await request('POST')).statusCode);
  recordedStatus.toBe(200);
}
it('stores one invitation when identical original commands race', racesSameCommand);
async function refusesWrongSilo()
{
  binding.silo = 'other';
  const deniedStatus = expect((await request('POST')).statusCode);
  deniedStatus.toBe(403);
  const noWrites = expect(await records());
  noWrites.toEqual([]);
}
it('refuses services configured for another silo', refusesWrongSilo);
async function refusesUnavailableIam()
{
  binding.apiUrl = 'http://127.0.0.1:1';
  const unavailableStatus = expect((await request('POST')).statusCode);
  unavailableStatus.toBe(503);
  const noWrites = expect(await records());
  noWrites.toEqual([]);
}
it('saves no invitation when IAM is unavailable', refusesUnavailableIam);

async function refusesTargetJoining()
{
  const data = { memberId, email, role: MemberRole.Member, invitedBy: 'admin',
    invitationId: 'pending' };
  await appendAndProject({
    subject: `member-${memberId}`, type: MemberRecord.Invited, data,
  });
  const read = nats.store.readStream.bind(nats.store);
  let actorReads = 0;
  async function* joinDuringAuthority(...args: Parameters<typeof read>)
  {
    yield* read(...args);
    if (args[0] !== adminStream || ++actorReads !== 2)
      return;
    const joined = { memberId, email, role: MemberRole.Member, displayName: 'Person' };
    await appendAndProject({
      subject: `member-${memberId}`, type: MemberRecord.Joined, data: joined,
    });
  }
  const joinDuringAuthoritySpy = vi.spyOn(nats.store, 'readStream');
  joinDuringAuthoritySpy.mockImplementation(joinDuringAuthority);
  const before = await records();
  const body = { ...input, expectedSequence: before[0]!.sequence };
  const response = await request('POST', body);
  const raceStatus = expect(response.statusCode);
  raceStatus.toBe(409);
  const conflictReply = expect(response.json());
  conflictReply.toMatchObject({ reason: MemberRefusal.Concurrent });
  const after = await records();
  const savedCount = expect(after);
  savedCount.toHaveLength(2);
  const finalChange = expect(after.at(-1)?.event.type);
  finalChange.toBe(MemberRecord.Joined);
}
it('refuses a matching pending target that joins during the write check', refusesTargetJoining);

async function acceptsEmailInvitation()
{
  const created = await request('POST');
  const createdStatus = expect(created.statusCode);
  createdStatus.toBe(200);
  const invitation = created.json<{ invitationId: string }>();
  const before = await records();
  const session = { sub: 'person', orgId: 'org-acme', roles: [],
    email, emailVerified: true, authTime: clock.getTime() / 1000, exp: 2000000000 };
  const headers = { origin: 'https://app.example.test',
    cookie: `${config.cookieName}=${encodeSession(config, session)}` };
  const payload = { memberId, invitationId: invitation.invitationId,
    commandId: 'accept-person', displayName: 'Person' };
  const options = { method: 'POST' as const, url: '/members/join', headers, payload };
  const response = await app.inject(options);
  const joinedStatus = expect(response.statusCode);
  joinedStatus.toBe(200);
  const joinedReply = expect(response.json());
  joinedReply.toMatchObject({ status: MemberReply.Joined, memberId });
  const after = await records();
  const earlierEvents = expect(after.slice(0, -1));
  earlierEvents.toEqual(before);
  const joinedMember = expect(after.at(-1)?.event.data);
  joinedMember.toMatchObject({
    identity: { issuer: config.issuerUrl, sub: 'person' }, personalAssistant: 'none',
  });
  const db = pgDb(dbs.queue);
  await members.apply(db, after.at(-1)!.event, after.at(-1)!.sequence);
  const query = 'SELECT issuer, sub FROM member_identities WHERE silo = $1 AND member_id = $2';
  const expected = [{ issuer: config.issuerUrl, sub: 'person' }];
  const projectedMembership = expect((await db.query(query, ['acme', memberId])).rows);
  projectedMembership.toEqual(expected);
  const retried = await request('POST');
  const retriedInvitation = expect(retried.json());
  retriedInvitation.toEqual(created.json());
  const unchangedHistory = expect(await records());
  unchangedHistory.toEqual(after);
  await members.drop(db);
  await members.create(db);
  for (const row of after) await members.apply(db, row.event, row.sequence);
  const membershipAfterRetry = expect((await db.query(query, ['acme', memberId])).rows);
  membershipAfterRetry.toEqual(expected);
}
it('accepts a route-created email invitation and rebuilds its account binding',
  acceptsEmailInvitation);

async function reinvitesRemovedEmail()
{
  const joined = { memberId: 'old-person', displayName: 'Person', email, role: MemberRole.Member };
  await appendAndProject({
    subject: 'member-old-person', type: MemberRecord.Joined, data: joined,
  });
  await appendAndProject({
    subject: 'member-old-person', type: MemberRecord.Removed,
    data: { memberId: 'old-person', removedBy: 'admin' },
  });
  const old = await history(nats.store, 'member-old-person', 'acme');
  const invitedStatus = expect((await request('POST')).statusCode);
  invitedStatus.toBe(200);
  const newRecords = expect(await records());
  newRecords.toHaveLength(1);
  const oldRecords = expect(await history(nats.store, 'member-old-person', 'acme'));
  oldRecords.toEqual(old);
}
it('uses a new opaque id when inviting a removed member email again', reinvitesRemovedEmail);

async function refusesOtherAdminReplay()
{
  const originalStatus = expect((await request('POST')).statusCode);
  originalStatus.toBe(200);
  const before = await records();
  const response = await request('POST', input, 'owner');
  const conflictStatus = expect(response.statusCode);
  conflictStatus.toBe(409);
  const creatorRefusal = expect(response.json());
  creatorRefusal.toMatchObject({ reason: MemberRefusal.Reused });
  const unchangedHistory = expect(await records());
  unchangedHistory.toEqual(before);
}
it('refuses another admin reusing the same command id', refusesOtherAdminReplay);

async function racesDifferentCommands()
{
  const other = { ...input, commandId: 'other-admin-invite' };
  const responses = await Promise.all([request('POST'), request('POST', other, 'owner')]);
  const statuses: number[] = [];
  for (const response of responses) statuses.push(response.statusCode);
  statuses.sort();
  const conflictCodes = expect(statuses);
  conflictCodes.toEqual([200, 409]);
  for (const response of responses) {
    if (response.statusCode === 409) {
      const conflictReply = expect(response.json());
      conflictReply.toMatchObject({ status: MemberReply.Refused, reason: MemberRefusal.Concurrent });
    }
  }
  const savedCount = expect(await records());
  savedCount.toHaveLength(1);
}
it('stores one event when two admins invite the same target with different commands',
  racesDifferentCommands);

async function refusesStatusAccess(kind: string)
{
  const createdStatus = expect((await request('POST')).statusCode);
  createdStatus.toBe(200);
  const before = await records();
  let response: Awaited<ReturnType<typeof request>>;
  if (kind === ReadFailure.Session) {
    const url = `/api/invitations/${memberId}/changes/${input.commandId}`;
    const options = { method: 'GET' as const, url };
    response = await app.inject(options);
  } else if (kind === ReadFailure.Organisation) {
    response = await request('GET', undefined, 'admin', 'other-org');
  } else {
    binding.silo = 'other';
    response = await request('GET');
  }
  const expectedStatus = kind === ReadFailure.Session ? 401 : 403;
  const readStatus = expect(response.statusCode);
  readStatus.toBe(expectedStatus);
  const cachePolicy = expect(response.headers['cache-control']);
  cachePolicy.toBe('no-store');
  const unchangedHistory = expect(await records());
  unchangedHistory.toEqual(before);
}
it.each([ReadFailure.Session, ReadFailure.Organisation, ReadFailure.Silo])('refuses status reads with wrong %s',
  refusesStatusAccess);

async function refusesBadHistory(kind: string)
{
  const read = nats.store.readStream.bind(nats.store);
  const record = { ...event('broken-invitation', `member-${memberId}`, MemberRecord.Invited),
    silo: 'acme', data: { memberId, email, role: MemberRole.Member, invitedBy: 'admin',
      invitationId: 'broken' } };
  async function* brokenHistory(...args: Parameters<typeof read>)
  {
    if (args[0] !== `member-${memberId}`) {
      yield* read(...args);
      return;
    }
    if (kind === ReadFailure.Cap) {
      for (let index = 1; index <= 10_001; index += 1) {
        yield { sequence: index, event: record };
      }
    } else if (kind === ReadFailure.Silo) {
      yield { sequence: 1, event: { ...record, silo: 'other' } };
    } else {
      yield { sequence: 1, event: { ...record, data: { memberId } } };
    }
  }
  const spy = vi.spyOn(nats.store, 'readStream');
  spy.mockImplementation(brokenHistory);
  const writes = vi.spyOn(nats.store, 'append');
  const refusedRequest = expect((await request('POST')).statusCode);
  refusedRequest.toBe(503);
  const refusedRead = expect((await request('GET')).statusCode);
  refusedRead.toBe(503);
  const duplicateWrite = expect(writes);
  duplicateWrite.not.toHaveBeenCalled();
  spy.mockRestore();
  const noWrites = expect(await records());
  noWrites.toEqual([]);
}
it.each([ReadFailure.Cap, ReadFailure.Silo, ReadFailure.Schema])('returns unavailable for stored history failure: %s',
  refusesBadHistory);

async function checksSequenceBeforeAppend()
{
  const writes = vi.spyOn(nats.store, 'append');
  const body = { ...input, expectedSequence: 1 };
  const response = await request('POST', body);
  const conflictStatus = expect(response.statusCode);
  conflictStatus.toBe(409);
  const raceReason = expect(response.json());
  raceReason.toMatchObject({ reason: MemberRefusal.Concurrent });
  const attemptedWrites = expect(writes);
  attemptedWrites.toHaveBeenCalledTimes(1);
  const attemptedRecord = expect(writes.mock.calls[0]?.[0].event);
  attemptedRecord.toMatchObject({ type: MemberRecord.Refused });
  const noWrites = expect(await records());
  noWrites.toEqual([]);
}
it('compares the reviewed position before passing historyChecked to append',
  checksSequenceBeforeAppend);

async function checksCandidateEvents()
{
  const data = { memberId: 'existing', displayName: 'Person', email, role: MemberRole.Member };
  await appendAndProject({
    subject: 'member-existing', type: MemberRecord.Joined, data,
  });
  await dbs.queue.query("UPDATE members SET status = 'invited' WHERE member_id = 'existing'");
  const read = nats.store.readStream.bind(nats.store);
  async function* exactStreams(...args: Parameters<typeof read>)
  {
    const exactStream = expect(args[0]);
    exactStream.not.toBe('member-*');
    yield* read(...args);
  }
  const exactStreamsSpy = vi.spyOn(nats.store, 'readStream');
  exactStreamsSpy.mockImplementation(exactStreams);
  const response = await request('POST');
  const conflictStatus = expect(response.statusCode);
  conflictStatus.toBe(409);
  const activeTarget = expect(response.json());
  activeTarget.toMatchObject({ reason: MemberRefusal.AlreadyMember });
  const noWrites = expect(await records());
  noWrites.toEqual([]);
}
it('uses the email projection to find candidates and their events to decide membership',
  checksCandidateEvents);

async function refusesExcessCandidates()
{
  for (let index = 0; index < 101; index += 1) {
    await dbs.queue.query('INSERT INTO members VALUES ($1, $2, $3, NULL, $4, $5)',
      ['acme', `candidate-${index}`, email, 'member', 'invited']);
  }
  const overLimit = expect((await request('POST')).statusCode);
  overLimit.toBe(503);
  const noWrites = expect(await records());
  noWrites.toEqual([]);
}
it('returns unavailable when the email query exceeds its candidate limit',
  refusesExcessCandidates);

async function findsExistingInvitation()
{
  const initialStatus = expect((await request('POST')).statusCode);
  initialStatus.toBe(200);
  const saved = (await records())[0]!;
  await members.apply(pgDb(dbs.queue), saved.event, saved.sequence);
  const otherId = randomUUID();
  const body = { ...input, memberId: otherId, commandId: 'invite-again' };
  const response = await request('POST', body);
  const conflictStatus = expect(response.statusCode);
  conflictStatus.toBe(409);
  const identityChange = expect(response.json());
  identityChange.toMatchObject({ reason: MemberRefusal.Identity });
  const unchangedTarget = expect(await history(nats.store, `member-${otherId}`, 'acme'));
  unchangedTarget.toEqual([]);
  const renewal = { ...input, commandId: 'renew-existing', expectedSequence: saved.sequence };
  const renewalStatus = expect((await request('POST', renewal)).statusCode);
  renewalStatus.toBe(200);
  const recordedChanges = expect(await records());
  recordedChanges.toHaveLength(2);
}
it('finds the existing invitation by email and requires its id for renewal',
  findsExistingInvitation);

async function reconcilesSavedDuringFence()
{
  const originalRead = nats.store.readStream.bind(nats.store);
  let actorReads = 0;
  let saved = false;
  async function* saveDuringAuthority(...args: Parameters<typeof originalRead>)
  {
    yield* originalRead(...args);
    if (args[0] !== adminStream || ++actorReads !== 2 || saved)
      return;
    saved = true;
    const data = { memberId, email, role: MemberRole.Member, personalAssistant: 'none',
      invitedBy: 'admin', invitationId: 'saved-during-check',
      expiresAt: new Date(clock.getTime() + 7 * 86_400_000).toISOString() };
    const record = { ...event('saved-during-check', `member-${memberId}`, MemberRecord.Invited),
      silo: 'acme', commandId: input.commandId, principal: { kind: PrincipalKind.Human, id: 'admin' },
      time: clock.toISOString(), data };
    const command = { event: record, expectedSequence: 0 };
    const savedStatus = expect((await nats.store.append(command)).status);
    savedStatus.toBe('appended');
  }
  const saveDuringAuthoritySpy = vi.spyOn(nats.store, 'readStream');
  saveDuringAuthoritySpy.mockImplementation(saveDuringAuthority);
  const writes = vi.spyOn(nats.store, 'append');
  const response = await request('POST');
  const recoveredStatus = expect(response.statusCode);
  recoveredStatus.toBe(200);
  const recoveredReply = expect(response.json());
  recoveredReply.toMatchObject({ invitationId: 'saved-during-check', memberId });
  const writesCheck = expect(writes);
  writesCheck.toHaveBeenCalledTimes(1);
  const savedCount = expect(await records());
  savedCount.toHaveLength(1);
}
it('returns the caller receipt when their command is saved during the write access check',
  reconcilesSavedDuringFence);

async function renewsAtExpiry(offset: number)
{
  const originalStatus = expect((await request('POST')).statusCode);
  originalStatus.toBe(200);
  const first = (await records())[0]!;
  await members.apply(pgDb(dbs.queue), first.event, first.sequence);
  const data = memberInvitedDataSchema.parse(first.event.data);
  setInvitationTime(new Date(Date.parse(data.expiresAt!) + offset));
  const body = { ...input, commandId: 'renew-at-expiry', expectedSequence: first.sequence };
  const response = await request('POST', body);
  const renewedStatus = expect(response.statusCode);
  renewedStatus.toBe(200);
  const expectedExpiry = new Date(clock.getTime() + 7 * 86_400_000).toISOString();
  const validityWindow = expect(response.json());
  validityWindow.toMatchObject({ createdAt: clock.toISOString(),
    expiresAt: expectedExpiry });
  const after = await records();
  const recordedChanges = expect(after);
  recordedChanges.toHaveLength(2);
  const originalEvent = expect(after[0]);
  originalEvent.toEqual(first);
}
it.each([-1, 0, 1])('renews just before, at and after expiry with an injected clock (%s ms)',
  renewsAtExpiry);

async function refusesMalformedJson()
{
  const session = { sub: 'admin', orgId: 'org-acme', roles: [],
    authTime: clock.getTime() / 1000, exp: 2000000000 };
  const headers = { origin: 'https://app.example.test', 'content-type': 'application/json',
    cookie: `${config.cookieName}=${encodeSession(config, session)}` };
  const options = { method: 'POST' as const, url: '/api/invitations', headers, payload: '{' };
  const response = await app.inject(options);
  const invalidStatus = expect(response.statusCode);
  invalidStatus.toBe(400);
  const invalidReply = expect(response.json());
  invalidReply.toEqual({ status: MemberReply.Refused, reason: MemberRefusal.InvalidRequest });
  const noWrites = expect(await records());
  noWrites.toEqual([]);
}
it('returns invalid_request for malformed request JSON', refusesMalformedJson);

async function createCompetingInvitations()
{
  await prepareAcceptanceProjection();
  const first = await request('POST');
  const secondId = randomUUID();
  const secondInput = { ...input, memberId: secondId, commandId: 'invite-other' };
  const second = await request('POST', secondInput);
  const firstStatus = expect(first.statusCode);
  firstStatus.toBe(200);
  const secondStatus = expect(second.statusCode);
  secondStatus.toBe(200);
  // Leave both invitations out of the read table to reproduce delayed background work.
  const membershipCount = expect((await dbs.queue.query('SELECT member_id FROM members WHERE email = $1',
    [email])).rows);
  membershipCount.toEqual([]);
  const firstCommand = { memberId, invitationId: first.json<{ invitationId: string }>().invitationId,
    commandId: 'join-first', displayName: 'Person' };
  const secondCommand = { memberId: secondId,
    invitationId: second.json<{ invitationId: string }>().invitationId,
    commandId: 'join-second', displayName: 'Person' };
  return { firstCommand, secondCommand };
}

async function readsMembersAfterAcceptance(countsAvailable: boolean)
{
  const runner = await prepareAcceptanceProjection();
  await runner.initialise(groups);
  const invited = await request('POST', input, 'owner');
  const invitationStatus = expect(invited.statusCode);
  invitationStatus.toBe(200);
  const { invitationId } = invited.json<{ invitationId: string }>();
  const joined = await acceptInvitation({ memberId, invitationId, commandId: 'join-first',
    displayName: 'Person' });
  const joinStatus = expect(joined.statusCode);
  joinStatus.toBe(200);
  const joinReply = expect(joined.json());
  joinReply.toMatchObject({ status: MemberReply.Joined });
  await runner.run(members);
  await runner.run(groups);

  if (!countsAvailable) {
    expireMemberCounts();
  }
  const identity = { sub: 'owner', orgId: 'org-acme', roles: [], authTime: 1, exp: 2000000000 };
  const headers = { cookie: `${config.cookieName}=${encodeSession(config, identity)}` };
  const response = await app.inject({ method: 'GET', url: '/api/members', headers });
  const directoryStatus = expect(response.statusCode);
  directoryStatus.toBe(200);
  const directory = memberDirectorySchema.parse(response.json());
  const memberListing = expect(directory.rows);
  memberListing.toContainEqual(expect.objectContaining({ memberId, email,
    displayName: 'Person', role: MemberRole.Member }));
  const canInvite = expect(directory.permissions.invite);
  canInvite.toBe(true);
  if (countsAvailable) {
    // Include the three earlier acceptances for the fixture's signed-in accounts.
    const invitationCount = expect(directory.counts.acceptedInvitations);
    invitationCount.toEqual({ status: MemberReply.Current, value: 4 });
  } else {
    const unavailable = { status: MemberReply.Unavailable, value: null };
    const memberCounts = expect(directory.counts);
    memberCounts.toEqual({ members: unavailable, groups: unavailable,
      pendingInvitations: unavailable, acceptedInvitations: unavailable });
    const contentStatus = expect(directory.projection.content);
    contentStatus.toBe('applying');
  }
}
it.each([true, false])('lists the new member immediately after accepting (counts available: %s)',
  readsMembersAfterAcceptance);

async function assertOneJoined(firstId: string, secondId: string)
{
  const first = await history(nats.store, `member-${firstId}`, 'acme');
  const second = await history(nats.store, `member-${secondId}`, 'acme');
  const rows = [...first, ...second];
  function isJoined(row: typeof rows[number])
  {
    return row.event.type === MemberRecord.Joined;
  }
  const joinedCount = expect(rows.filter(isJoined));
  joinedCount.toHaveLength(1);
}

async function refusesOtherInvitationDuringFinalCheck()
{
  const commands = await createCompetingInvitations();
  const read = nats.store.readStream.bind(nats.store);
  let competed = false;
  async function* joinOtherInvitation(...args: Parameters<typeof read>)
  {
    yield* read(...args);
    if (args[0] !== adminStream || competed)
      return;
    competed = true;
    const other = await acceptInvitation(commands.secondCommand);
    const competingStatus = expect(other.statusCode);
    competingStatus.toBe(200);
  }
  const joinOtherInvitationSpy = vi.spyOn(nats.store, 'readStream');
  joinOtherInvitationSpy.mockImplementation(joinOtherInvitation);
  const response = await acceptInvitation(commands.firstCommand);
  const rejectedStatus = expect(response.statusCode);
  rejectedStatus.toBe(409);
  await assertOneJoined(memberId, commands.secondCommand.memberId);
}
it('refuses a competing invitation accepted by the same account during the final access check',
  refusesOtherInvitationDuringFinalCheck);

async function racesDifferentInvitations()
{
  const commands = await createCompetingInvitations();
  const appendEvent = nats.store.append.bind(nats.store);
  let attempts = 0;
  let release: () => void = pendingRelease;
  function pendingRelease()
  {}
  function setRelease(resolve: () => void)
  {
    release = resolve;
  }
  const barrier = new Promise<void>(setRelease);
  async function appendTogether(command: Parameters<typeof appendEvent>[0])
  {
    attempts += 1;
    if (attempts === 2)
      release();
    await barrier;
    return appendEvent(command);
  }
  const appendTogetherSpy = vi.spyOn(nats.store, 'append');
  appendTogetherSpy.mockImplementation(appendTogether);
  const firstRequest = acceptInvitation(commands.firstCommand);
  const secondRequest = acceptInvitation(commands.secondCommand);
  const responses = await Promise.all([firstRequest, secondRequest]);
  function responseStatus(response: typeof responses[number])
  {
    return response.statusCode;
  }
  const statuses = responses.map(responseStatus);
  statuses.sort();
  const responseCodes = expect(statuses);
  responseCodes.toEqual([200, 409]);
  await assertOneJoined(memberId, commands.secondCommand.memberId);
}
it('stores one membership when the same account accepts two invitations at the same time',
  racesDifferentInvitations);

async function ignoresAlreadyProjectedHistory()
{
  await prepareAcceptanceProjection();
  const created = await request('POST');
  const createdStatus = expect(created.statusCode);
  createdStatus.toBe(200);
  const read = nats.store.readStream.bind(nats.store);
  const oldEvent = { ...event('old-member', 'member-unrelated', MemberRecord.Joined),
    silo: 'acme', data: { memberId: 'unrelated', displayName: 'Unrelated',
      email: 'unrelated@example.test', role: MemberRole.Member } };
  async function* accumulatedHistory(...args: Parameters<typeof read>)
  {
    if (args[0] === allMembers && (args[1] ?? 1) === 1) {
      for (let index = 1; index <= 10_001; index += 1) {
        yield { sequence: index, event: oldEvent };
      }
      return;
    }
    yield* read(...args);
  }
  const accumulatedHistorySpy = vi.spyOn(nats.store, 'readStream');
  accumulatedHistorySpy.mockImplementation(accumulatedHistory);
  const payload = { memberId,
    invitationId: created.json<{ invitationId: string }>().invitationId,
    commandId: 'accept-after-long-history', displayName: 'Person' };
  const response = await acceptInvitation(payload);
  const acceptedStatus = expect(response.statusCode);
  acceptedStatus.toBe(200);
  const savedCount = expect(await records());
  savedCount.toHaveLength(2);
}
it('accepts without reading more than ten thousand already projected unrelated member events',
  ignoresAlreadyProjectedHistory);

async function checksProjectedIdentityAgainstEvents(kind: string)
{
  const identity = { issuer: config.issuerUrl, sub: 'person' };
  const data = { memberId: 'existing-person', email: 'old-address@example.test',
    displayName: 'Person', role: MemberRole.Member, invitationId: 'existing-invitation', identity };
  const record = { ...event(randomUUID(), 'member-existing-person', MemberRecord.Joined),
    silo: 'acme', principal: { kind: PrincipalKind.Human, id: 'person' }, data };
  const invitationWrite = expect((await nats.store.append({ event: record, expectedSequence: 0 })).status);
  invitationWrite
    .toBe('appended');
  const runner = await prepareAcceptanceProjection();
  // Keep the candidate in the read table but make its status disagree with its events.
  await dbs.queue.query("UPDATE members SET status = 'invited' WHERE member_id = $1",
    ['existing-person']);
  if (kind === AccountState.Removed) {
    const removal = { ...event(randomUUID(), record.subject, MemberRecord.Removed),
      silo: 'acme', data: { memberId: 'existing-person', removedBy: 'admin' } };
    const expectedSequence = await nats.store.head(record.subject);
    const removalWrite = expect((await nats.store.append({ event: removal, expectedSequence })).status);
    removalWrite
      .toBe('appended');
  }
  const created = await request('POST');
  const createdStatus = expect(created.statusCode);
  createdStatus.toBe(200);
  const payload = { memberId,
    invitationId: created.json<{ invitationId: string }>().invitationId,
    commandId: 'accept-with-projected-candidate', displayName: 'Person' };
  const response = await acceptInvitation(payload);
  if (kind === AccountState.Removed) {
    const acceptedStatus = expect(response.statusCode);
    acceptedStatus.toBe(200);
    await runner.run(members);
    const bindings = await dbs.queue.query(
      `SELECT members.member_id FROM members JOIN member_identities USING (silo, member_id)
        WHERE members.status = 'joined' AND member_identities.sub = $1`, ['person']);
    const savedBindings = expect(bindings.rows);
    savedBindings.toEqual([{ member_id: memberId }]);
  } else {
    const acceptedBody = expect(response.json());
    acceptedBody.toMatchObject({ status: MemberReply.Refused, reason: MemberRefusal.AlreadyMember });
    const retainedRecords = expect(await records());
    retainedRecords.toHaveLength(1);
  }
}
it.each(Object.values(AccountState))(
  'checks a projected identity from another email against current events (%s)',
  checksProjectedIdentityAgainstEvents);

async function refusesIncompleteUnprojectedHistory()
{
  const created = await request('POST');
  const createdStatus = expect(created.statusCode);
  createdStatus.toBe(200);
  const read = nats.store.readStream.bind(nats.store);
  async function* incompleteHistory(...args: Parameters<typeof read>)
  {
    if (args[0] === allMembers)
      return;
    yield* read(...args);
  }
  const incompleteHistorySpy = vi.spyOn(nats.store, 'readStream');
  incompleteHistorySpy.mockImplementation(incompleteHistory);
  const payload = { memberId,
    invitationId: created.json<{ invitationId: string }>().invitationId,
    commandId: 'accept-with-incomplete-history', displayName: 'Person' };
  const response = await acceptInvitation(payload);
  const incompleteStatus = expect(response.statusCode);
  incompleteStatus.toBe(503);
  const retainedRecords = expect(await records());
  retainedRecords.toHaveLength(1);
}
it('refuses an incomplete read of member events after the projection checkpoint',
  refusesIncompleteUnprojectedHistory);

const renewalIntervals = Object.values(CommandRace);

async function refusesRenewedInvitation(interval: string)
{
  const initialInput = { ...input, role: MemberRole.Admin, personalAssistant: 'provision' };
  const created = await request('POST', initialInput);
  const originalStatus = expect(created.statusCode);
  originalStatus.toBe(200);
  const original = (await records())[0]!;
  const payload = { memberId,
    invitationId: created.json<{ invitationId: string }>().invitationId,
    commandId: 'accept-original', displayName: 'Person' };
  let renewed = false;
  let renewalId = '';
  async function renewInvitation()
  {
    if (renewed)
      return;
    renewed = true;
    const renewalInput = { ...input, commandId: 'renew-before-acceptance',
      expectedSequence: original.sequence };
    const response = await request('POST', renewalInput);
    const renewalStatus = expect(response.statusCode);
    renewalStatus.toBe(200);
    renewalId = response.json<{ invitationId: string }>().invitationId;
  }
  const head = nats.store.head.bind(nats.store);
  async function renewAroundSnapshot(subject?: string, deadline?: number)
  {
    if (subject === allMembers && interval === CommandRace.Before) {
      await renewInvitation();
    }
    const position = await head(subject, deadline);
    if (subject === allMembers && interval === CommandRace.After) {
      await renewInvitation();
    }
    return position;
  }
  const read = nats.store.readStream.bind(nats.store);
  async function* renewDuringAccess(...args: Parameters<typeof read>)
  {
    yield* read(...args);
    if (args[0] === adminStream && interval === CommandRace.During) {
      await renewInvitation();
    }
  }
  const appendEvent = nats.store.append.bind(nats.store);
  async function renewBeforeAppend(command: Parameters<typeof appendEvent>[0])
  {
    const parsed = parseEventByType(command.event);
    if (parsed.success && parsed.event.type === MemberRecord.Joined && interval === CommandRace.Append) {
      await renewInvitation();
    }
    return appendEvent(command);
  }
  const renewAroundSnapshotSpy = vi.spyOn(nats.store, 'head');
  renewAroundSnapshotSpy.mockImplementation(renewAroundSnapshot);
  const renewDuringAccessSpy = vi.spyOn(nats.store, 'readStream');
  renewDuringAccessSpy.mockImplementation(renewDuringAccess);
  const renewBeforeAppendSpy = vi.spyOn(nats.store, 'append');
  renewBeforeAppendSpy.mockImplementation(renewBeforeAppend);
  const response = await acceptInvitation(payload);
  const wasRenewed = expect(renewed);
  wasRenewed.toBe(true);
  const refusalStatus = expect(response.statusCode);
  refusalStatus.toBe(409);
  vi.restoreAllMocks();
  const beforeRetry = await records();
  const savedCount = expect(beforeRetry);
  savedCount.toHaveLength(2);
  const renewedRecord = expect(beforeRetry[1]?.event.data);
  renewedRecord.toMatchObject({ invitationId: renewalId,
    role: MemberRole.Member, personalAssistant: 'none' });
  const oldRetry = await acceptInvitation(payload);
  const staleRetry = expect(oldRetry.json());
  staleRetry.toMatchObject({ status: MemberReply.Refused, reason: MemberRefusal.UnknownInvitation });
  const unchangedHistory = expect(await records());
  unchangedHistory.toEqual(beforeRetry);
  const currentPayload = { ...payload, invitationId: renewalId, commandId: 'accept-renewal' };
  const joinedStatus = expect((await acceptInvitation(currentPayload)).statusCode);
  joinedStatus.toBe(200);
  const saved = await records();
  const recordsAfterJoin = expect(saved);
  recordsAfterJoin.toHaveLength(3);
  const selectedInvitation = expect(saved[2]?.event.data);
  selectedInvitation.toMatchObject({ invitationId: renewalId,
    role: MemberRole.Member, personalAssistant: 'none' });
  await prepareAcceptanceProjection();
  const projected = await dbs.queue.query('SELECT role, status FROM members WHERE member_id = $1',
    [memberId]);
  const savedRole = expect(projected.rows);
  savedRole.toEqual([{ role: MemberRole.Member, status: MemberReply.Joined }]);
}
it.each(renewalIntervals)('refuses a superseded Admin invitation renewed %s',
  refusesRenewedInvitation);
