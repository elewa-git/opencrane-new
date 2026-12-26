/** @file Check how invitation records are rebuilt, redacted and shown to authorised members. */
import { randomUUID } from 'node:crypto';
import { expect, it, vi } from 'vitest';

import { encodeSession } from '@opencrane/auth/session';
import { memberAuthorisation } from '@opencrane/authz/members';
import { history } from '@opencrane/event-store/event-history';
import { event } from '@opencrane/event-store/testing';
import { PrincipalKind } from '@opencrane/events-envelope';
import { MemberRole } from '@opencrane/events-people-membership';
import { createLogger } from '@opencrane/observability';
import { refusalDigest } from '@opencrane/people/refusals';
import type { joinInputSchema } from '@opencrane/people/join';
import type { Query } from '@opencrane/projections/db';
import { groups } from '@opencrane/projections/groups';
import { pgDb } from '@opencrane/projections/postgres';
import { ProjectionRunner } from '@opencrane/projections/runner';
import { auditTrail } from '@opencrane/projections/audit';
import { rebuildAuditProjection } from '@opencrane/projections/audit-rebuild';
import { messageJsonSchema } from '@opencrane/protocol-json';
import { auditResponseSchema } from '@opencrane/protocol-record-history';
import type { AuditRecord } from '@opencrane/protocol-record-history/types';

import { buildServer } from '../../../../src/server.ts';
import { MemberRecord, MemberReply, MemberRefusal } from '../../wire/membership.ts';
import {
  request,
  input,
  memberId,
  nats,
  email,
  setInvitationTime,
  records,
  changeRead,
  clock,
  appendAndProject,
  config,
  app,
  dbs,
  binding,
  useInvitationServer,
  server,
  invalidBodies,
  acceptInvitation,
  prepareAcceptanceProjection,
  resolveMember,
  expireMemberCounts,
} from './invitation-server.ts';

const RequestOperation = { Invite: 'invite', Join: 'join' } as const;
const privateLabel = 'Private name';
const safeMessage = 'Request refused';
const administrator = 'admin';
const AuditFailure = {
  Session: 'no_session',
  Member: 'member',
  Foreign: 'foreign',
  Service: 'unavailable',
  Invalid: 'invalid_request',
} as const;
const differentAccount = 'another-account';
const organisationId = 'org-acme';
const historyUrl = '/api/org/history';
const auditPath = 'audit';
const legacyPath = 'legacy';
const Failure = { Denied: 'denied', Unavailable: 'unavailable' } as const;
const AccessGuard = {
  Session: 'session',
  Organisation: 'organisation',
  Silo: 'silo binding',
  Caller: 'caller presence',
  Manager: 'manager role',
  Applied: 'active membership in IAM',
} as const;
const beforeHistoryRead: readonly string[] = [
  AccessGuard.Session, AccessGuard.Organisation, AccessGuard.Silo,
];

async function boundsRefusalsPerDay()
{
  const attempts: ReturnType<typeof request>[] = [];
  for (let index = 0; index < 12; index += 1) {
    const attempt = { ...input, commandId: `refused-command-${index}` };
    attempts.push(request('POST', attempt, 'member'));
  }
  const responses = await Promise.all(attempts);
  for (const response of responses) {
    const refusedStatus = expect(response.statusCode);
    refusedStatus.toBe(403);
    const refusal = expect(response.json());
    refusal.toEqual({
      status: MemberReply.Refused, reason: MemberRefusal.AccessRefused, recorded: true,
    });
  }
  const subject = `memberaudit-${memberId}`;
  const firstDay = await history(nats.store, subject, 'acme');
  const firstDayCount = expect(firstDay);
  firstDayCount.toHaveLength(1);
  const refusalEvent = expect(firstDay[0]?.event);
  refusalEvent.toMatchObject({ type: MemberRecord.Refused,
    principal: { kind: PrincipalKind.Human, id: 'member' }, data: {
      memberId, operation: RequestOperation.Invite, reason: MemberRefusal.AccessRefused,
    } });
  const exposedEmail = expect(JSON.stringify(firstDay));
  exposedEmail.not.toContain(email);
  setInvitationTime(new Date('2026-10-02T12:00:00Z'));
  const repeatedStatus = expect((await request('POST', input, 'member')).statusCode);
  repeatedStatus.toBe(403);
  const refusalCount = expect(await history(nats.store, subject, 'acme'));
  refusalCount.toHaveLength(2);
  const invitationRecords = expect(await records());
  invitationRecords.toEqual([]);
}
it('keeps at most one safe refusal per person, target, operation, reason and UTC day',
  boundsRefusalsPerDay);
