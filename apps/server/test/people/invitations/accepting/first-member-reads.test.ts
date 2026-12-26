/** @file Check the directory and permission decisions a new member sees just after joining. */
import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { type SessionData } from '@opencrane/auth/session';
import { memberAuthorisation } from '@opencrane/authz/members';
import { openfga, permissionStore } from '@opencrane/authz/testing';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { event } from '@opencrane/event-store/testing';
import type { EventPayload } from '@opencrane/events-definitions/types';
import { PrincipalKind } from '@opencrane/events-envelope';
import { MemberRole } from '@opencrane/events-people-membership';
import { connectMemberFeed, pgDb } from '@opencrane/projections/postgres';
import { groups } from '@opencrane/projections/groups';
import { members } from '@opencrane/projections/members';
import { memberDirectorySchema } from '@opencrane/protocol-people-members';

import { buildServer } from '../../../../src/server.ts';
import { failOnRepeatedReceiptRead } from '../../../support/people/member-receipts.ts';
import { MemberRecord, MemberReply } from '../../wire/membership.ts';
import {
  session,
  runner,
  dbs,
  nats,
  config,
  sessionHeaders,
  history,
  setAcceptanceTime,
  clock,
  invite,
  currentTestSession,
  accept,
  input,
  invitation,
} from './acceptance-server.ts';

const memberStreams = 'member-*';
const ownershipStream = 'ownership-acme';
const targetStream = 'member-alice';
const permissionChecked = 'ok';

let fga: Awaited<ReturnType<typeof openfga>>;

async function startPermissions()
{
  fga = await openfga();
}
async function stopPermissions()
{
  await fga?.close();
}
async function memberReader(identity: SessionData = session)
{
  await runner.initialise(groups);
  const { binding, auth } = await permissionStore(fga, 'acme');
  const db = pgDb(dbs.queue);
  const feed = await connectMemberFeed(dbs.queue.options.connectionString!);
  const memberReads = { silo: 'acme', store: nats.store, binding, db, feed };
  const logs: string[] = [];
  function write(line: string)
  {
    logs.push(line);
  }
  const serverOptions = { memberReads, logDestination: { write } };
  const directoryApp = buildServer(config, serverOptions);
  const headers = sessionHeaders(identity);

  function read(url: string)
  {
    const request = { url, headers };
    return directoryApp.inject(request);
  }

  async function apply(saved: StoredEvent['event'])
  {
    await auth.handler.handle(saved, db);
  }

  async function applyMember(memberId = input.memberId)
  {
    const rows = await history(memberId);
    const membership = rows.at(-1);
    if (!membership) {
      throw new Error('Expected saved membership');
    }
    await apply(membership.event);
    await runner.run(members);
    await runner.run(groups);
  }

  async function close()
  {
    await directoryApp.close();
    await feed.close();
  }

  const authorisation = memberAuthorisation(binding);
  return { read, applyMember, apply, close, authorisation, logs };
}

async function joinedReader(role: typeof MemberRole.Admin | typeof MemberRole.Member, recent = true)
{
  if (recent) {
    setAcceptanceTime(new Date());
  }
  const tomorrow = new Date(clock.getTime() + 86_400_000);
  await invite({ role, invitedIdentity: undefined, expiresAt: tomorrow.toISOString() });
  const signedIn = currentTestSession();
  const joined = await accept(input, signedIn);
  const joinStatus = expect(joined.statusCode, joined.body);
  joinStatus.toBe(200);
  const joinReply = expect(joined.json());
  joinReply.toMatchObject({ status: MemberReply.Joined });
  return memberReader(signedIn);
}

