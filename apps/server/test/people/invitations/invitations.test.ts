/** @file Check who can issue, repeat and renew invitations and read their results. */
import { randomUUID } from 'node:crypto';
import { expect, it, vi } from 'vitest';

import { encodeSession } from '@opencrane/auth-sessions';
import { history } from '@opencrane/event-store/event-history';
import { event } from '@opencrane/nats-broker-fixture';
import type { EventPayload } from '@opencrane/events-definitions/types';
import { PrincipalKind } from '@opencrane/events-envelope';
import { MemberRole, memberInvitedDataSchema } from '@opencrane/events-people-membership';
import { parseEventByType } from '@opencrane/events/parse';
import { groups } from '@opencrane/projections-people-groups';
import { members } from '@opencrane/projections-people-members';
import { pgDb } from '@opencrane/projections-database/postgres';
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
  expect(response.statusCode).toBe(200);
  expect(response.headers['cache-control']).toBe('no-store');
  const saved = await records();
  expect(saved).toHaveLength(1);
  expect(saved[0]?.event).toMatchObject({ type: MemberRecord.Invited, commandId: input.commandId,
    principal: { kind: PrincipalKind.Human, id: role }, data: { memberId, email, role: MemberRole.Member,
      invitedBy: role, personalAssistant: 'none' } });
  const data = memberInvitedDataSchema.parse(saved[0]?.event.data);
  expect(data).not.toHaveProperty('invitedIdentity');
  const createdAt = Date.parse(saved[0]!.event.time);
  expect(saved[0]!.event.time).toBe(clock.toISOString());
  expect(Date.parse(data.expiresAt!) - createdAt).toBe(7 * 86_400_000);
  expect(appendSpy.mock.calls[0]?.[0]).toMatchObject({ historyChecked: true,
    expectedSequence: 0 });
  const replayed = await request('POST', body, role);
  expect(replayed.json()).toEqual(response.json());
  expect(appendSpy).toHaveBeenCalledTimes(1);
  expect(await records()).toEqual(saved);
  appendSpy.mockRestore();
}
it.each(['owner', 'admin'])('allows a current %s to invite once and repeat', createsOnce);
async function refusesInvalidBody(body: typeof invalidBodies[number])
{
  expect((await request('POST', body)).statusCode).toBe(400);
  expect(await records()).toEqual([]);
}
it.each(invalidBodies)('refuses invalid or oversized invitation input %#', refusesInvalidBody);

async function refusesAccess(sub: string, org: string, origin: string)
{
  expect((await request('POST', input, sub, org, origin)).statusCode).toBe(403);
  expect(await records()).toEqual([]);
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
  expect((await app.inject(options)).statusCode).toBe(401);
  expect(await records()).toEqual([]);
}
it('requires an encrypted session', refusesMissingSession);
async function refusesBodyId()
{
  const body = { ...input, memberId: 'someone-else' };
  const mismatched = await request('POST', body);
  expect(mismatched.json()).toMatchObject({ reason: MemberRefusal.Identity });
  expect(await history(nats.store, 'member-someone-else', 'acme')).toEqual([]);
}
it('requires a random UUID for a new invitation', refusesBodyId);
async function refusesActiveTarget()
{
  const data = { memberId: 'existing', displayName: 'Person', email, role: MemberRole.Member };
  await appendAndProject({
    subject: 'member-existing', type: MemberRecord.Joined, data,
  });
  const member = await request('POST');
  expect(member.json()).toMatchObject({ reason: MemberRefusal.AlreadyMember });
  expect(await records()).toEqual([]);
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
  expect(removed.json()).toMatchObject({ reason: MemberRefusal.Removed });
  expect(await records()).toEqual(before);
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
  expect((await request('POST', body)).statusCode).toBe(200);
  const after = await records();
  expect(after).toHaveLength(before.length + 1);
  expect(after.slice(0, -1)).toEqual(before);
  expect(after.at(-1)?.event.data).toMatchObject({ email, role: MemberRole.Admin,
    personalAssistant: 'provision' });
  const prior = memberInvitedDataSchema.parse(before.at(-1)?.event.data);
  expect(after.at(-1)?.event.data).not.toMatchObject({ invitationId: prior.invitationId });
}
it.each([false, true])('renews a pending or expired invitation (%s)', renews);
async function refusesChangedReplay(field: string, value: string | number)
{
  const first = await request('POST');
  expect(first.statusCode).toBe(200);
  const before = await records();
  const body = { ...input, [field]: value };
  const changed = await request('POST', body);
  expect(changed.json()).toMatchObject({ reason: MemberRefusal.Reused });
  expect(await records()).toEqual(before);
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
  expect((await request('GET')).statusCode).toBe(404);
  expect((await request('POST')).statusCode).toBe(503);
  spy.mockRestore();
  await app.close();
  await nats.stop();
  await nats.restart();
  useInvitationServer(server());
  const before = await records();
  const writes = vi.spyOn(nats.store, 'append');
  const status = await request('GET');
  expect(status.statusCode).toBe(200);
  expect(status.headers['cache-control']).toBe('no-store');
  const change = await changeRead();
  expect(change.json()).toMatchObject({ status: MemberReply.Recorded, sequence: before[0]!.sequence,
    recordedAt: before[0]!.event.time, result: messageJsonSchema.parse(status.json()) });
  const repeated = await request('POST');
  expect(repeated.json()).toEqual(status.json());
  expect(writes).not.toHaveBeenCalled();
  expect(await records()).toEqual(before);
  expect((await request('GET', undefined, 'member')).statusCode).toBe(403);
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
  expect(response.statusCode).toBe(403);
  expect(await records()).toEqual([]);
  vi.restoreAllMocks();
}
it.each([true, false])('refuses demotion during history or the write access check (%s)',
  demotesDuringRequest);

