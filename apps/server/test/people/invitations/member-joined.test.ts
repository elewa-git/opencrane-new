/** @file Check acceptance, refusal, retry and replay through the Server membership route. */
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { expect, it, vi } from 'vitest';

import { encodeSession } from '@opencrane/auth-sessions';
import { connectEventStore } from '@opencrane/event-store/jetstream';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { event } from '@opencrane/nats-broker-fixture';
import type { EventPayload } from '@opencrane/events-definitions/types';
import { PrincipalKind } from '@opencrane/events-envelope';
import { MemberRole } from '@opencrane/events-people-membership';
import { createLogger } from '@opencrane/observability';
import type { JoinStore } from '@opencrane/people-invitations/join';
import type { JoinResult } from '@opencrane/people-invitations/models/join-result';
import { members } from '@opencrane/projections-people-members';
import { pgDb } from '@opencrane/projections-database/postgres';
import { ProjectionRunner } from '@opencrane/projections/runner';

import { buildServer } from '../../../src/server.ts';
import { tamperCookie } from '@opencrane/auth-fixture';
import { MemberRecord, MemberReply, MemberRefusal } from '../wire/membership.ts';
import {
  invite,
  accept,
  history,
  input,
  nats,
  app,
  useAcceptanceServer,
  server,
  session,
  setAcceptanceTime,
  config,
  clock,
  sessionHeaders,
  acceptanceTime,
  invitation,
  dbs,
} from './accepting/acceptance-server.ts';
import type { InvitationPatch } from './accepting/acceptance.types.ts';

const invitedStream = 'member-alice';
const adminStream = 'member-admin';
const allMembers = 'member-*';
const otherAccount = 'other-account';
const secondCommandId = 'second';
const otherCommandId = 'other-command';
const provisionAssistant = 'provision';
const assistantChoices = ['none', provisionAssistant, undefined] as const;
const MissingSetting = { Store: 'store', Organisation: 'organisation' } as const;
const SessionFailure = { Missing: 'missing', Tampered: 'tampered', Expired: 'expired' } as const;
const InvalidAdmission = {
  Removed: 'removed',
  Rebound: 'rebound',
  Active: 'active',
  Owner: 'owner',
} as const;
const InvitationState = { Expired: 'expired', Accepted: 'accepted', Removed: 'removed' } as const;
const Conflict = { Account: 'account', Email: 'email' } as const;
const ExistingIdentity = {
  Joined: MemberReply.Joined,
  Bound: 'bound',
  Bootstrap: 'bootstrap',
  OtherIssuer: 'other-issuer',
  OtherSubject: 'other-subject',
  Departed: 'departed',
} as const;
const availableIdentities: readonly string[] = [
  ExistingIdentity.OtherIssuer, ExistingIdentity.OtherSubject, ExistingIdentity.Departed,
];
const Forgery = { Agent: 'agent', Subject: 'subject' } as const;

async function carriesAssistantChoice(choice: typeof assistantChoices[number])
{
  await invite({ personalAssistant: choice });
  const response = await accept();
  expect(response.statusCode).toBe(200);
  expect(response.json<JoinResult>().status).toBe(MemberReply.Joined);
  const records = await history();
  expect(records).toHaveLength(2);
  expect(records[1]?.event.data).toMatchObject({
    memberId: 'alice', personalAssistant: choice ?? provisionAssistant,
  });
  const replayedResponse = await accept();
  expect(replayedResponse.json<JoinResult>().status).toBe(MemberReply.Retried);
  expect(await history()).toEqual(records);
}
it.each(assistantChoices)('stores the invitation assistant choice (%s) in one join',
  carriesAssistantChoice);

async function refusesAssistantOverride()
{
  await invite({ personalAssistant: 'none' });
  const body = { ...input, personalAssistant: 'provision' };
  const response = await accept(body);
  expect(response.statusCode).toBe(400);
  const refusedBody = expect(response.json<JoinResult>());
  refusedBody.toEqual({ status: MemberReply.Refused, reason: MemberRefusal.InvalidRequest });
  expect(await history()).toHaveLength(1);
}
it('refuses an assistant choice supplied by the accepting person', refusesAssistantOverride);

async function keepsChoiceAfterLostReply()
{
  await invite({ personalAssistant: 'none' });
  const append = nats.store.append.bind(nats.store);
  async function loseReply(command: Parameters<typeof append>[0])
  {
    const result = await append(command);
    expect(result.status).toBe(MemberReply.Appended);
    return { status: MemberReply.Unavailable, cause: new Error('Reply lost') };
  }
  const transport = {
    head: nats.store.head.bind(nats.store),
    clock: nats.store.clock,
    readStream: nats.store.readStream.bind(nats.store),
    append: loseReply,
  };
  await app.close();
  useAcceptanceServer(server(transport));
  expect((await accept()).statusCode).toBe(503);
  const saved = await history();
  expect(saved).toHaveLength(2);
  expect(saved[1]?.event.data).toMatchObject({ personalAssistant: 'none' });
  await app.close();
  await nats.stop();
  await nats.restart();
  useAcceptanceServer(server(nats.store));
  const restoredResponse = await accept();
  expect(restoredResponse.json<JoinResult>()).toEqual({
    status: MemberReply.Retried, memberId: 'alice', sequence: saved[1]?.sequence,
  });
  expect(await history()).toEqual(saved);
}
it('keeps the saved assistant choice after a lost join reply and restart', keepsChoiceAfterLostReply);