async function readsOriginalChange()
{
  const missingCommand = expect((await changeRead()).statusCode);
  missingCommand.toBe(404);
  const createdResponse = await request('POST');
  const created = createdResponse.json<{ invitationId: string; sequence: number }>();
  const response = await changeRead();
  const successfulStatus = expect(response.statusCode);
  successfulStatus.toBe(200);
  const savedReceipt = expect(response.json());
  savedReceipt.toMatchObject({ status: MemberReply.Recorded, commandId: input.commandId,
    type: MemberRecord.Invited, sequence: created.sequence, recordedAt: clock.toISOString(),
    result: { memberId, invitationId: created.invitationId, email,
      link: `https://app.example.test/join/${memberId}/${created.invitationId}`,
      delivery: 'link_only', role: MemberRole.Member, personalAssistant: 'none' },
    projection: { content: 'applying', iam: 'not_required' } });
  const otherCreator = expect((await changeRead('owner')).statusCode);
  otherCreator.toBe(404);
  const foreignOrganisation = expect((await changeRead('admin', 'other-org')).statusCode);
  foreignOrganisation.toBe(403);
  const demotion = { memberId: 'admin', previousRole: MemberRole.Admin, newRole: MemberRole.Member,
    changedBy: 'owner' };
  await appendAndProject({
    subject: 'member-admin', type: MemberRecord.RoleChanged, data: demotion, apply: true,
  });
  const minimalResponse = await changeRead();
  const minimal = messageJsonSchema.parse(minimalResponse.json());
  const safeReceipt = expect(minimal);
  safeReceipt.toMatchObject({ status: MemberReply.Recorded, sequence: created.sequence });
  const exposedResult = expect(minimal);
  exposedResult.not.toHaveProperty('result');
  await appendAndProject({
    subject: 'member-admin', type: MemberRecord.Removed,
    data: { memberId: 'admin', removedBy: 'owner' }, apply: true,
  });
  const removedCreator = expect((await changeRead()).statusCode);
  removedCreator.toBe(403);
  const commandCount = expect(await records());
  commandCount.toHaveLength(1);
}
it('reads the original actor and command from events and limits receipts after demotion',
  readsOriginalChange);

async function keepsRefusalWhenAuditFails()
{
  function unavailableAudit()
  {
    const result = { status: MemberReply.Unavailable,
      cause: new Error('Private upstream diagnostic') };
    return Promise.resolve(result);
  }
  const unavailableAuditSpy = vi.spyOn(nats.store, 'append');
  unavailableAuditSpy.mockImplementation(unavailableAudit);
  const response = await request('POST', input, 'member');
  const refusalStatus = expect(response.statusCode);
  refusalStatus.toBe(403);
  const refusalReason = expect(response.json());
  refusalReason.toEqual({ status: MemberReply.Refused, reason: MemberRefusal.AccessRefused, recorded: false });
  const recordedRequests = expect(await history(nats.store, `memberaudit-${memberId}`, 'acme'));
  recordedRequests.toEqual([]);
  const replayStatus = expect(await records());
  replayStatus.toEqual([]);
}
it('returns the real business refusal when its audit append fails', keepsRefusalWhenAuditFails);

async function recordsWrongAccount()
{
  const invitationResponse = await request('POST');
  const created = invitationResponse.json<{ invitationId: string }>();
  const session = { sub: 'another-account', orgId: 'org-acme', roles: [],
    email: 'private-address@example.test', emailVerified: true,
    authTime: clock.getTime() / 1000, exp: 2000000000 };
  const headers = { origin: 'https://app.example.test',
    cookie: `${config.cookieName}=${encodeSession(config, session)}` };
  const payload = { memberId, invitationId: created.invitationId,
    commandId: 'wrong-account-join', displayName: 'Private name' };
  const options = { method: 'POST' as const, url: '/members/join', headers, payload };
  const response = await app.inject(options);
  const rejectedStatus = expect(response.statusCode);
  rejectedStatus.toBe(409);
  const wrongIdentity = expect(response.json());
  wrongIdentity.toEqual({ status: MemberReply.Refused, reason: MemberRefusal.WrongIdentity, recorded: true });
  const refusals = await history(nats.store, `memberaudit-${memberId}`, 'acme');
  const refusalCount = expect(refusals);
  refusalCount.toHaveLength(1);
  const storedRefusal = expect(refusals[0]?.event.data);
  storedRefusal.toMatchObject({ invitationId: created.invitationId,
    operation: RequestOperation.Join, reason: MemberRefusal.WrongIdentity });
  const safeRecord = JSON.stringify(refusals);
  const exposedName = expect(safeRecord);
  exposedName.not.toContain('private-address');
  const exposedAccount = expect(safeRecord);
  exposedAccount.not.toContain('Private name');
  const exposedAddress = expect(safeRecord);
  exposedAddress.not.toContain('another-account');
  setInvitationTime(new Date('2026-10-08T12:00:00Z'));
  const expiredResponse = await app.inject(options);
  const expiredRefusal = expect(expiredResponse.json());
  expiredRefusal.toEqual(response.json());
  const unchangedCount = expect(await records());
  unchangedCount.toHaveLength(1);
}
it('records a wrong-account annotation without the other account details or a join',
  recordsWrongAccount);