async function refusesStaleReview()
{
  expect((await request('POST')).statusCode).toBe(200);
  const before = await records();
  const body = { ...input, commandId: 'stale-review' };
  const stale = await request('POST', body);
  expect(stale.json()).toMatchObject({ reason: MemberRefusal.Concurrent });
  expect(await records()).toEqual(before);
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
  expect(substituted.json()).toMatchObject({ reason: MemberRefusal.Identity });
  expect(await records()).toEqual(before);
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
  expect((await request('POST')).statusCode).toBe(200);
  expect(await records()).toHaveLength(1);
}
it('finishes slow target history before the two-second write check', survivesSlowHistory);
async function racesSameCommand()
{
  const responses = await Promise.all([request('POST'), request('POST')]);
  expect(await records()).toHaveLength(1);
  const first = responses[0];
  const second = responses[1];
  expect(first.statusCode).toBe(200);
  expect(second.statusCode).toBe(200);
  expect(first.json()).toEqual(second.json());
  expect((await request('POST')).statusCode).toBe(200);
}
it('stores one invitation when identical original commands race', racesSameCommand);
async function refusesWrongSilo()
{
  binding.silo = 'other';
  expect((await request('POST')).statusCode).toBe(403);
  expect(await records()).toEqual([]);
}
it('refuses services configured for another silo', refusesWrongSilo);
async function refusesUnavailableIam()
{
  binding.apiUrl = 'http://127.0.0.1:1';
  expect((await request('POST')).statusCode).toBe(503);
  expect(await records()).toEqual([]);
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
  expect(response.statusCode).toBe(409);
  expect(response.json()).toMatchObject({ reason: MemberRefusal.Concurrent });
  const after = await records();
  expect(after).toHaveLength(2);
  expect(after.at(-1)?.event.type).toBe(MemberRecord.Joined);
}
it('refuses a matching pending target that joins during the write check', refusesTargetJoining);

async function acceptsEmailInvitation()
{
  const created = await request('POST');
  expect(created.statusCode).toBe(200);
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
  expect(response.statusCode).toBe(200);
  expect(response.json()).toMatchObject({ status: MemberReply.Joined, memberId });
  const after = await records();
  expect(after.slice(0, -1)).toEqual(before);
  expect(after.at(-1)?.event.data).toMatchObject({
    identity: { issuer: config.issuerUrl, sub: 'person' }, personalAssistant: 'none',
  });
  const db = pgDb(dbs.queue);
  await members.apply(db, after.at(-1)!.event, after.at(-1)!.sequence);
  const query = 'SELECT issuer, sub FROM member_identities WHERE silo = $1 AND member_id = $2';
  const expected = [{ issuer: config.issuerUrl, sub: 'person' }];
  expect((await db.query(query, ['acme', memberId])).rows).toEqual(expected);
  const retried = await request('POST');
  expect(retried.json()).toEqual(created.json());
  expect(await records()).toEqual(after);
  await members.drop(db);
  await members.create(db);
  for (const row of after) await members.apply(db, row.event, row.sequence);
  expect((await db.query(query, ['acme', memberId])).rows).toEqual(expected);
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
  expect((await request('POST')).statusCode).toBe(200);
  expect(await records()).toHaveLength(1);
  expect(await history(nats.store, 'member-old-person', 'acme')).toEqual(old);
}
it('uses a new opaque id when inviting a removed member email again', reinvitesRemovedEmail);