async function rebuildAcceptedMember()
{
  const runId = randomUUID();
  const schema = `join_${runId.replaceAll('-', '')}`;
  const admin = new Pool({ connectionString: process.env['PG_TEST_URL'] });
  let pool: Pool | undefined;
  try {
    const databaseVersion = expect((await admin.query<{ server_version: string }>('SHOW server_version')).rows[0]?.server_version);
    databaseVersion.toMatch(/^17\./u);
    await admin.query(`CREATE SCHEMA ${schema}`);
    function open()
    {
      const connectionString = process.env['PG_TEST_URL'];
      const options = `-c search_path=${schema}`;
      return new Pool({ connectionString, options });
    }
    pool = open();
    let runner = new ProjectionRunner(pgDb(pool), nats.reader, createLogger('test'));
    await runner.initialise(members);
    await invite();
    await runner.run(members);
    const pendingRows = expect((await pool.query('SELECT status FROM members WHERE member_id = \'alice\'')).rows);
    pendingRows.toEqual([{ status: MemberReply.Invited }]);
    const append = vi.spyOn(nats.store, 'append');
    const response = await accept();
    expect(response.statusCode).toBe(200);
    const joinedBody = expect(response.json<JoinResult>());
    joinedBody.toEqual({ status: MemberReply.Joined, memberId: 'alice', sequence: 3 });
    expect(append).toHaveBeenCalledTimes(1);
    expect(append.mock.calls[0]?.[0].expectedSequence).toBe(2);
    // Leave writes to the background worker; acceptance only reads the database.
    const beforeProjection = expect((await pool.query('SELECT status FROM members WHERE member_id = \'alice\'')).rows);
    beforeProjection.toEqual([{ status: MemberReply.Invited }]);
    await runner.run(members);
    const expected = [{ silo: 'acme', member_id: 'alice', email: 'alice@example.test',
      display_name: 'Alice', role: MemberRole.Admin, status: MemberReply.Joined }];
    const afterProjection = expect((await pool.query('SELECT * FROM members WHERE member_id = \'alice\'')).rows);
    afterProjection.toEqual(expected);
    await pool.end();
    pool = open();
    runner = new ProjectionRunner(pgDb(pool), nats.reader, createLogger('test'));
    expect(await runner.checkpoint(members)).toBe(3);
    await runner.rebuild(members);
    const rebuiltRows = expect((await pool.query('SELECT * FROM members WHERE member_id = \'alice\'')).rows);
    rebuiltRows.toEqual(expected);
    expect((await pool.query('SELECT * FROM projection_events')).rows).toHaveLength(3);
    const stored = await history();
    expect(stored).toHaveLength(2);
    expect(stored[1]?.event).toMatchObject({ commandId: input.commandId, silo: 'acme',
      principal: { id: session.sub, kind: PrincipalKind.Human }, subject: invitedStream,
      data: { invitationId: input.invitationId, role: MemberRole.Admin, email: 'alice@example.test' } });
  } finally {
    await pool?.end();
    await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    await admin.end();
  }
}
it.skipIf(!process.env['PG_TEST_URL'])('accepts through real NATS to PostgreSQL 17, restarts and rebuilds the members projection', rebuildAcceptedMember);

async function retryAfterRestart()
{
  await invite();
  const firstJoinResponse = await accept();
  expect(firstJoinResponse.json<JoinResult>().status).toBe(MemberReply.Joined);
  await nats.stop();
  await nats.restart();
  setAcceptanceTime(new Date('2026-10-03T12:00:00Z'));
  const append = vi.spyOn(nats.store, 'append');
  const retryResponse = await accept();
  const secondReply = expect(retryResponse.json<JoinResult>());
  secondReply.toEqual({ status: MemberReply.Retried, memberId: 'alice', sequence: 3 });
  expect(append).not.toHaveBeenCalled();
  expect(await history()).toHaveLength(2);
}
it('recognises the same command after NATS restart and invitation expiry without another append', retryAfterRestart);

async function refuseForeignOrganisation()
{
  const external = { ...session, sub: 'idp-owner', orgId: 'org-other' };
  await invite({ invitedIdentity: { issuer: config.issuerUrl, sub: external.sub } });
  const foreignJoinResponse = await accept(input, external);
  const refusalBody = expect(foreignJoinResponse.json<JoinResult>());
  refusalBody.toEqual({ status: MemberReply.Refused, reason: MemberRefusal.WrongSilo });
  expect(await history()).toHaveLength(1);
}
it('refuses an allowlisted identity from another organisation for membership', refuseForeignOrganisation);

// Let both requests read the invitation before either checks whether it has changed.
function racingStore(): JoinStore
{
  let reads = 0;
  const { promise: barrier, resolve: release } = Promise.withResolvers<void>();
  const bothAccessChecks = Promise.withResolvers<void>();
  const savedJoin = Promise.withResolvers<void>();
  let memberHeadReads = 0;
  let firstMemberHeadReturned = false;
  async function head(...args: Parameters<JoinStore['head']>)
  {
    if (args[0] === invitedStream) {
      memberHeadReads += 1;
      if (memberHeadReads === 2) {
        bothAccessChecks.resolve();
      }
      await bothAccessChecks.promise;
      // Save the first join before the other request checks the changed member stream.
      if (!firstMemberHeadReturned) {
        firstMemberHeadReturned = true;
      } else {
        await savedJoin.promise;
      }
    }
    return nats.store.head(...args);
  }
  async function append(command: Parameters<JoinStore['append']>[0])
  {
    const result = await nats.store.append(command);
    if (typeof command.event === 'object' && command.event !== null &&
        'type' in command.event && command.event.type === MemberRecord.Joined) {
      savedJoin.resolve();
    }
    return result;
  }
  return {
    clock: nats.store.clock,
    head,
    append,
    async *readStream(subject, from, deadline)
    {
      const events: StoredEvent[] = [];
      for await (const stored of nats.store.readStream(subject, from, deadline)) {
        events.push(stored);
      }
      reads += 1;
      if (reads === 2)
        release();
      if (reads <= 2)
        await barrier;
      yield* events;
    },
  };
}
async function raceAcceptances(sameCommand: boolean)
{
  await invite();
  await app.close();
  useAcceptanceServer(server(racingStore()));
  const commandId = sameCommand ? input.commandId : secondCommandId;
  const competing = { ...input, commandId };
  const responses = await Promise.all([accept(), accept(competing)]);
  function joinStatus(response: Awaited<ReturnType<typeof accept>>)
  {
    return response.json<JoinResult>().status;
  }
  const statuses = responses.map(joinStatus);
  statuses.sort();
  const outcomes = expect(statuses);
  if (sameCommand) {
    outcomes.toEqual([MemberReply.Retried, MemberReply.Joined]);
  } else {
    outcomes.toEqual([MemberReply.Joined, MemberReply.Refused]);
  }
  expect(await history()).toHaveLength(2);
}
it.each([false, true])('concurrent accepts have exactly one durable winner (same command: %s)', raceAcceptances);