function organisationHistory(sub = administrator, orgId = organisationId, url = historyUrl)
{
  const session = { sub, orgId, roles: [MemberRole.Owner], authTime: 1790856000, exp: 2000000000 };
  const headers = { cookie: `${config.cookieName}=${encodeSession(config, session)}` };
  const options = { method: 'GET' as const, url, headers };
  return app.inject(options);
}
async function rebuildsSafeInvitationHistory()
{
  const invitationResponse = await request('POST');
  const created = invitationResponse.json<{ invitationId: string }>();
  await request('POST', input, 'member');
  const db = pgDb(dbs.queue);
  const logger = createLogger('invitation-audit-test');
  const runner = new ProjectionRunner(db, nats.reader, logger);
  await runner.initialise(auditTrail);
  await runner.rebuild(auditTrail);
  const before = await organisationHistory();
  const historyStatus = expect(before.statusCode);
  historyStatus.toBe(200);
  const records = auditResponseSchema.parse(before.json());
  const summaries: AuditRecord[] = [];
  for (const row of records.rows) summaries.push(...row.records);
  const recordedSummaries = expect(summaries);
  recordedSummaries.toEqual(expect.arrayContaining([
    expect.objectContaining({ type: MemberRecord.Invited, memberId,
      invitationId: created.invitationId, role: MemberRole.Member, recordedAt: clock.toISOString() }),
    expect.objectContaining({ type: MemberRecord.Refused, memberId,
      operation: RequestOperation.Invite, reason: safeMessage, recordedAt: clock.toISOString() }),
  ]));
  const exposedName = expect(before.body);
  exposedName.not.toContain(email);
  const rebuiltHistory = expect((await organisationHistory('member')).statusCode);
  rebuiltHistory.toBe(403);
  const historyCount = expect((await organisationHistory('admin', 'other-org')).statusCode);
  historyCount.toBe(403);
  await rebuildAuditProjection(db, nats.store, logger, { verify: true });
  const rebuilt = await organisationHistory();
  const savedStatus = expect(rebuilt.json());
  savedStatus.toEqual(before.json());
}
it('returns safe invitation and refusal history and rebuilds the same authorised read',
  rebuildsSafeInvitationHistory);

async function savedInvitationWinsOverRefusal()
{
  await request('POST', input, 'member');
  const refused = await changeRead('member');
  const refusalReason = expect(refused.json());
  refusalReason.toMatchObject({ status: MemberReply.Refused, reason: MemberRefusal.AccessRefused });
  const promotion = { memberId: 'member', previousRole: MemberRole.Member, newRole: MemberRole.Admin,
    changedBy: 'owner' };
  await appendAndProject({
    subject: 'member-member', type: MemberRecord.RoleChanged, data: promotion, apply: true,
  });
  const repeatedStatus = expect((await request('POST', input, 'member')).statusCode);
  repeatedStatus.toBe(200);
  const statusResponse = await changeRead('member');
  const changeStatus = expect(statusResponse.json());
  changeStatus.toMatchObject({ status: MemberReply.Recorded,
    commandId: input.commandId, type: MemberRecord.Invited });
  const savedCount = expect(await history(nats.store, `memberaudit-${memberId}`, 'acme'));
  savedCount.toHaveLength(1);
  const untouchedHistory = expect(await records());
  untouchedHistory.toHaveLength(1);
}
it('prefers a saved invitation over earlier refusal evidence for the same command',
  savedInvitationWinsOverRefusal);

async function refusesAnotherCreatorsReceipt()
{
  const created = await request('POST');
  const createdStatus = expect(created.statusCode);
  createdStatus.toBe(200);
  const appendSpy = vi.spyOn(nats.store, 'append');
  const legacy = await request('GET', undefined, 'owner');
  const full = await changeRead('owner');
  const legacyStatus = expect(legacy.statusCode);
  legacyStatus.toBe(404);
  const legacyResult = expect(legacy.json());
  legacyResult.toEqual({ status: MemberReply.NotFound });
  const fullStatus = expect(full.statusCode);
  fullStatus.toBe(404);
  const fullResult = expect(full.json());
  fullResult.toEqual({ status: MemberReply.NotFound, commandId: input.commandId });
  const listResponse = await request('GET');
  const otherCreator = expect(listResponse.json());
  otherCreator.toEqual(created.json());
  const requestStatus = expect((await changeRead()).statusCode);
  requestStatus.toBe(200);
  const attemptedWrites = expect(appendSpy);
  attemptedWrites.not.toHaveBeenCalled();
}
it('returns no original command receipt to another current admin on either route',
  refusesAnotherCreatorsReceipt);