async function readsAsNewAdmin(membersProjected: boolean)
{
  const reader = await joinedReader(MemberRole.Admin);
  try {
    if (membersProjected) {
      await runner.run(members);
    }
    const applying = await reader.read('/api/members');
    const applyingStatus = expect(applying.statusCode);
    applyingStatus.toBe(425);
    const applyingReply = expect(applying.json());
    applyingReply.toEqual({ status: MemberReply.AccessApplying });

    await reader.applyMember();
    const accepted = await reader.read('/api/members');
    const acceptedStatus = expect(accepted.statusCode);
    acceptedStatus.toBe(200);
    const directory = memberDirectorySchema.parse(accepted.json());
    const invitePermission = expect(directory.permissions.invite);
    invitePermission.toBe(true);
    const adminRow = { memberId: 'alice', role: MemberRole.Admin };
    const rows = expect(directory.rows);
    rows.toContainEqual(expect.objectContaining(adminRow));
  } finally {
    await reader.close();
  }
}
async function limitsNewMemberToHeader()
{
  const reader = await joinedReader(MemberRole.Member);
  try {
    const header = '/api/members/alice';
    const applying = await reader.read(header);
    const applyingStatus = expect(applying.statusCode);
    applyingStatus.toBe(425);
    const applyingReply = expect(applying.json());
    applyingReply.toEqual({ status: MemberReply.AccessApplying });
    const otherHeader = await reader.read('/api/members/admin');
    const alternateStatus = expect(otherHeader.statusCode);
    alternateStatus.toBe(425);
    const alternateReply = expect(otherHeader.json());
    alternateReply.toEqual({ status: MemberReply.AccessApplying });
    const directory = await reader.read('/api/members');
    const directoryStatus = expect(directory.statusCode);
    directoryStatus.toBe(403);

    await reader.applyMember();
    const accepted = await reader.read(header);
    const acceptedStatus = expect(accepted.statusCode);
    acceptedStatus.toBe(200);
    const acceptedReply = expect(accepted.json());
    acceptedReply.toEqual({ memberId: 'alice', displayName: 'Alice', role: MemberRole.Member,
      permissions: { changeRole: false, remove: false, manageOwnership: false } });
    const refused = await reader.read('/api/members');
    const refusedStatus = expect(refused.statusCode);
    refusedStatus.toBe(403);
    const refusedReply = expect(refused.json());
    refusedReply.toEqual({ status: MemberReply.Refused });
  } finally {
    await reader.close();
  }
}

async function saveMemberEvent(memberId: string, type: string, data: EventPayload)
{
  const subject = `member-${memberId}`;
  const saved = { ...event(randomUUID(), subject, type), silo: 'acme',
    time: clock.toISOString(), principal: { kind: PrincipalKind.Human, id: session.sub }, data };
  const expectedSequence = await nats.store.head(subject);
  const append = await nats.store.append({ event: saved, expectedSequence });
  const appendStatus = expect(append.status);
  appendStatus.toBe(MemberReply.Appended);
  return saved;
}

async function refusesAmbiguousMembership(partialTable: boolean)
{
  setAcceptanceTime(new Date());
  const expiresAt = new Date(clock.getTime() + 86_400_000).toISOString();
  await invite({ expiresAt });
  const signedIn = currentTestSession();
  const join = await accept(input, signedIn);
  const joinStatus = expect(join.statusCode, join.body);
  joinStatus.toBe(200);
  const reader = await memberReader(signedIn);
  try {
    await reader.applyMember();
    const duplicate = { memberId: 'duplicate', email: session.email, displayName: 'Duplicate',
      role: MemberRole.Admin, invitationId: 'duplicate-invite',
      identity: { issuer: config.issuerUrl, sub: session.sub } };
    const saved = await saveMemberEvent('duplicate', MemberRecord.Joined, duplicate);
    await reader.apply(saved);
    if (!partialTable) {
      await runner.run(members);
    }
    const refused = await reader.read('/api/members');
    const refusedStatus = expect(refused.statusCode);
    refusedStatus.toBe(403);
    const refusedReply = expect(refused.json());
    refusedReply.toEqual({ status: MemberReply.Refused });
  } finally {
    await reader.close();
  }
}