const invalidInvitations = [
  { name: 'wrong identity', identity: { ...session, sub: 'mallory' }, patch: {}, silo: 'acme', reason: MemberRefusal.WrongIdentity },
  { name: 'wrong issuer', identity: session, patch: { invitedIdentity: { issuer: 'https://other.test', sub: session.sub } }, silo: 'acme', reason: MemberRefusal.WrongIdentity },
  { name: 'other session organisation', identity: { ...session, orgId: 'org-other' }, patch: {}, silo: 'acme', reason: MemberRefusal.WrongSilo },
  { name: 'other event silo', identity: session, patch: {}, silo: 'other', reason: MemberRefusal.WrongSilo },
  { name: 'unknown invitation', identity: session, patch: { invitationId: 'another' }, silo: 'acme', reason: MemberRefusal.UnknownInvitation },
  { name: 'expired invitation at exact boundary', identity: session, patch: { expiresAt: '2026-10-01T12:00:00Z' }, silo: 'acme', reason: MemberRefusal.Expired },
  { name: 'legacy invitation without expiry', identity: session, patch: { expiresAt: undefined }, silo: 'acme', reason: MemberRefusal.Unbound },
];
async function refuseInvitation({ identity, patch, silo, reason }: typeof invalidInvitations[number])
{
  await invite(patch, silo);
  const append = vi.spyOn(nats.store, 'append');
  const declinedResponse = await accept(input, identity);
  expect(declinedResponse.json<JoinResult>()).toMatchObject({ status: MemberReply.Refused, reason });
  for (const [command] of append.mock.calls) {
    expect(command.event).toMatchObject({ type: MemberRecord.Refused });
  }
  expect(await history()).toHaveLength(1);
}
it.each(invalidInvitations)('refuses $name without joining', refuseInvitation);

async function refuseMissingMember()
{
  const missingResponse = await accept();
  const missingRecord = expect(missingResponse.json<JoinResult>());
  missingRecord.toMatchObject({ status: MemberReply.Refused, reason: MemberRefusal.UnknownInvitation });
  expect(await history()).toHaveLength(0);
}
it('refuses a member stream that does not exist without joining', refuseMissingMember);

async function refuseInconsistentRecord()
{
  await invite({ memberId: 'someone-else' });
  const inconsistentResponse = await accept();
  const inconsistentHistory = expect(inconsistentResponse.json<JoinResult>());
  inconsistentHistory.toEqual({ status: MemberReply.Refused, reason: MemberRefusal.History });
  expect(await nats.store.head()).toBe(2);
}
it('refuses inconsistent member ids in stored history', refuseInconsistentRecord);

async function requireConfiguration(missing: string)
{
  await invite();
  await app.close();
  if (missing === MissingSetting.Store)
    useAcceptanceServer(buildServer(config));
  else {
    const { expectedOrgId: _omitted, ...unpinned } = config;
    const membership = { silo: 'acme', store: nats.store, now: acceptanceTime };
    useAcceptanceServer(buildServer(unpinned, { membership }));
  }
  const response = await accept();
  expect(response.statusCode).toBe(503);
  expect(response.json<JoinResult>()).toEqual({ status: MemberReply.Unavailable });
  expect(await nats.store.head()).toBe(2);
}
it.each(Object.values(MissingSetting))('fails closed without the configured %s', requireConfiguration);

async function requireMatchingPrincipal()
{
  await invite();
  await accept();
  const impersonatedResponse = await accept(input, { ...session, sub: 'mallory' });
  expect(impersonatedResponse.json<JoinResult>())
    .toMatchObject({ status: MemberReply.Refused, reason: MemberRefusal.WrongIdentity });
  await app.close();
  const otherIssuer = { ...config, issuerUrl: 'https://other.example.test' };
  const membership = { silo: 'acme', store: nats.store, now: acceptanceTime };
  useAcceptanceServer(buildServer(otherIssuer, { membership }));
  const response = await app.inject({ method: 'POST', url: '/members/join', payload: input,
    headers: { origin: 'https://app.example.test', cookie: `${config.cookieName}=${encodeSession(otherIssuer, session)}` } });
  const otherIssuerCheck = expect(response.json<JoinResult>());
  otherIssuerCheck.toMatchObject({ status: MemberReply.Refused, reason: MemberRefusal.WrongIdentity });
  expect(await history()).toHaveLength(2);
}
it('does not recognise another identity or issuer as the successful command principal', requireMatchingPrincipal);

async function requireSession(kind: string)
{
  await invite();
  const cookie = kind === SessionFailure.Expired ? encodeSession(config, { ...session, exp: clock.getTime() / 1000 })
    : tamperCookie(encodeSession(config, session));
  const response = await app.inject({ method: 'POST', url: '/members/join', payload: input,
    headers: { origin: 'https://app.example.test', ...(kind === SessionFailure.Missing ? {} : { cookie: `${config.cookieName}=${cookie}` }) } });
  expect(response.statusCode).toBe(401);
  const missingSession = expect(response.json<JoinResult>());
  missingSession.toEqual({ status: MemberReply.Refused, reason: MemberRefusal.NoSession });
  expect(await nats.store.head()).toBe(2);
}
it.each(Object.values(SessionFailure))('refuses a %s session without appending', requireSession);

async function joinWithStaleCookie(staleFirst: boolean)
{
  await invite();
  const headers = sessionHeaders(session);
  const previousInstall = { ...config, cookieSecret: 'previous installation key'.repeat(2) };
  const stale = `${config.cookieName}=${encodeSession(previousInstall, session)}`;
  const cookies = staleFirst ? [stale, headers.cookie] : [headers.cookie, stale];
  headers.cookie = cookies.join('; ');
  const response = await app.inject({ method: 'POST', url: '/members/join', payload: input, headers });
  expect(response.json<JoinResult>()).toMatchObject({ status: MemberReply.Joined });
  expect(response.statusCode).toBe(200);
  expect(await history()).toHaveLength(2);
}

it.each([true, false])('joins with a valid cookie beside a stale cookie (stale first: %s)',
  joinWithStaleCookie);

async function rejectChangedRequests()
{
  await invite();
  await accept();
  const modifiedResponse = await accept({ ...input, displayName: 'Different' });
  expect(modifiedResponse.json<JoinResult>())
    .toEqual({ status: MemberReply.Refused, reason: MemberRefusal.Reused });
  const repeatedResponse = await accept({ ...input, commandId: secondCommandId });
  expect(repeatedResponse.json<JoinResult>())
    .toMatchObject({ status: MemberReply.Refused, reason: MemberRefusal.NotPending });
  await nats.store.append({ expectedSequence: 3, event: { ...event('removed', invitedStream, MemberRecord.Removed), silo: 'acme' } });
  const afterRemovalResponse = await accept({ ...input, commandId: 'third' });
  expect(afterRemovalResponse.json<JoinResult>())
    .toMatchObject({ status: MemberReply.Refused, reason: MemberRefusal.Removed });
  const replay = await accept();
  expect(replay.statusCode).toBe(403);
  expect(replay.json()).toMatchObject({ status: MemberReply.Refused, reason: MemberRefusal.Removed });
  expect(await history()).toHaveLength(3);
}
it('refuses command-id reuse with changed arguments, a second acceptance, and acceptance after removal', rejectChangedRequests);