async function refusesOtherAdminReplay()
{
  expect((await request('POST')).statusCode).toBe(200);
  const before = await records();
  const response = await request('POST', input, 'owner');
  expect(response.statusCode).toBe(409);
  expect(response.json()).toMatchObject({ reason: MemberRefusal.Reused });
  expect(await records()).toEqual(before);
}
it('refuses another admin reusing the same command id', refusesOtherAdminReplay);

async function racesDifferentCommands()
{
  const other = { ...input, commandId: 'other-admin-invite' };
  const responses = await Promise.all([request('POST'), request('POST', other, 'owner')]);
  const statuses: number[] = [];
  for (const response of responses) statuses.push(response.statusCode);
  statuses.sort();
  expect(statuses).toEqual([200, 409]);
  for (const response of responses) {
    if (response.statusCode === 409) {
      const conflictReply = expect(response.json());
      conflictReply.toMatchObject({ status: MemberReply.Refused, reason: MemberRefusal.Concurrent });
    }
  }
  expect(await records()).toHaveLength(1);
}
it('stores one event when two admins invite the same target with different commands',
  racesDifferentCommands);

async function refusesStatusAccess(kind: string)
{
  expect((await request('POST')).statusCode).toBe(200);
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
  expect(response.statusCode).toBe(expectedStatus);
  expect(response.headers['cache-control']).toBe('no-store');
  expect(await records()).toEqual(before);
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
  expect((await request('POST')).statusCode).toBe(503);
  expect((await request('GET')).statusCode).toBe(503);
  expect(writes).not.toHaveBeenCalled();
  spy.mockRestore();
  expect(await records()).toEqual([]);
}
it.each([ReadFailure.Cap, ReadFailure.Silo, ReadFailure.Schema])('returns unavailable for stored history failure: %s',
  refusesBadHistory);

async function checksSequenceBeforeAppend()
{
  const writes = vi.spyOn(nats.store, 'append');
  const body = { ...input, expectedSequence: 1 };
  const response = await request('POST', body);
  expect(response.statusCode).toBe(409);
  expect(response.json()).toMatchObject({ reason: MemberRefusal.Concurrent });
  expect(writes).toHaveBeenCalledTimes(1);
  expect(writes.mock.calls[0]?.[0].event).toMatchObject({ type: MemberRecord.Refused });
  expect(await records()).toEqual([]);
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
    expect(args[0]).not.toBe('member-*');
    yield* read(...args);
  }
  const exactStreamsSpy = vi.spyOn(nats.store, 'readStream');
  exactStreamsSpy.mockImplementation(exactStreams);
  const response = await request('POST');
  expect(response.statusCode).toBe(409);
  expect(response.json()).toMatchObject({ reason: MemberRefusal.AlreadyMember });
  expect(await records()).toEqual([]);
}
it('uses the email projection to find candidates and their events to decide membership',
  checksCandidateEvents);

async function refusesExcessCandidates()
{
  for (let index = 0; index < 101; index += 1) {
    await dbs.queue.query('INSERT INTO members VALUES ($1, $2, $3, NULL, $4, $5)',
      ['acme', `candidate-${index}`, email, 'member', 'invited']);
  }
  expect((await request('POST')).statusCode).toBe(503);
  expect(await records()).toEqual([]);
}
it('returns unavailable when the email query exceeds its candidate limit',
  refusesExcessCandidates);