async function readsAsReturningAdmin()
{
  const reader = await joinedReader(MemberRole.Admin);
  try {
    await reader.applyMember();
    const removal = { memberId: 'alice', removedBy: 'admin' };
    await saveMemberEvent('alice', MemberRecord.Removed, removal);
    const returning = { ...input, memberId: 'returning', invitationId: 'invite-returning',
      commandId: 'join-returning' };
    const expiresAt = new Date(clock.getTime() + 86_400_000).toISOString();
    const { data } = invitation({ memberId: returning.memberId, invitationId: returning.invitationId,
      invitedIdentity: undefined, expiresAt });
    await saveMemberEvent('returning', MemberRecord.Invited, data);
    const signedIn = currentTestSession();
    const joined = await accept(returning, signedIn);
    const joinStatus = expect(joined.statusCode, joined.body);
    joinStatus.toBe(200);
    const applying = await reader.read('/api/members');
    const applyingStatus = expect(applying.statusCode);
    applyingStatus.toBe(425);
    const applyingReply = expect(applying.json());
    applyingReply.toEqual({ status: MemberReply.AccessApplying });

    await reader.applyMember('returning');
    const response = await reader.read('/api/members');
    const responseStatus = expect(response.statusCode);
    responseStatus.toBe(200);
    const directory = memberDirectorySchema.parse(response.json());
    const memberIds = directory.rows.map(directoryMemberId);
    const returningMember = expect(memberIds);
    returningMember.toContain('returning');
    const otherMember = expect(memberIds);
    otherMember.not.toContain('alice');
    const invitePermission = expect(directory.permissions.invite);
    invitePermission.toBe(true);
  } finally {
    await reader.close();
  }
}

function directoryMemberId(row: ReturnType<typeof memberDirectorySchema.parse>['rows'][number])
{
  return row.memberId;
}

async function refusesPastReceipt()
{
  const reader = await joinedReader(MemberRole.Admin, false);
  try {
    await runner.run(members);
    const refused = await reader.read('/api/members');
    const refusedStatus = expect(refused.statusCode);
    refusedStatus.toBe(403);
    const refusedReply = expect(refused.json());
    refusedReply.toEqual({ status: MemberReply.Refused });
  } finally {
    await reader.close();
  }
}

async function refusesBacklog()
{
  const subject = 'member-other';
  const example = event('other-invitation', subject, MemberRecord.Invited);
  const unrelated = { ...example, silo: 'acme' };
  const readHead = nats.store.head.bind(nats.store);
  const readEvents = nats.store.readStream.bind(nats.store);
  async function head(filter?: string, deadline?: number)
  {
    if (filter === memberStreams) {
      return 10_002;
    }
    return readHead(filter, deadline);
  }
  async function* readStream(filter: string, from = 1, deadline?: number)
  {
    if (filter === memberStreams) {
      for (let sequence = from; sequence <= 10_002; sequence += 1) {
        yield { event: unrelated, sequence };
      }
      return;
    }
    yield* readEvents(filter, from, deadline);
  }
  const headSpy = vi.spyOn(nats.store, 'head');
  headSpy.mockImplementation(head);
  const readStreamSpy = vi.spyOn(nats.store, 'readStream');
  readStreamSpy.mockImplementation(readStream);
  const reader = await memberReader();
  try {
    const refused = await reader.read('/api/members');
    const refusedStatus = expect(refused.statusCode);
    refusedStatus.toBe(403);
    const refusedReply = expect(refused.json());
    refusedReply.toEqual({ status: MemberReply.Refused });
  } finally {
    await reader.close();
  }
}

const firstOwnerId = 'bootstrap-owner';

async function saveFirstOwner()
{
  setAcceptanceTime(new Date());
  const data = { memberId: firstOwnerId, displayName: 'New owner', email: session.email,
    role: MemberRole.Owner, identity: { issuer: config.issuerUrl, sub: session.sub } };
  await saveMemberEvent(firstOwnerId, 'silo.owner_bootstrapped', data);
}