const invalidCommands = [
  { ...input, role: MemberRole.Owner },
  { ...input, memberId: '*' },
  { ...input, silo: 'other' },
  { ...input, commandId: '' },
];
async function rejectInvalidCommand(body: typeof invalidCommands[number])
{
  await invite();
  const malformedResponse = await accept(body);
  const invalidReply = expect(malformedResponse.json<JoinResult>());
  invalidReply.toEqual({ status: MemberReply.Refused, reason: MemberRefusal.InvalidRequest });
  expect(await nats.store.head()).toBe(2);
}
it.each(invalidCommands)(
  'rejects invalid input %j without appending', rejectInvalidCommand,
);
async function checkRequestOrigin(origin: string | undefined)
{
  await invite();
  const response = await app.inject({ method: 'POST', url: '/members/join', payload: input,
    headers: { cookie: `${config.cookieName}=${encodeSession(config, session)}`, ...(origin ? { origin } : {}) } });
  const wrongOrigin = expect(response.json<JoinResult>());
  wrongOrigin.toEqual({ status: MemberReply.Refused, reason: MemberRefusal.WrongOrigin });
  expect(await nats.store.head()).toBe(2);
}
it.each([undefined, 'https://evil.example.test'])('refuses origin %s', checkRequestOrigin);

async function retryAfterReadFailure()
{
  await invite();
  await nats.stop();
  const response = await accept();
  expect(response.statusCode).toBe(503);
  expect(response.json<JoinResult>()).toEqual({ status: MemberReply.Unavailable });
  await nats.restart();
  expect(await nats.store.head()).toBe(2);
  const retriedResponse = await accept();
  expect(retriedResponse.json<JoinResult>().status).toBe(MemberReply.Joined);
}
it('reports unavailable when real NATS cannot be read, then safely retries', retryAfterReadFailure);

async function stopBeforeAppend()
{
  await invite();
  await app.close();
  const stoppingStore: JoinStore = {
    head: nats.store.head.bind(nats.store),
    clock: nats.store.clock,
    readStream(...args)
    {
      return nats.store.readStream(...args);
    },
    async append(command)
    {
      await nats.stop();
      return nats.store.append(command);
    },
  };
  useAcceptanceServer(server(stoppingStore));
  const response = await accept();
  expect(response.statusCode).toBe(503);
  expect(response.json<JoinResult>()).toEqual({ status: MemberReply.Unavailable });
  await nats.restart();
  expect(await nats.store.head()).toBe(2);
// EventStore still stops retrying after ten seconds. This limit also covers
// stopping and restarting the real NATS process on a busy machine.
}
it('reports unavailable if NATS stops after validation and before append, with no secret in the result', stopBeforeAppend, 45_000);

async function joinThroughProcessConnection()
{
  const connected = await connectEventStore(nats.env());
  try {
    await app.close();
    useAcceptanceServer(server(connected.store));
    await invite();
    const connectedResponse = await accept();
    expect(connectedResponse.json<JoinResult>().status).toBe(MemberReply.Joined);
    expect(await nats.store.head()).toBe(3);
  } finally {
    await connected.close();
  }
}
it('uses the process connection adapter against real NATS', joinThroughProcessConnection);


const emailRefusals = [
  { name: 'unverified email', identity: { ...session, emailVerified: false } },
  { name: 'missing verified email', identity: { ...session, emailVerified: undefined } },
  { name: 'different email', identity: { ...session, email: 'other@example.test' } },
  { name: 'forwarded link with another account', identity: { ...session, sub: 'other' } },
];
async function emailRefusal({ identity }: typeof emailRefusals[number])
{
  await invite();
  const response = await accept(input, identity);
  const reason = identity.emailVerified === undefined ? MemberRefusal.SignInAgain : MemberRefusal.WrongIdentity;
  expect(response.json()).toMatchObject({ status: MemberReply.Refused, reason });
  expect(await history()).toHaveLength(1);
}
it.each(emailRefusals)('refuses $name and saves no join', emailRefusal);

async function matchingEmail()
{
  await invite();
  const identity = { ...session, email: ' ALICE@Example.test ' };
  const acceptedResponse = await accept(input, identity);
  expect(acceptedResponse.json()).toMatchObject({ status: MemberReply.Joined });
  expect(await history()).toHaveLength(2);
}
it('accepts a verified email after trimming and ignoring case', matchingEmail);

async function inviterEnded(type: string, emailOnly = false)
{
  await invite(emailOnly ? { invitedIdentity: undefined } : {});
  let data: EventPayload;
  if (type === MemberRecord.Removed) {
    data = { memberId: 'admin', removedBy: 'owner' };
  } else {
    data = { memberId: 'admin', previousRole: MemberRole.Admin, newRole: MemberRole.Member, changedBy: 'owner' };
  }
  const changed = { ...event(randomUUID(), adminStream, type), silo: 'acme', data };
  const position = await nats.store.head(adminStream);
  const command = { event: changed, expectedSequence: position };
  expect((await nats.store.append(command)).status).toBe(MemberReply.Appended);
  const blockedResponse = await accept();
  expect(blockedResponse.json()).toMatchObject({
    status: MemberReply.Refused, reason: MemberRefusal.InviterEnded,
  });
  expect(await history()).toHaveLength(1);
}
const inviterChanges = [MemberRecord.RoleChanged, MemberRecord.Removed];
async function boundInviterEnded(type: string)
{
  await inviterEnded(type);
}
it.each(inviterChanges)('refuses an inviter after %s', boundInviterEnded);