async function refusesNonHumanCreator(kind: typeof PrincipalKind.Agent | typeof PrincipalKind.System)
{
  const historyStatus = expect((await request('POST')).statusCode);
  historyStatus.toBe(200);
  const read = nats.store.readStream.bind(nats.store);
  async function* changePrincipal(...args: Parameters<typeof read>)
  {
    for await (const row of read(...args)) {
      if (args[0] === `member-${memberId}`) {
        const principal = { kind, id: 'admin' };
        const event = { ...row.event, principal };
        yield { ...row, event };
      } else {
        yield row;
      }
    }
  }
  const changePrincipalSpy = vi.spyOn(nats.store, 'readStream');
  changePrincipalSpy.mockImplementation(changePrincipal);
  const appendSpy = vi.spyOn(nats.store, 'append');
  const invitationStatus = expect((await request('GET')).statusCode);
  invitationStatus.toBe(404);
  const firstStatus = expect((await changeRead()).statusCode);
  firstStatus.toBe(404);
  const attemptedWrites = expect(appendSpy);
  attemptedWrites.not.toHaveBeenCalled();
}
it.each(['agent', 'system'] as const)(
  'refuses a saved invitation with a %s principal even when its id matches',
  refusesNonHumanCreator);

async function prepareAuditProjection()
{
  const db = pgDb(dbs.queue);
  const logger = createLogger('invitation-audit-test');
  const runner = new ProjectionRunner(db, nats.reader, logger);
  await runner.initialise(auditTrail);
  await runner.rebuild(auditTrail);
  return runner;
}

async function neverCachesInvitationAudit()
{
  const firstStatus = expect((await request('POST')).statusCode);
  firstStatus.toBe(200);
  const createdStatus = expect((await request('POST', input, 'member')).statusCode);
  createdStatus.toBe(403);
  await prepareAuditProjection();
  const response = await organisationHistory();
  const historyStatus = expect(response.statusCode);
  historyStatus.toBe(200);
  const exposedName = expect(response.body);
  exposedName.toContain(MemberRecord.Invited);
  const exposedEmail = expect(response.body);
  exposedEmail.toContain(MemberRecord.Refused);
  const cachePolicy = expect(response.headers['cache-control']);
  cachePolicy.toBe('no-store');
}
it('sets no-store on successful invitation and refusal audit history', neverCachesInvitationAudit);

async function neverCachesAuditError(kind: string, status: number)
{
  await prepareAuditProjection();
  let response: Awaited<ReturnType<typeof request>>;
  if (kind === AuditFailure.Session) {
    const options = { method: 'GET' as const, url: '/api/org/history' };
    response = await app.inject(options);
  } else if (kind === AuditFailure.Service) {
    binding.apiUrl = 'http://127.0.0.1:1';
    response = await organisationHistory();
  } else if (kind === AuditFailure.Invalid) {
    const session = { sub: 'admin', orgId: 'org-acme', roles: [],
      authTime: 1790856000, exp: 2000000000 };
    const headers = { cookie: `${config.cookieName}=${encodeSession(config, session)}` };
    const options = { method: 'GET' as const, url: '/api/org/history?before=bad', headers };
    response = await app.inject(options);
  } else if (kind === AuditFailure.Foreign) {
    response = await organisationHistory('admin', 'other-org');
  } else {
    response = await organisationHistory('member');
  }
  const errorStatus = expect(response.statusCode);
  errorStatus.toBe(status);
  const cachePolicy = expect(response.headers['cache-control']);
  cachePolicy.toBe('no-store');
}
it.each([
  [AuditFailure.Session, 401], [AuditFailure.Member, 403], [AuditFailure.Foreign, 403],
  [AuditFailure.Service, 503], [AuditFailure.Invalid, 400],
])('sets no-store on an audit %s response', neverCachesAuditError);

async function deniesAdminInOpenFga()
{
  // Leave the saved role unchanged to test a disagreement with the permission service.
  const data = { memberId: 'admin', previousRole: MemberRole.Admin, newRole: MemberRole.Member,
    changedBy: 'owner' };
  const record = { ...event(randomUUID(), 'member-admin', MemberRecord.RoleChanged),
    silo: 'acme', data };
  const authority = memberAuthorisation(binding);
  await authority.handler.handle(record, pgDb(dbs.queue));
}