async function findsExistingInvitation()
{
  expect((await request('POST')).statusCode).toBe(200);
  const saved = (await records())[0]!;
  await members.apply(pgDb(dbs.queue), saved.event, saved.sequence);
  const otherId = randomUUID();
  const body = { ...input, memberId: otherId, commandId: 'invite-again' };
  const response = await request('POST', body);
  expect(response.statusCode).toBe(409);
  expect(response.json()).toMatchObject({ reason: MemberRefusal.Identity });
  expect(await history(nats.store, `member-${otherId}`, 'acme')).toEqual([]);
  const renewal = { ...input, commandId: 'renew-existing', expectedSequence: saved.sequence };
  expect((await request('POST', renewal)).statusCode).toBe(200);
  expect(await records()).toHaveLength(2);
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
    expect((await nats.store.append(command)).status).toBe('appended');
  }
  const saveDuringAuthoritySpy = vi.spyOn(nats.store, 'readStream');
  saveDuringAuthoritySpy.mockImplementation(saveDuringAuthority);
  const writes = vi.spyOn(nats.store, 'append');
  const response = await request('POST');
  expect(response.statusCode).toBe(200);
  expect(response.json()).toMatchObject({ invitationId: 'saved-during-check', memberId });
  expect(writes).toHaveBeenCalledTimes(1);
  expect(await records()).toHaveLength(1);
}
it('returns the caller receipt when their command is saved during the write access check',
  reconcilesSavedDuringFence);

async function renewsAtExpiry(offset: number)
{
  expect((await request('POST')).statusCode).toBe(200);
  const first = (await records())[0]!;
  await members.apply(pgDb(dbs.queue), first.event, first.sequence);
  const data = memberInvitedDataSchema.parse(first.event.data);
  setInvitationTime(new Date(Date.parse(data.expiresAt!) + offset));
  const body = { ...input, commandId: 'renew-at-expiry', expectedSequence: first.sequence };
  const response = await request('POST', body);
  expect(response.statusCode).toBe(200);
  const expectedExpiry = new Date(clock.getTime() + 7 * 86_400_000).toISOString();
  expect(response.json()).toMatchObject({ createdAt: clock.toISOString(),
    expiresAt: expectedExpiry });
  const after = await records();
  expect(after).toHaveLength(2);
  expect(after[0]).toEqual(first);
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
  expect(response.statusCode).toBe(400);
  expect(response.json()).toEqual({ status: MemberReply.Refused, reason: MemberRefusal.InvalidRequest });
  expect(await records()).toEqual([]);
}
it('returns invalid_request for malformed request JSON', refusesMalformedJson);

async function createCompetingInvitations()
{
  await prepareAcceptanceProjection();
  const first = await request('POST');
  const secondId = randomUUID();
  const secondInput = { ...input, memberId: secondId, commandId: 'invite-other' };
  const second = await request('POST', secondInput);
  expect(first.statusCode).toBe(200);
  expect(second.statusCode).toBe(200);
  // Leave both invitations out of the read table to reproduce delayed background work.
  expect((await dbs.queue.query('SELECT member_id FROM members WHERE email = $1',
    [email])).rows).toEqual([]);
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
  expect(invited.statusCode).toBe(200);
  const { invitationId } = invited.json<{ invitationId: string }>();
  const joined = await acceptInvitation({ memberId, invitationId, commandId: 'join-first',
    displayName: 'Person' });
  expect(joined.statusCode).toBe(200);
  expect(joined.json()).toMatchObject({ status: MemberReply.Joined });
  await runner.run(members);
  await runner.run(groups);

  if (!countsAvailable) {
    expireMemberCounts();
  }
  const identity = { sub: 'owner', orgId: 'org-acme', roles: [], authTime: 1, exp: 2000000000 };
  const headers = { cookie: `${config.cookieName}=${encodeSession(config, identity)}` };
  const response = await app.inject({ method: 'GET', url: '/api/members', headers });
  expect(response.statusCode).toBe(200);
  const directory = memberDirectorySchema.parse(response.json());
  expect(directory.rows).toContainEqual(expect.objectContaining({ memberId, email,
    displayName: 'Person', role: MemberRole.Member }));
  expect(directory.permissions.invite).toBe(true);
  if (countsAvailable) {
    // Include the three earlier acceptances for the fixture's signed-in accounts.
    expect(directory.counts.acceptedInvitations).toEqual({ status: MemberReply.Current, value: 4 });
  } else {
    const unavailable = { status: MemberReply.Unavailable, value: null };
    expect(directory.counts).toEqual({ members: unavailable, groups: unavailable,
      pendingInvitations: unavailable, acceptedInvitations: unavailable });
    expect(directory.projection.content).toBe('applying');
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
  expect(rows.filter(isJoined)).toHaveLength(1);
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
    expect(other.statusCode).toBe(200);
  }
  const joinOtherInvitationSpy = vi.spyOn(nats.store, 'readStream');
  joinOtherInvitationSpy.mockImplementation(joinOtherInvitation);
  const response = await acceptInvitation(commands.firstCommand);
  expect(response.statusCode).toBe(409);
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
  expect(statuses).toEqual([200, 409]);
  await assertOneJoined(memberId, commands.secondCommand.memberId);
}
it('stores one membership when the same account accepts two invitations at the same time',
  racesDifferentInvitations);