async function invalidAdmission(kind: string)
{
  let earlier: StoredEvent['event'] = invitation();
  if (kind === InvalidAdmission.Removed) {
    earlier = { ...earlier, type: MemberRecord.Removed,
      data: { memberId: 'alice', removedBy: 'admin' } };
  } else if (kind === InvalidAdmission.Active) {
    earlier = { ...earlier, type: MemberRecord.Joined, data: {
      memberId: 'alice', email: 'alice@example.test', displayName: 'Alice', role: MemberRole.Member,
    } };
  } else if (kind === InvalidAdmission.Rebound) {
    earlier = invitation({ invitedIdentity: { issuer: config.issuerUrl, sub: 'other' } });
  }
  expect((await nats.store.append({ event: earlier, expectedSequence: 0 })).status)
    .toBe(MemberReply.Appended);
  const previous = await nats.store.head(invitedStream);
  const patch: InvitationPatch = kind === InvalidAdmission.Owner ? { role: MemberRole.Owner } : {};
  const next = invitation(patch);
  expect((await nats.store.append({ event: next, expectedSequence: previous })).status)
    .toBe(MemberReply.Appended);
  const response = await accept();
  let reason: typeof MemberRefusal[keyof typeof MemberRefusal] = MemberRefusal.NotPending;
  if (kind === InvalidAdmission.Removed)
    reason = MemberRefusal.Removed;
  if (kind === InvalidAdmission.Rebound)
    reason = MemberRefusal.WrongIdentity;
  if (kind === InvalidAdmission.Owner)
    reason = MemberRefusal.OwnershipRequired;
  expect(response.json()).toMatchObject({ status: MemberReply.Refused, reason });
  expect(await history()).toHaveLength(2);
}
const admissionRefusals = Object.values(InvalidAdmission);
it.each(admissionRefusals)('refuses a %s admission', invalidAdmission);


async function lostReply(emailOnly = false)
{
  await invite(emailOnly ? { invitedIdentity: undefined } : {});
  const append = nats.store.append.bind(nats.store);
  async function appendWithoutReply(command: Parameters<JoinStore['append']>[0]): Promise<never>
  {
    const result = await append(command);
    expect(result.status).toBe(MemberReply.Appended);
    throw new Error('Reply lost');
  }
  const interception = vi.spyOn(nats.store, 'append');
  interception.mockImplementationOnce(appendWithoutReply);
  const response = await accept();
  expect(response.statusCode).toBe(503);
  interception.mockRestore();
  await nats.stop();
  await nats.restart();
  const refusalResponse = await accept();
  expect(refusalResponse.json()).toEqual({
    status: MemberReply.Retried, memberId: 'alice', sequence: 3,
  });
  expect(await history()).toHaveLength(2);
}
it.each([false, true])('recovers a lost append reply after reconnecting (email-only %s)',
  lostReply);

async function refusesBodyIdentity()
{
  await invite();
  const mismatched = { ...input, memberId: 'other' };
  const wrongMemberResponse = await accept(mismatched);
  expect(wrongMemberResponse.json()).toMatchObject({
    status: MemberReply.Refused, reason: MemberRefusal.UnknownInvitation,
  });
  const forged = { ...input, email: session.email, emailVerified: true };
  const forgedIdentityResponse = await accept(forged);
  expect(forgedIdentityResponse.json()).toEqual({
    status: MemberReply.Refused, reason: MemberRefusal.InvalidRequest,
  });
  const oversized = { ...input, displayName: 'x'.repeat(1100) };
  const response = await accept(oversized);
  expect(response.statusCode).toBe(413);
  expect(await history()).toHaveLength(1);
}
it('rejects a different member id, body email claims and a body larger than 1 KiB',
  refusesBodyIdentity);

async function refusesChangedAuthority()
{
  await invite();
  const read = nats.store.readStream.bind(nats.store);
  let changed = false;
  async function* changeDuringRead(subject: string, from?: number, deadline?: number)
  {
    yield* read(subject, from, deadline);
    if (subject !== adminStream || changed)
      return;
    changed = true;
    const position = await nats.store.head(subject);
    const data = { memberId: 'admin', removedBy: 'owner' };
    const removal = { ...event(randomUUID(), subject, MemberRecord.Removed), silo: 'acme', data };
    const command = { event: removal, expectedSequence: position };
    expect((await nats.store.append(command)).status).toBe(MemberReply.Appended);
  }
  const interception = vi.spyOn(nats.store, 'readStream');
  interception.mockImplementation(changeDuringRead);
  try {
    const response = await accept();
    expect(response.statusCode).toBe(403);
    const refusedBody = expect(response.json());
    refusedBody.toMatchObject({ status: MemberReply.Refused, reason: MemberRefusal.InviterEnded });
    expect(await history()).toHaveLength(1);
  } finally {
    interception.mockRestore();
  }
}
it('refuses authority lost during the final event check without saving a join',
  refusesChangedAuthority);

async function expiryAfterAuthority(emailOnly = false)
{
  await invite({ expiresAt: '2026-10-01T12:00:01Z',
    ...(emailOnly ? { invitedIdentity: undefined } : {}) });
  const head = nats.store.head.bind(nats.store);
  async function advanceClock(subject?: string, deadline?: number)
  {
    const position = await head(subject, deadline);
    if (subject === adminStream)
      setAcceptanceTime(new Date('2026-10-01T12:00:01Z'));
    return position;
  }
  const interception = vi.spyOn(nats.store, 'head');
  interception.mockImplementation(advanceClock);
  try {
    const response = await accept();
    const expiredBody = expect(response.json());
    expiredBody.toMatchObject({ status: MemberReply.Refused, reason: MemberRefusal.Expired });
    expect(await history()).toHaveLength(1);
  } finally {
    interception.mockRestore();
  }
}
it.each([false, true])('rechecks expiry after the final authority check (email-only %s)',
  expiryAfterAuthority);

const identityOrderingCases = [
  { state: InvitationState.Expired, claim: Conflict.Account },
  { state: InvitationState.Expired, claim: Conflict.Email },
  { state: InvitationState.Accepted, claim: Conflict.Account },
  { state: InvitationState.Accepted, claim: Conflict.Email },
];
async function identityBeforeState({ state, claim }: typeof identityOrderingCases[number])
{
  const patch = state === InvitationState.Expired ? { expiresAt: clock.toISOString() } : {};
  await invite(patch);
  if (state === InvitationState.Accepted) {
    expect((await accept()).statusCode).toBe(200);
  }
  const identity = { ...session };
  if (claim === Conflict.Account)
    identity.sub = 'another-account';
  else identity.email = 'another@example.test';
  const command = { ...input, commandId: 'another-command' };
  const before = await history();
  const response = await accept(command, identity);
  const refusedBody = expect(response.json());
  refusedBody.toMatchObject({ status: MemberReply.Refused, reason: MemberRefusal.WrongIdentity });
  expect(await history()).toEqual(before);
}
it.each(identityOrderingCases)(
  'checks the $claim before revealing an $state invitation', identityBeforeState);