async function readsAsNewOwner()
{
  await saveFirstOwner();
  const reader = await memberReader();
  try {
    const applying = await reader.read('/api/members');
    const applyingStatus = expect(applying.statusCode);
    applyingStatus.toBe(425);
    const applyingReply = expect(applying.json());
    applyingReply.toEqual({ status: MemberReply.AccessApplying });
    await runner.run(members);
    const waitingForPermission = await reader.read('/api/members');
    const permissionStatus = expect(waitingForPermission.statusCode);
    permissionStatus.toBe(425);
    const permissionReply = expect(waitingForPermission.json());
    permissionReply.toEqual({ status: MemberReply.AccessApplying });
    const ownership = await saveOwnershipSeed([firstOwnerId]);
    await reader.applyMember(firstOwnerId);
    const waitingForOwnership = await reader.read('/api/members');
    const ownershipStatus = expect(waitingForOwnership.statusCode);
    ownershipStatus.toBe(425);
    const ownershipReply = expect(waitingForOwnership.json());
    ownershipReply.toEqual({ status: MemberReply.AccessApplying });
    await reader.apply(ownership);
    const accepted = await reader.read('/api/members');
    const acceptedStatus = expect(accepted.statusCode);
    acceptedStatus.toBe(200);
    const directory = memberDirectorySchema.parse(accepted.json());
    const invitePermission = expect(directory.permissions.invite);
    invitePermission.toBe(true);
  } finally {
    await reader.close();
  }
}

async function waitsForOwnershipSavedDuringRead()
{
  vi.stubEnv('LOG_LEVEL', 'error');
  await saveFirstOwner();
  const reader = await memberReader();
  try {
    await reader.applyMember(firstOwnerId);
    const readEvents = nats.store.readStream.bind(nats.store);
    let ownership: Awaited<ReturnType<typeof saveOwnershipSeed>> | undefined;
    let saving = false;

    async function* readStream(filter: string, from?: number, deadline?: number)
    {
      yield* readEvents(filter, from, deadline);
      if (filter === ownershipStream && !saving) {
        // Save ownership after this read has seen the empty stream.
        saving = true;
        ownership = await saveOwnershipSeed([firstOwnerId]);
      }
    }

    const readStreamSpy = vi.spyOn(nats.store, 'readStream');
    readStreamSpy.mockImplementation(readStream);
    const applying = await reader.read('/api/members');
    const applyingStatus = expect(applying.statusCode, reader.logs.join(''));
    applyingStatus.toBe(425);
    const applyingReply = expect(applying.json());
    applyingReply.toEqual({ status: MemberReply.AccessApplying });
    if (!ownership)
      throw new Error('Expected the ownership worker to save the seed');
    await reader.apply(ownership);

    const ready = await reader.read('/api/members');
    const readyStatus = expect(ready.statusCode);
    readyStatus.toBe(200);
    const directory = memberDirectorySchema.parse(ready.json());
    const invitePermission = expect(directory.permissions.invite);
    invitePermission.toBe(true);
  } finally {
    await reader.close();
  }
}

const GuardCase = {
  Issuer: 'issuer',
  Subject: 'subject',
  Pending: 'pending',
  Legacy: 'legacy',
  Superseded: 'superseded',
  Removed: 'removed',
  WrongStream: 'wrong stream',
} as const;
type GuardCase = typeof GuardCase[keyof typeof GuardCase];
const guardCases = Object.values(GuardCase);