async function refusesReadWithoutCurrentPermissions(route: string, failure: string,
  status: number)
{
  const createdStatus = expect((await request('POST')).statusCode);
  createdStatus.toBe(200);
  await prepareAuditProjection();
  if (failure === Failure.Denied) {
    await deniesAdminInOpenFga();
  } else if (failure === Failure.Unavailable) {
    binding.apiUrl = 'http://127.0.0.1:1';
  } else {
    const change = { memberId: 'admin', previousRole: MemberRole.Admin, newRole: MemberRole.Admin,
      changedBy: 'owner' };
    await appendAndProject({
      subject: 'member-admin', type: MemberRecord.RoleChanged, data: change,
    });
    const authority = memberAuthorisation(binding);
    const auditResult = expect((await authority.check('admin', 'admin')).allowed);
    auditResult.toBe(true);
  }
  const appendSpy = vi.spyOn(nats.store, 'append');
  let response: Awaited<ReturnType<typeof request>>;
  if (route === auditPath) {
    response = await organisationHistory();
  } else if (route === legacyPath) {
    response = await request('GET');
  } else {
    response = await changeRead();
  }
  const refusalStatus = expect(response.statusCode);
  refusalStatus.toBe(status);
  const cachePolicy = expect(response.headers['cache-control']);
  cachePolicy.toBe('no-store');
  const exposedName = expect(response.body);
  exposedName.not.toContain('invitationId');
  const exposedEmail = expect(response.body);
  exposedEmail.not.toContain(email);
  const attemptedWrites = expect(appendSpy);
  attemptedWrites.not.toHaveBeenCalled();
}
it.each([
  ['legacy', 'denied', 403], ['legacy', 'unavailable', 503], ['legacy', 'unapplied', 503],
  ['recovery', 'denied', 403], ['recovery', 'unavailable', 503], ['recovery', 'unapplied', 503],
  ['audit', 'denied', 403], ['audit', 'unavailable', 503], ['audit', 'unapplied', 503],
])('refuses %s reads when current OpenFGA access is %s', refusesReadWithoutCurrentPermissions);

async function refusesAuditAuthorityLossDuringRead()
{
  const historyRecords = expect((await request('POST')).statusCode);
  historyRecords.toBe(200);
  await prepareAuditProjection();
  const db = pgDb(dbs.queue);
  let removed = false;
  type ProjectionRow = Awaited<ReturnType<Query['query']>>['rows'][number];
  type QueryValues = Parameters<Query['query']>[1];
  async function query<Row extends ProjectionRow, Values extends QueryValues>(
    sql: string, parameters?: Values,
  )
  {
    const result = await db.query<Row>(sql, parameters);
    if (sql.startsWith('SELECT * FROM audit_entries') && !removed) {
      removed = true;
      const data = { memberId: 'admin', removedBy: 'owner' };
      await appendAndProject({
        subject: 'member-admin', type: MemberRecord.Removed, data,
      });
    }
    return result;
  }
  const controlledDb = { query };
  await app.close();
  useInvitationServer(server(controlledDb));
  const response = await organisationHistory();
  const wasRemoved = expect(removed);
  wasRemoved.toBe(true);
  const refusalStatus = expect(response.statusCode);
  refusalStatus.toBe(403);
  const refusalBody = expect(response.json());
  refusalBody.toEqual({ status: MemberReply.Refused });
  const privateFields = expect(response.body);
  privateFields.not.toContain(MemberRecord.Invited);
}
it('refuses organisation history when the admin is removed during the database read',
  refusesAuditAuthorityLossDuringRead);

async function readsAuditWithoutWrites()
{
  const firstInvitation = expect((await request('POST')).statusCode);
  firstInvitation.toBe(200);
  const savedRequest = expect((await request('POST', input, 'member')).statusCode);
  savedRequest.toBe(403);
  await prepareAuditProjection();
  const appendSpy = vi.spyOn(nats.store, 'append');
  const querySpy = vi.spyOn(dbs.queue, 'query');
  const recordedHistory = expect((await organisationHistory()).statusCode);
  recordedHistory.toBe(200);
  const directoryStatus = expect((await organisationHistory('member')).statusCode);
  directoryStatus.toBe(403);
  const writeAttempts = expect(appendSpy);
  writeAttempts.not.toHaveBeenCalled();
  for (const call of querySpy.mock.calls) {
    const queryText = expect(call[0]);
    queryText.toMatch(/^SELECT /u);
  }
  const originalPosition = expect(await records());
  originalPosition.toHaveLength(1);
  const refusalCount = expect(await history(nats.store, `memberaudit-${memberId}`, 'acme'));
  refusalCount.toHaveLength(1);
}
it('appends nothing and writes no projection during successful or refused audit GETs',
  readsAuditWithoutWrites);