async function noStoreReplies()
{
  await invite();
  const joined = await accept();
  const retry = await accept();
  const refused = await accept(input, { ...session, sub: 'another-account' });
  const missing = await app.inject({ method: 'POST', url: '/members/join', payload: input });
  for (const response of [joined, retry, refused, missing]) {
    expect(response.headers['cache-control']).toBe('no-store');
  }
  expect(await history()).toHaveLength(2);
}
it('marks acceptance, retry and refusal replies as no-store', noStoreReplies);

async function inviterRefusalStatus(emailOnly = false)
{
  await invite({ invitedBy: 'absent-inviter',
    ...(emailOnly ? { invitedIdentity: undefined } : {}) });
  const response = await accept();
  expect(response.statusCode).toBe(403);
  const refusedBody = expect(response.json());
  refusedBody.toMatchObject({ status: MemberReply.Refused, reason: MemberRefusal.InviterEnded });
  expect(await history()).toHaveLength(1);
}
it.each([false, true])('returns 403 when inviter authority ended (email-only %s)',
  inviterRefusalStatus);

async function missingEmailClaim()
{
  await invite();
  const { email: _omitted, ...identity } = session;
  const response = await accept(input, identity);
  const refusedBody = expect(response.json());
  refusedBody.toMatchObject({ status: MemberReply.Refused, reason: MemberRefusal.SignInAgain });
  expect(await history()).toHaveLength(1);
}
it('requires sign-in again when verified is true but the email claim is missing',
  missingEmailClaim);

async function ownerInviter(emailOnly = false)
{
  const roleChange = { ...event(randomUUID(), adminStream, MemberRecord.RoleChanged),
    silo: 'acme', data: { memberId: 'admin', previousRole: MemberRole.Admin, newRole: MemberRole.Member,
      changedBy: 'owner' } };
  expect((await nats.store.append({ event: roleChange, expectedSequence: 1 })).status)
    .toBe(MemberReply.Appended);
  const ownership = { ...event(randomUUID(), 'ownership-acme', MemberRecord.Seeded),
    silo: 'acme', data: { ownerIds: ['admin'] } };
  expect((await nats.store.append({ event: ownership, expectedSequence: 0 })).status)
    .toBe(MemberReply.Appended);
  await invite(emailOnly ? { invitedIdentity: undefined } : {});
  const response = await accept();
  expect(response.statusCode).toBe(200);
  expect(response.json()).toMatchObject({ status: MemberReply.Joined });
  expect(await history()).toHaveLength(2);
}
it.each([false, true])('accepts an invitation from a recorded Owner (email-only %s)',
  ownerInviter);

async function recentSignIn(age: number)
{
  await invite();
  const identity = { ...session, authTime: clock.getTime() / 1000 - age };
  const response = await accept(input, identity);
  if (age >= 0 && age <= 3600) {
    expect(response.json()).toMatchObject({ status: MemberReply.Joined });
    expect(await history()).toHaveLength(2);
  } else {
    const refusedBody = expect(response.json());
    refusedBody.toMatchObject({ status: MemberReply.Refused, reason: MemberRefusal.SignInAgain });
    expect(await history()).toHaveLength(1);
  }
}
it.each([3599, 3600, 3601, -1, 1790856000])('requires a sign-in within 60 minutes (age %s)', recentSignIn);

async function nonAsciiEmail(email: string)
{
  await invite({ email: 'kelvin@example.test' });
  const identity = { ...session, email };
  const response = await accept(input, identity);
  const refusedBody = expect(response.json());
  refusedBody.toMatchObject({ status: MemberReply.Refused, reason: MemberRefusal.UnsupportedEmail });
  expect(await history()).toHaveLength(1);
}
it.each(['Kelvin@example.test', 'kelvin@éxample.test'])(
  'refuses the non-ASCII session email %s', nonAsciiEmail);

async function acceptsEmailInvitation()
{
  await invite({ invitedIdentity: undefined, personalAssistant: 'none' });
  const identity = { ...session, email: ' ALICE@Example.test ' };
  const response = await accept(input, identity);
  expect(response.statusCode).toBe(200);
  expect(response.json()).toEqual({ status: MemberReply.Joined, memberId: 'alice', sequence: 3 });
  const records = await history();
  expect(records).toHaveLength(2);
  expect(records[1]?.event.data).toMatchObject({
    memberId: 'alice', personalAssistant: 'none',
    identity: { issuer: config.issuerUrl, sub: session.sub },
  });
}
it('binds an email-only invitation to the verified account using its member id',
  acceptsEmailInvitation);

async function retriesEmailInvitation()
{
  await invite({ invitedIdentity: undefined });
  expect((await accept()).statusCode).toBe(200);
  const saved = await history();
  setAcceptanceTime(new Date('2026-10-03T12:00:00Z'));
  const identity = { ...session, emailVerified: false };
  const response = await accept(input, identity);
  expect(response.json()).toEqual({
    status: MemberReply.Retried, memberId: 'alice', sequence: 3,
  });
  expect(await history()).toEqual(saved);
}
it('returns the saved email-only join after expiry without checking email again',
  retriesEmailInvitation);