async function saveReadGuardCase(guard: GuardCase)
{
  const identity = { issuer: config.issuerUrl, sub: session.sub };
  if (guard === GuardCase.Issuer) {
    identity.issuer = 'https://other.example.test';
  }
  if (guard === GuardCase.Subject) {
    identity.sub = 'idp-other';
  }
  if (guard === GuardCase.Pending) {
    const expiresAt = new Date(clock.getTime() + 86_400_000).toISOString();
    await invite({ expiresAt });
    return;
  }
  const data = { memberId: 'alice', displayName: 'Alice', email: session.email, role: MemberRole.Admin,
    identity, invitationId: guard === GuardCase.Legacy ? undefined : input.invitationId };
  const saved = await saveMemberEvent('alice', MemberRecord.Joined, data);
  if (guard === GuardCase.Superseded) {
    const change = { memberId: 'alice', previousRole: MemberRole.Admin, newRole: MemberRole.Admin,
      changedBy: 'admin' };
    await saveMemberEvent('alice', MemberRecord.RoleChanged, change);
  }
  if (guard === GuardCase.Removed) {
    const removal = { memberId: 'alice', removedBy: 'admin' };
    await saveMemberEvent('alice', MemberRecord.Removed, removal);
  }
  return saved;
}

async function refusesUnconfirmedJoin(guard: GuardCase)
{
  setAcceptanceTime(new Date());
  const saved = await saveReadGuardCase(guard);
  const readEvents = nats.store.readStream.bind(nats.store);
  async function* readStream(filter: string, from?: number, deadline?: number)
  {
    for await (const row of readEvents(filter, from, deadline)) {
      if (guard === GuardCase.WrongStream && filter === targetStream
        && row.event.id === saved?.id) {
        const wrongSubject = { ...row.event, subject: 'member-other' };
        yield { ...row, event: wrongSubject };
      } else {
        yield row;
      }
    }
  }
  const readStreamSpy = vi.spyOn(nats.store, 'readStream');
  readStreamSpy.mockImplementation(readStream);
  const reader = await memberReader();
  try {
    const refused = await reader.read('/api/members');
    const expected = guard === GuardCase.WrongStream ? 503 : 403;
    const body = { status: guard === GuardCase.WrongStream ? MemberReply.Unavailable : MemberReply.Refused };
    const refusedStatus = expect(refused.statusCode);
    refusedStatus.toBe(expected);
    const refusedReply = expect(refused.json());
    refusedReply.toEqual(body);
  } finally {
    await reader.close();
  }
}

async function refusesMissingProjectedJoin()
{
  setAcceptanceTime(new Date());
  const expiresAt = new Date(clock.getTime() + 86_400_000).toISOString();
  await invite({ expiresAt });
  await runner.run(members);
  const joined = await accept(input, currentTestSession());
  const joinStatus = expect(joined.statusCode, joined.body);
  joinStatus.toBe(200);
  const sequence = await nats.store.head('member-alice');
  // Simulate a broken rebuild that advanced past the join but left only the invitation.
  const update = "UPDATE projection_checkpoints SET sequence = $1 WHERE name = 'members'";
  await dbs.queue.query(update, [sequence]);
  const reader = await memberReader();
  try {
    const refused = await reader.read('/api/members');
    const refusedStatus = expect(refused.statusCode);
    refusedStatus.toBe(403);
    const refusedReply = expect(refused.json());
    refusedReply.toEqual({ status: MemberReply.Refused });
  } finally {
    await reader.close();
  }
}

async function checksReceiptOutage()
{
  vi.stubEnv('LOG_LEVEL', 'error');
  const reader = await joinedReader(MemberRole.Admin);
  try {
    await runner.run(members);
    const unavailable = receiptUnavailable();
    const unavailableSpy = vi.spyOn(reader.authorisation, 'checkApplied');
    unavailableSpy.mockResolvedValueOnce(unavailable);
    const response = await reader.read('/api/members');
    expectReceiptOutage(response, reader.logs);
  } finally {
    await reader.close();
  }
}

const privateReceiptDetail = 'private fixture contact details';