async function limitsRefusalRecovery(actor: string, kind: typeof PrincipalKind[keyof typeof PrincipalKind],
  operation: typeof RequestOperation[keyof typeof RequestOperation])
{
  const data = { memberId, originalCommandDigest: refusalDigest(input.commandId), operation,
    inputDigest: 'a'.repeat(64), reason: MemberRefusal.AccessRefused };
  const record = { ...event(randomUUID(), `memberaudit-${memberId}`, MemberRecord.Refused),
    silo: 'acme', principal: { kind, id: actor }, data };
  const command = { event: record, expectedSequence: 0 };
  const initialStatus = expect((await nats.store.append(command)).status);
  initialStatus.toBe('appended');
  const appendSpy = vi.spyOn(nats.store, 'append');
  const response = await changeRead();
  const responseStatus = expect(response.statusCode);
  responseStatus.toBe(404);
  const refusal = expect(response.json());
  refusal.toEqual({ status: MemberReply.NotFound, commandId: input.commandId });
  const attempts = expect(appendSpy);
  attempts.not.toHaveBeenCalled();
}
it.each([
  ['owner', 'human', 'invite'], ['admin', 'agent', 'invite'],
  ['admin', 'system', 'invite'], ['admin', 'human', 'join'],
] as const)('does not recover refusal evidence for %s/%s/%s', limitsRefusalRecovery);

async function excludesInvalidInvitationRequestsFromAudit(body: typeof invalidBodies[number])
{
  const appendSpy = vi.spyOn(nats.store, 'append');
  const invalidStatus = expect((await request('POST', body)).statusCode);
  invalidStatus.toBe(400);
  const attemptedWrites = expect(appendSpy);
  attemptedWrites.not.toHaveBeenCalled();
  const savedEvents = expect(await history(nats.store, `memberaudit-${memberId}`, 'acme'));
  savedEvents.toEqual([]);
}
it.each(invalidBodies)('records no refusal audit for invalid invitation input %#',
  excludesInvalidInvitationRequestsFromAudit);

async function excludesUntrustedInvitationRequestsFromAudit(orgId: string, origin: string)
{
  const appendSpy = vi.spyOn(nats.store, 'append');
  const untrustedStatus = expect((await request('POST', input, 'admin', orgId, origin)).statusCode);
  untrustedStatus.toBe(403);
  const attemptedWrites = expect(appendSpy);
  attemptedWrites.not.toHaveBeenCalled();
  const savedEvents = expect(await history(nats.store, `memberaudit-${memberId}`, 'acme'));
  savedEvents.toEqual([]);
}
it.each([
  ['other-org', 'https://app.example.test'],
  ['org-acme', 'https://evil.example.test'], ['org-acme', 'https://app.example.test/'],
])('records no refusal audit for an untrusted invitation request (%s, %s)',
  excludesUntrustedInvitationRequestsFromAudit);

async function excludesInvalidJoinHistoryFromAudit()
{
  const invitationResponse = await request('POST');
  const created = invitationResponse.json<{ invitationId: string }>();
  const read = nats.store.readStream.bind(nats.store);
  async function* wrongSubject(...args: Parameters<typeof read>)
  {
    for await (const row of read(...args)) {
      if (args[0] === `member-${memberId}`) {
        const event = { ...row.event, subject: 'member-another-person' };
        yield { ...row, event };
      } else {
        yield row;
      }
    }
  }
  const wrongSubjectSpy = vi.spyOn(nats.store, 'readStream');
  wrongSubjectSpy.mockImplementation(wrongSubject);
  const appendSpy = vi.spyOn(nats.store, 'append');
  const payload = { memberId, invitationId: created.invitationId,
    commandId: 'invalid-history-join', displayName: 'Person' };
  const response = await acceptInvitation(payload);
  const invalidStatus = expect(response.statusCode);
  invalidStatus.toBe(409);
  const refusal = expect(response.json());
  refusal.toEqual({ status: MemberReply.Refused, reason: MemberRefusal.History });
  const attemptedWrites = expect(appendSpy);
  attemptedWrites.not.toHaveBeenCalled();
  const originalHistory = expect(await history(nats.store, `memberaudit-${memberId}`, 'acme'));
  originalHistory.toEqual([]);
}
it('records neither a join nor refusal audit for invalid invitation history',
  excludesInvalidJoinHistoryFromAudit);

function wrongAccountJoin(payload: ReturnType<typeof joinInputSchema.parse>, sub = differentAccount, orgId = organisationId)
{
  const session = { sub, orgId, roles: [], email: 'private-address@example.test',
    emailVerified: true, authTime: clock.getTime() / 1000, exp: 2000000000 };
  const headers = { origin: 'https://app.example.test', 'content-type': 'application/json',
    cookie: `${config.cookieName}=${encodeSession(config, session)}` };
  const options = { method: 'POST' as const, url: '/members/join', headers,
    payload: JSON.stringify(payload) };
  return app.inject(options);
}