async function refusesActiveIdentity(kind: string)
{
  let identity = { issuer: config.issuerUrl, sub: session.sub };
  if (kind === ExistingIdentity.OtherIssuer)
    identity = { ...identity, issuer: 'https://other.test' };
  if (kind === ExistingIdentity.OtherSubject)
    identity = { ...identity, sub: 'another' };
  const data = { memberId: 'existing', displayName: 'Alice', email: session.email,
    role: MemberRole.Member, identity };
  let record: StoredEvent['event'] = {
    ...event(randomUUID(), 'member-existing', MemberRecord.Joined),
    silo: 'acme', data };
  if (kind === ExistingIdentity.Bootstrap) {
    record = { ...record, type: MemberRecord.Bootstrapped, subject: 'member-bootstrap-owner',
      data: { ...data, memberId: 'bootstrap-owner', role: MemberRole.Owner } };
  }
  if (kind === ExistingIdentity.Bound) {
    const earlier = { ...invitation(), subject: 'member-existing', data: {
      memberId: 'existing', email: session.email, role: MemberRole.Member, invitedBy: 'admin',
      invitationId: 'earlier', invitedIdentity: identity,
    } };
    expect((await nats.store.append({ event: earlier, expectedSequence: 0 })).status)
      .toBe(MemberReply.Appended);
    const { identity: _omitted, ...legacy } = data;
    record = { ...record, data: legacy };
  }
  const position = await nats.store.head(record.subject);
  expect((await nats.store.append({ event: record, expectedSequence: position })).status)
    .toBe(MemberReply.Appended);
  if (kind === ExistingIdentity.Departed) {
    const removal = { ...event(randomUUID(), record.subject, MemberRecord.Removed),
      silo: 'acme', data: { memberId: 'existing', removedBy: 'admin' } };
    const expectedSequence = await nats.store.head(record.subject);
    await nats.store.append({ event: removal, expectedSequence });
  }
  await invite({ invitedIdentity: undefined });
  const before = await nats.store.head();
  const response = await accept();
  if (availableIdentities.includes(kind)) {
    expect(response.statusCode).toBe(200);
    expect(await nats.store.head()).toBe(before + 1);
    return;
  }
  expect(response.statusCode).toBe(409);
  const refusedBody = expect(response.json());
  refusedBody.toMatchObject({ status: MemberReply.Refused, reason: MemberRefusal.AlreadyMember });
  expect(await history()).toHaveLength(1);
}
it.each(Object.values(ExistingIdentity))(
  'checks current issuer and subject across the silo (%s) while the read table is delayed',
  refusesActiveIdentity);

const emailInvitationRefusals = [
  { name: 'unverified email', identity: { ...session, emailVerified: false },
    reason: MemberRefusal.WrongIdentity },
  { name: 'missing verification', identity: { ...session, emailVerified: undefined },
    reason: MemberRefusal.SignInAgain },
  { name: 'missing email', identity: { ...session, email: undefined }, reason: MemberRefusal.SignInAgain },
  { name: 'different email', identity: { ...session, email: 'other@example.test' },
    reason: MemberRefusal.WrongIdentity },
  { name: 'non-ASCII email', identity: { ...session, email: 'Kelvin@example.test' },
    reason: MemberRefusal.UnsupportedEmail },
  { name: 'old sign-in', identity: { ...session, authTime: 1790852399 },
    reason: MemberRefusal.SignInAgain },
  { name: 'future sign-in', identity: { ...session, authTime: 1790856001 },
    reason: MemberRefusal.SignInAgain },
  { name: 'missing sign-in time', identity: { ...session, authTime: 0 },
    reason: MemberRefusal.SignInAgain },
  { name: 'other organisation', identity: { ...session, orgId: 'org-other' },
    reason: MemberRefusal.WrongSilo },
  { name: 'allowlisted external account',
    identity: { ...session, sub: 'idp-owner', orgId: 'org-other' }, reason: MemberRefusal.WrongSilo },
];
async function refusesEmailInvitation({ identity, reason }: typeof emailInvitationRefusals[number])
{
  await invite({ invitedIdentity: undefined });
  const response = await accept(input, identity);
  expect(response.json()).toMatchObject({ status: MemberReply.Refused, reason });
  expect(await history()).toHaveLength(1);
}
it.each(emailInvitationRefusals)('refuses an email-only invitation for $name',
  refusesEmailInvitation);

async function acceptsSignInBoundary()
{
  await invite({ invitedIdentity: undefined });
  const identity = { ...session, authTime: 1790852400 };
  expect((await accept(input, identity)).statusCode).toBe(200);
}
it('accepts an email-only invitation at exactly 60 minutes since sign-in',
  acceptsSignInBoundary);

async function emailInvitationState(kind: string)
{
  let patch: InvitationPatch = { invitedIdentity: undefined };
  if (kind === InvitationState.Expired)
    patch = { ...patch, expiresAt: clock.toISOString() };
  await invite(patch);
  let reason: typeof MemberRefusal[keyof typeof MemberRefusal] = MemberRefusal.Expired;
  if (kind === InvitationState.Accepted) {
    expect((await accept()).statusCode).toBe(200);
    reason = MemberRefusal.NotPending;
  }
  if (kind === InvitationState.Removed) {
    const data = { memberId: 'alice', removedBy: 'admin' };
    const removal = { ...event(randomUUID(), invitedStream, MemberRecord.Removed),
      silo: 'acme', data };
    expect((await nats.store.append({ event: removal, expectedSequence: 2 })).status)
      .toBe(MemberReply.Appended);
    reason = MemberRefusal.Removed;
  }
  const before = await history();
  const body = { ...input, commandId: 'second-join' };
  const response = await accept(body);
  expect(response.json()).toMatchObject({ status: MemberReply.Refused, reason });
  expect(await history()).toEqual(before);
}
it.each(Object.values(InvitationState))(
  'refuses an email-only invitation that is %s', emailInvitationState);

async function racesEmailAccounts(sameCommand: boolean)
{
  await invite({ invitedIdentity: undefined });
  const append = nats.store.append.bind(nats.store);
  let writes = 0;
  let release: () => void = pendingRelease;
  function pendingRelease()
  {}
  function setRelease(resolve: () => void)
  {
    release = resolve;
  }
  const barrier = new Promise<void>(setRelease);
  async function competingAppend(command: Parameters<typeof append>[0])
  {
    writes++;
    if (writes === 2)
      release();
    await barrier;
    return append(command);
  }
  const interception = vi.spyOn(nats.store, 'append');
  interception.mockImplementation(competingAppend);
  const body = { ...input, commandId: sameCommand ? input.commandId : otherCommandId };
  const other = { ...session, sub: otherAccount };
  try {
    const responses = await Promise.all([accept(), accept(body, other)]);
    function responseStatus(response: typeof responses[number])
    {
      return response.statusCode;
    }
    const statuses = responses.map(responseStatus);
    statuses.sort();
    expect(statuses).toEqual([200, 409]);
    for (const response of responses) {
      if (response.statusCode === 409) {
        const refusedBody = expect(response.json());
        refusedBody.toMatchObject({ status: MemberReply.Refused, reason: MemberRefusal.WrongIdentity });
      }
    }
    const records = await history();
    expect(records).toHaveLength(2);
    const joined = records[1]!;
    expect(joined.event.data).toMatchObject({
      identity: { issuer: config.issuerUrl, sub: joined.event.principal?.id },
    });
  } finally {
    interception.mockRestore();
  }
}
it.each([false, true])('lets one email account append and refuses the other (same command %s)',
  racesEmailAccounts);