function receiptUnavailable()
{
  const cause = Object.assign(new Error(privateReceiptDetail), { code: 'ECONNREFUSED' });
  const error = new Error('Authorisation check unavailable', { cause });
  return { allowed: false as const, status: MemberReply.Unavailable, error };
}

function expectReceiptOutage(response: Awaited<ReturnType<FastifyInstance['inject']>>,
  lines: string[])
{
  const responseStatus = expect(response.statusCode);
  responseStatus.toBe(503);
  const responseBody = expect(response.json());
  responseBody.toEqual({ status: MemberReply.Unavailable });
  const logs = lines.join('');
  const reasonLogged = expect(logs);
  reasonLogged.toContain('"reason":"iam_unavailable"');
  const dependencyLogged = expect(logs);
  dependencyLogged.toContain('"dependencyCode":"ECONNREFUSED"');
  const privateValue = expect(logs);
  privateValue.not.toContain(privateReceiptDetail);
}

async function checksFirstOwnerReceiptOutage()
{
  vi.stubEnv('LOG_LEVEL', 'error');
  await saveFirstOwner();
  const ownership = await saveOwnershipSeed([firstOwnerId]);
  const reader = await memberReader();
  try {
    await reader.applyMember(firstOwnerId);
    const checkReceipt = reader.authorisation.checkApplied;

    async function checkApplied(eventId: string)
    {
      if (eventId === ownership.id) {
        return receiptUnavailable();
      }
      return checkReceipt(eventId);
    }

    const checkAppliedSpy = vi.spyOn(reader.authorisation, 'checkApplied');
    checkAppliedSpy.mockImplementation(checkApplied);
    const response = await reader.read('/api/members');
    expectReceiptOutage(response, reader.logs);
  } finally {
    await reader.close();
  }
}

async function saveOwnershipSeed(ownerIds: string[])
{
  const raw = event('ownership-seed-acme', 'ownership-acme', MemberRecord.Seeded);
  const data = { ownerIds };
  const saved = { ...raw, silo: 'acme', data };
  const command = { event: saved, expectedSequence: 0 };
  const result = await nats.store.append(command);
  const appendStatus = expect(result.status);
  appendStatus.toBe(MemberReply.Appended);
  return saved;
}

async function checksIndependentOwnershipReceipt()
{
  const reader = await joinedReader(MemberRole.Admin);
  try {
    await runner.run(members);
    await saveOwnershipSeed(['admin']);
    const applying = await reader.read('/api/members');
    const applyingStatus = expect(applying.statusCode);
    applyingStatus.toBe(425);
    const applyingReply = expect(applying.json());
    applyingReply.toEqual({ status: MemberReply.AccessApplying });
    await reader.applyMember();
    const directory = await reader.read('/api/members');
    const directoryStatus = expect(directory.statusCode);
    directoryStatus.toBe(503);
    const directoryReply = expect(directory.json());
    directoryReply.toEqual({ status: MemberReply.Unavailable });
  } finally {
    await reader.close();
  }
}

async function checksNonSeedOwnershipAfterFirstClaim()
{
  await saveFirstOwner();
  const otherOwner = { memberId: 'another-owner', displayName: 'Other owner',
    email: 'other-owner@example.test', role: MemberRole.Owner };
  await saveMemberEvent('another-owner', MemberRecord.Joined, otherOwner);
  const seed = await saveOwnershipSeed([firstOwnerId, 'another-owner']);
  const reader = await memberReader();
  try {
    await reader.applyMember(firstOwnerId);
    await reader.applyMember('another-owner');
    await reader.apply(seed);
    const raw = event('later-ownership', 'ownership-acme', MemberRecord.SteppedDown);
    const data = { memberId: firstOwnerId };
    const saved = { ...raw, silo: 'acme', data };
    const expectedSequence = await nats.store.head('ownership-acme');
    const command = { event: saved, expectedSequence };
    const appended = await nats.store.append(command);
    const appendStatus = expect(appended.status);
    appendStatus.toBe(MemberReply.Appended);

    const response = await reader.read('/api/members');
    const responseStatus = expect(response.statusCode);
    responseStatus.toBe(503);
    const responseBody = expect(response.json());
    responseBody.toEqual({ status: MemberReply.Unavailable });
    await reader.apply(saved);
    const ready = await reader.read('/api/members');
    const readyStatus = expect(ready.statusCode);
    readyStatus.toBe(200);
  } finally {
    await reader.close();
  }
}