async function boundsJoinRefusalsPerDay()
{
  const invitationResponse = await request('POST');
  const created = invitationResponse.json<{ invitationId: string }>();
  const attempts: ReturnType<typeof wrongAccountJoin>[] = [];
  for (let index = 0; index < 12; index += 1) {
    const payload = { memberId, invitationId: created.invitationId,
      commandId: `wrong-account-${index}`, displayName: 'Private name' };
    attempts.push(wrongAccountJoin(payload));
  }
  const responses = await Promise.all(attempts);
  for (const response of responses) {
    const statusCode = expect(response.statusCode);
    statusCode.toBe(409);
    const failure = expect(response.json());
    failure.toEqual({ status: MemberReply.Refused, reason: MemberRefusal.WrongIdentity, recorded: true });
  }
  const subject = `memberaudit-${memberId}`;
  const firstDay = await history(nats.store, subject, 'acme');
  const firstDayCount = expect(firstDay);
  firstDayCount.toHaveLength(1);
  const refusalRecord = expect(firstDay[0]?.event.data);
  refusalRecord.toMatchObject({ operation: RequestOperation.Join, reason: MemberRefusal.WrongIdentity });
  const payload = { memberId, invitationId: created.invitationId,
    commandId: 'wrong-account-next-day', displayName: 'Private name' };
  setInvitationTime(new Date('2026-10-02T12:00:00Z'));
  const repeatedResponse = await wrongAccountJoin(payload);
  const retryReply = expect(repeatedResponse.json());
  retryReply.toEqual(responses[0]!.json());
  const refusalCount = expect(await history(nats.store, subject, 'acme'));
  refusalCount.toHaveLength(2);
  const rejectedStatus = expect((await wrongAccountJoin(payload, 'different-account')).statusCode);
  rejectedStatus.toBe(409);
  const secondDayCount = expect(await history(nats.store, subject, 'acme'));
  secondDayCount.toHaveLength(3);
  const invitationCount = expect(await records());
  invitationCount.toHaveLength(1);
}
it('keeps one concurrent join refusal per account and UTC day across different command ids',
  boundsJoinRefusalsPerDay);

async function excludesForeignJoinFromAudit()
{
  const invitationResponse = await request('POST');
  const created = invitationResponse.json<{ invitationId: string }>();
  const payload = { memberId, invitationId: created.invitationId,
    commandId: 'foreign-join', displayName: 'Private name' };
  const appendSpy = vi.spyOn(nats.store, 'append');
  const foreignStatus = expect((await wrongAccountJoin(payload, 'admin', 'other-org')).statusCode);
  foreignStatus.toBe(403);
  const attempts = expect(appendSpy);
  attempts.not.toHaveBeenCalled();
  const savedEvents = expect(await history(nats.store, `memberaudit-${memberId}`, 'acme'));
  savedEvents.toEqual([]);
}
it('records no refusal audit for an acceptance from another organisation',
  excludesForeignJoinFromAudit);

async function rebuildsWrongAccountHistoryWithoutForeignRecords()
{
  const invitationResponse = await request('POST');
  const created = invitationResponse.json<{ invitationId: string }>();
  const payload = { memberId, invitationId: created.invitationId,
    commandId: 'wrong-account-rebuild', displayName: 'Private name' };
  const rejectionStatus = expect((await wrongAccountJoin(payload)).statusCode);
  rejectionStatus.toBe(409);
  const data = { memberId, originalCommandDigest: refusalDigest(input.commandId),
    operation: RequestOperation.Invite, inputDigest: 'a'.repeat(64), reason: MemberRefusal.AccessRefused };
  const foreign = { ...event('foreign-refusal', `memberaudit-${memberId}`, MemberRecord.Refused),
    silo: 'other-silo', data };
  await nats.seed([foreign]);
  await prepareAuditProjection();
  const before = await organisationHistory();
  const historyStatus = expect(before.statusCode);
  historyStatus.toBe(200);
  const cachePolicy = expect(before.headers['cache-control']);
  cachePolicy.toBe('no-store');
  const privateFields = expect(before.body);
  privateFields.toContain(MemberRecord.Refused);
  const foreignFields = expect(before.body);
  foreignFields.toContain('"operation":"join"');
  for (const privateValue of [email, 'private-address', 'Private name', 'another-account',
    'inputDigest', 'foreign-refusal', 'other-silo']) {
    const hiddenEmail = expect(before.body);
    hiddenEmail.not.toContain(privateValue);
  }
  const appendSpy = vi.spyOn(nats.store, 'append');
  const logger = createLogger('invitation-audit-test');
  await rebuildAuditProjection(pgDb(dbs.queue), nats.reader, logger, { verify: true });
  const after = await organisationHistory();
  const rebuiltStatus = expect(after.statusCode);
  rebuiltStatus.toBe(200);
  const rebuiltHistory = expect(after.json());
  rebuiltHistory.toEqual(before.json());
  const attempts = expect(appendSpy);
  attempts.not.toHaveBeenCalled();
}
it('rebuilds safe wrong-account HTTP history and excludes foreign refusal records',
  rebuildsWrongAccountHistoryWithoutForeignRecords);