async function ignoresAlreadyProjectedHistory()
{
  await prepareAcceptanceProjection();
  const created = await request('POST');
  expect(created.statusCode).toBe(200);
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
  expect(response.statusCode).toBe(200);
  expect(await records()).toHaveLength(2);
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
  expect((await nats.store.append({ event: record, expectedSequence: 0 })).status)
    .toBe('appended');
  const runner = await prepareAcceptanceProjection();
  // Keep the candidate in the read table but make its status disagree with its events.
  await dbs.queue.query("UPDATE members SET status = 'invited' WHERE member_id = $1",
    ['existing-person']);
  if (kind === AccountState.Removed) {
    const removal = { ...event(randomUUID(), record.subject, MemberRecord.Removed),
      silo: 'acme', data: { memberId: 'existing-person', removedBy: 'admin' } };
    const expectedSequence = await nats.store.head(record.subject);
    expect((await nats.store.append({ event: removal, expectedSequence })).status)
      .toBe('appended');
  }
  const created = await request('POST');
  expect(created.statusCode).toBe(200);
  const payload = { memberId,
    invitationId: created.json<{ invitationId: string }>().invitationId,
    commandId: 'accept-with-projected-candidate', displayName: 'Person' };
  const response = await acceptInvitation(payload);
  if (kind === AccountState.Removed) {
    expect(response.statusCode).toBe(200);
    await runner.run(members);
    const bindings = await dbs.queue.query(
      `SELECT members.member_id FROM members JOIN member_identities USING (silo, member_id)
        WHERE members.status = 'joined' AND member_identities.sub = $1`, ['person']);
    expect(bindings.rows).toEqual([{ member_id: memberId }]);
  } else {
    const acceptedBody = expect(response.json());
    acceptedBody.toMatchObject({ status: MemberReply.Refused, reason: MemberRefusal.AlreadyMember });
    expect(await records()).toHaveLength(1);
  }
}
it.each(Object.values(AccountState))(
  'checks a projected identity from another email against current events (%s)',
  checksProjectedIdentityAgainstEvents);

async function refusesIncompleteUnprojectedHistory()
{
  const created = await request('POST');
  expect(created.statusCode).toBe(200);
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
  expect(response.statusCode).toBe(503);
  expect(await records()).toHaveLength(1);
}
it('refuses an incomplete read of member events after the projection checkpoint',
  refusesIncompleteUnprojectedHistory);

const renewalIntervals = Object.values(CommandRace);

async function refusesRenewedInvitation(interval: string)
{
  const initialInput = { ...input, role: MemberRole.Admin, personalAssistant: 'provision' };
  const created = await request('POST', initialInput);
  expect(created.statusCode).toBe(200);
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
    expect(response.statusCode).toBe(200);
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
  expect(renewed).toBe(true);
  expect(response.statusCode).toBe(409);
  vi.restoreAllMocks();
  const beforeRetry = await records();
  expect(beforeRetry).toHaveLength(2);
  expect(beforeRetry[1]?.event.data).toMatchObject({ invitationId: renewalId,
    role: MemberRole.Member, personalAssistant: 'none' });
  const oldRetry = await acceptInvitation(payload);
  const staleRetry = expect(oldRetry.json());
  staleRetry.toMatchObject({ status: MemberReply.Refused, reason: MemberRefusal.UnknownInvitation });
  expect(await records()).toEqual(beforeRetry);
  const currentPayload = { ...payload, invitationId: renewalId, commandId: 'accept-renewal' };
  expect((await acceptInvitation(currentPayload)).statusCode).toBe(200);
  const saved = await records();
  expect(saved).toHaveLength(3);
  expect(saved[2]?.event.data).toMatchObject({ invitationId: renewalId,
    role: MemberRole.Member, personalAssistant: 'none' });
  await prepareAcceptanceProjection();
  const projected = await dbs.queue.query('SELECT role, status FROM members WHERE member_id = $1',
    [memberId]);
  expect(projected.rows).toEqual([{ role: MemberRole.Member, status: MemberReply.Joined }]);
}
it.each(renewalIntervals)('refuses a superseded Admin invitation renewed %s',
  refusesRenewedInvitation);