async function readsAdmissionReceiptOnce()
{
  await saveFirstOwner();
  const seed = await saveOwnershipSeed([firstOwnerId]);
  const reader = await memberReader();
  try {
    await reader.applyMember(firstOwnerId);
    await reader.apply(seed);
    const claims = await history(firstOwnerId);
    const claimId = claims[0]!.event.id;
    const receiptOptions = { authorisation: reader.authorisation, eventId: claimId };
    const admissionReceipts = failOnRepeatedReceiptRead(receiptOptions);
    const response = await reader.read('/api/members');
    const responseStatus = expect(response.statusCode);
    responseStatus.toBe(200);
    const receiptCount = expect(admissionReceipts.count());
    receiptCount.toBe(1);
    const directory = memberDirectorySchema.parse(response.json());
    const invitePermission = expect(directory.permissions.invite);
    invitePermission.toBe(true);
  } finally {
    await reader.close();
  }
}

async function checksLivePermissionAfterJoinReceipt()
{
  const reader = await joinedReader(MemberRole.Admin);
  try {
    await reader.applyMember();
    const denied = { status: permissionChecked, allowed: false } as const;
    const deniedSpy = vi.spyOn(reader.authorisation, 'check');
    deniedSpy.mockResolvedValueOnce(denied);
    const refused = await reader.read('/api/members');
    const refusedStatus = expect(refused.statusCode);
    refusedStatus.toBe(403);
    const refusedReply = expect(refused.json());
    refusedReply.toEqual({ status: MemberReply.Refused });
  } finally {
    await reader.close();
  }
}

function firstMemberReads()
{
  beforeAll(startPermissions, 120_000);
  afterAll(stopPermissions);
  it.each([true, false])('lets a newly joined admin read People (members projected: %s)',
    readsAsNewAdmin);
  it('gives a newly joined member their header and refuses the directory', limitsNewMemberToHeader);
  it.each([true, false])('refuses two active memberships (partial member table: %s)',
    refusesAmbiguousMembership);
  it('finds a returning admin while the table still shows their removed ID', readsAsReturningAdmin);
  it('refuses an established admin whose permission and old join receipt are absent',
    refusesPastReceipt);
  it('refuses an unconfirmed account when outstanding membership events exceed the read limit',
    refusesBacklog);
  it.each(guardCases)('does not ask the caller to wait for a %s join', refusesUnconfirmedJoin);
  it('does not wait for a join at a checkpoint that already includes it',
    refusesMissingProjectedJoin);
  it('logs a safe cause and returns 503 when the join receipt cannot be checked', checksReceiptOutage);
  it('checks a separate ownership receipt after confirming the join receipt',
    checksIndependentOwnershipReceipt);
  it('checks live permission even after the join receipt is present', checksLivePermissionAfterJoinReceipt);
  it('does not treat a later ownership change as first-owner setup',
    checksNonSeedOwnershipAfterFirstClaim);
  it('reads the admission receipt once even if a second read would fail', readsAdmissionReceiptOnce);
  it('lets the first owner wait for their saved claim and then open People', readsAsNewOwner);
  it('lets the first owner wait when ownership is saved during the read',
    waitsForOwnershipSavedDuringRead);
  it('logs a safe cause and returns 503 when the first owner’s ownership receipt is unavailable',
    checksFirstOwnerReceiptOutage);
}
describe('first member reads after accepting an invitation', firstMemberReads);