async function refusesMalformedRefusalReplay()
{
  const createdStatus = expect((await request('POST')).statusCode);
  createdStatus.toBe(200);
  await prepareAuditProjection();
  const before = await organisationHistory();
  const historyStatus = expect(before.statusCode);
  historyStatus.toBe(200);
  const malformed = { ...event('malformed-refusal', `memberaudit-${memberId}`,
    MemberRecord.Refused), silo: 'acme', data: { memberId, reason: privateLabel } };
  await nats.seed([malformed]);
  const logger = createLogger('invitation-audit-test');
  const replay = expect(rebuildAuditProjection(pgDb(dbs.queue), nats.reader, logger, { verify: true }));
  await replay
    .rejects.toThrow();
  const after = await organisationHistory();
  const rejectedStatus = expect(after.statusCode);
  rejectedStatus.toBe(200);
  const unchangedHistory = expect(after.json());
  unchangedHistory.toEqual(before.json());
  const hiddenRecord = expect(after.body);
  hiddenRecord.not.toContain('malformed-refusal');
  const hiddenEmail = expect(after.body);
  hiddenEmail.not.toContain('Private name');
}
it('refuses malformed refusal replay and retains the previously authorised HTTP history',
  refusesMalformedRefusalReplay);

async function refusesForeignAuditSession(url: string)
{
  const response = await organisationHistory('admin', 'other-org', url);
  const refusalStatus = expect(response.statusCode);
  refusalStatus.toBe(403);
  const refusalBody = expect(response.json());
  refusalBody.toEqual({ status: MemberReply.Refused });
  const cachePolicy = expect(response.headers['cache-control']);
  cachePolicy.toBe('no-store');
}
it.each(['/api/org/history', '/api/conversations/private-chat/history'])(
  'refuses an extra sign-in identity from another organisation on %s', refusesForeignAuditSession,
);

const directoryRefusals = [
  { guard: AccessGuard.Session, expected: 401 },
  { guard: AccessGuard.Organisation, expected: 403 },
  { guard: AccessGuard.Silo, expected: 403 },
  { guard: AccessGuard.Caller, expected: 403 },
  { guard: AccessGuard.Manager, expected: 403 },
  { guard: AccessGuard.Applied, expected: 403 },
] as const;

it.each(directoryRefusals)('keeps the directory $guard check when counts are offline',
  refusesDirectoryWithoutCounts);

async function refusesDirectoryWithoutCounts(
  { guard, expected }: (typeof directoryRefusals)[number],
)
{
  const runner = await prepareAcceptanceProjection();
  await runner.initialise(groups);
  await runner.run(groups);
  const caller = directoryCaller(guard);
  if (guard === AccessGuard.Applied) {
    const identity = { issuer: config.issuerUrl, sub: caller.sub };
    const principal = { kind: PrincipalKind.Human, id: caller.sub };
    const data = { memberId: caller.sub, displayName: 'Pending member',
      email: 'pending@example.test', role: MemberRole.Admin, identity, invitationId: 'invite-iam-pending' };
    const joined = { subject: `member-${caller.sub}`, type: MemberRecord.Joined, data, principal };
    await appendAndProject(joined);
  }

  const checkedBinding = { ...binding };
  if (guard === AccessGuard.Silo) {
    checkedBinding.silo = 'other-silo';
  }
  const feed = { memberId: resolveMember };
  const db = pgDb(dbs.queue);
  const directoryApp = buildServer(config, { memberReads: {
    silo: 'acme', store: nats.store, binding: checkedBinding, db, feed,
  } });
  const readStream = vi.spyOn(nats.store, 'readStream');
  const readPosition = expireMemberCounts();

  try {
    const headers: Record<string, string> = {};
    if (guard !== AccessGuard.Session) {
      headers['cookie'] = `${config.cookieName}=${encodeSession(config, caller)}`;
    }
    const response = await directoryApp.inject({ url: '/api/members', headers });
    const statusCode = expect(response.statusCode);
    statusCode.toBe(expected);
    const accessReply = expect(response.json());
    accessReply.toEqual({ status: MemberReply.Refused });
    if (beforeHistoryRead.includes(guard)) {
      const readCounter = expect(readPosition);
      readCounter.not.toHaveBeenCalled();
    }
    if (guard === AccessGuard.Caller) {
      const streamWatcher = expect(readStream);
      streamWatcher.not.toHaveBeenCalled();
    }
    const readPositionSpy = expect(readPosition);
    readPositionSpy.not.toHaveBeenCalledWith(undefined, expect.anything());
  } finally {
    await directoryApp.close();
  }
}

function directoryCaller(guard: string)
{
  const session = { sub: 'owner', orgId: 'org-acme', roles: [], authTime: 1, exp: 2000000000 };
  if (guard === AccessGuard.Organisation) {
    session.orgId = 'other-org';
  } else if (guard === AccessGuard.Caller) {
    session.sub = 'nonmember';
  } else if (guard === AccessGuard.Manager) {
    session.sub = 'member';
  } else if (guard === AccessGuard.Applied) {
    session.sub = 'iam-pending';
  }
  return session;
}