async function refusesAccountJoinedDuringAccessCheck()
{
  await invite({ invitedIdentity: undefined });
  const head = nats.store.head.bind(nats.store);
  let changed = false;
  async function competingJoin(subject?: string, deadline?: number)
  {
    const position = await head(subject, deadline);
    if (subject === invitedStream && !changed) {
      changed = true;
      const data = { memberId: 'alice', invitationId: input.invitationId,
        email: session.email, displayName: 'Other', role: MemberRole.Member,
        identity: { issuer: config.issuerUrl, sub: otherAccount } };
      const joined = { ...event(randomUUID(), subject, MemberRecord.Joined), silo: 'acme',
        principal: { kind: PrincipalKind.Human, id: otherAccount }, data };
      expect((await nats.store.append({ event: joined, expectedSequence: position })).status)
        .toBe(MemberReply.Appended);
      return head(subject, deadline);
    }
    return position;
  }
  const interception = vi.spyOn(nats.store, 'head');
  interception.mockImplementation(competingJoin);
  try {
    const response = await accept();
    expect(response.statusCode).toBe(409);
    const refusedBody = expect(response.json());
    refusedBody.toMatchObject({ status: MemberReply.Refused, reason: MemberRefusal.WrongIdentity });
    expect(await history()).toHaveLength(2);
  } finally {
    interception.mockRestore();
  }
}
it('clearly refuses another account that joins during the final access check',
  refusesAccountJoinedDuringAccessCheck);

async function emailInviterEnded(type: string)
{
  await inviterEnded(type, true);
}
it.each(inviterChanges)('refuses an email-only invitation after inviter %s', emailInviterEnded);

async function refusesChangedSavedInvitation(emailOnly: boolean)
{
  await invite(emailOnly ? { invitedIdentity: undefined } : {});
  expect((await accept()).statusCode).toBe(200);
  const saved = await history();
  const changed = { ...input, invitationId: 'another-invitation' };
  const replayResponse = await accept(changed);
  expect(replayResponse.json()).toEqual({
    status: MemberReply.Refused, reason: MemberRefusal.Reused,
  });
  expect(await history()).toEqual(saved);
}
it.each([false, true])('refuses a changed invitation id on a saved command (email-only %s)',
  refusesChangedSavedInvitation);

async function refusesNonAsciiInvitation()
{
  const record = invitation({ email: 'alKce@example.test' });
  const before = await nats.store.head();
  const command = { event: record, expectedSequence: 0 };
  expect((await nats.store.append(command)).status).toBe('rejected');
  expect(await nats.store.head()).toBe(before);
  expect(await history()).toEqual([]);
}
it('refuses a non-ASCII invitation before it enters the event log', refusesNonAsciiInvitation);

async function refusesMissingAcceptanceDatabase()
{
  await invite({ invitedIdentity: undefined });
  await app.close();
  function now()
  {
    return clock;
  }
  const membership = { silo: 'acme', store: nats.store, now };
  useAcceptanceServer(buildServer(config, { membership }));
  const heads = vi.spyOn(nats.store, 'head');
  const response = await accept();
  expect(response.statusCode).toBe(503);
  expect(response.json()).toEqual({ status: MemberReply.Unavailable });
  function isIdentitySearch(call: Parameters<JoinStore['head']>)
  {
    return call[0] === allMembers;
  }
  expect(heads.mock.calls.some(isIdentitySearch)).toBe(false);
  heads.mockRestore();
  expect(await history()).toHaveLength(1);
}
it('refuses email acceptance without the database before searching account history',
  refusesMissingAcceptanceDatabase);

async function refusesExpiredAppendDeadline(emailOnly: boolean)
{
  await invite(emailOnly ? { invitedIdentity: undefined } : {});
  const append = nats.store.append.bind(nats.store);
  async function expireBeforeAppend(command: Parameters<typeof append>[0])
  {
    const afterDeadline = performance.now() + 2_001;
    const afterDeadlineSpy = vi.spyOn(performance, 'now');
    afterDeadlineSpy.mockReturnValue(afterDeadline);
    return append(command);
  }
  const interception = vi.spyOn(nats.store, 'append');
  interception.mockImplementation(expireBeforeAppend);
  try {
    const response = await accept();
    expect(response.statusCode).toBe(503);
    expect(response.json()).toEqual({ status: MemberReply.Unavailable });
  } finally {
    interception.mockRestore();
    vi.restoreAllMocks();
  }
  expect(await history()).toHaveLength(1);
}
it.each([false, true])('refuses an append after the access deadline (email-only %s)',
  refusesExpiredAppendDeadline);

async function refusesForgedJoinIdentity(kind: string)
{
  await invite({ invitedIdentity: undefined });
  const identity = { issuer: config.issuerUrl, sub: session.sub };
  const principal = { kind: kind === Forgery.Agent ? PrincipalKind.Agent : PrincipalKind.Human,
    id: kind === Forgery.Subject ? otherAccount : session.sub };
  const data = { memberId: 'alice', invitationId: input.invitationId,
    displayName: 'Alice', email: session.email, role: MemberRole.Member, identity };
  const record = { ...event(randomUUID(), invitedStream, MemberRecord.Joined),
    silo: 'acme', principal, data };
  const command = { event: record, expectedSequence: await nats.store.head(invitedStream) };
  expect((await nats.store.append(command)).status).toBe(MemberReply.Appended);
  const runner = new ProjectionRunner(pgDb(dbs.queue), nats.reader, createLogger('test'));
  await expect(runner.run(members)).rejects.toThrow('Join identity mismatch');
  const projected = await dbs.queue.query("SELECT status FROM members WHERE member_id = 'alice'");
  expect(projected.rows).toEqual([{ status: MemberReply.Invited }]);
  const bindings = await dbs.queue.query("SELECT sub FROM member_identities WHERE member_id = 'alice'");
  expect(bindings.rows).toEqual([]);
  expect(await runner.checkpoint(members)).toBe(2);
}
it.each(Object.values(Forgery))('refuses and rolls back a saved join with a forged %s',
  refusesForgedJoinIdentity);
