/** @file Check access, attribution and progress for changes to membership and ownership. */

import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { createHash } from 'node:crypto';
import { Writable } from 'node:stream';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import type { EventPayload } from '@opencrane/events-definitions/types';
import { sessionCookie, testAuthConfig } from '@opencrane/auth/testing/fixtures';
import { createStore } from '@opencrane/authz/client';
import { memberAuthorisation } from '@opencrane/authz/members';
import { databases, openfga } from '@opencrane/authz/testing';
import { natsFixture } from '@opencrane/event-store/testing';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { envelope } from '@opencrane/event-store/model-event';
import { createLogger } from '@opencrane/observability';
import { auditDetailSchema, auditResponseSchema } from '@opencrane/protocol-record-history';
import { auditTrail, readAudit } from '@opencrane/projections/audit';
import { connectMemberFeed, pgDb } from '@opencrane/projections/postgres';
import { members } from '@opencrane/projections/members';
import { ProjectionRunner } from '@opencrane/projections/runner';
import { rebuildAuditProjection } from '@opencrane/projections/audit-rebuild';
import { memberRoleChangedDataSchema } from '@opencrane/events-people-membership';

import { buildServer } from '../../../src/server.ts';
import { Reader, Principal, AuditEvent, AuditOutcome } from '../choices.ts';
import {
  AccessRole, SharedEvent, WorkStatus, MessageField,
} from '../../conversations/examples.ts';

const missingId = 'unknown';
const readerId = 'reader';
const organisation = 'org-acme';
const accessRemoved = 'access_removed';
const roleChange = 'role_change';
const transferIntent = 'transfer_intent';
const ownershipConfirmed = 'ownership_confirmation';
const ownerAppointment = 'appointment';
const ownerStepDown = 'step_down';
const removeMember = 'remove';
const membershipEnded = 'Membership has ended';
const person = 'person';
const unverified = 'unverified';
const current = 'current';
const applying = 'applying';
const demotion = 'demotion';
const removalId = 'removal';
const slow = 'slow';
const beyondAccessWindowMs = 2_100;
const ordinary = 'ordinary';
const demoted = 'demoted';
const removed = 'removed';
const historyStage = 'history';
const progressStage = 'progress';
const withheld = 'Recorded reason withheld';
const joinMember = 'join';
const wrongIdentity = 'wrong_identity';

const config = { ...testAuthConfig(), expectedOrgId: organisation };
const canary = 'private-invitation-command-credential-canary';
const logger = createLogger('audit-membership-test', { level: 'silent' });
let nats: Awaited<ReturnType<typeof natsFixture>>;
let dbs: Awaited<ReturnType<typeof databases>>;
let fga: Awaited<ReturnType<typeof openfga>>;
let feed: Awaited<ReturnType<typeof connectMemberFeed>>;
let app: ReturnType<typeof buildServer>;
let runner: ProjectionRunner;
let db: ReturnType<typeof pgDb>;
let auth: ReturnType<typeof memberAuthorisation>;

type MembershipFields = EventPayload & { memberId?: string };

/** Build an event with a known author and a private command reference. */
function saved(type: string, id: string, data: MembershipFields, actor: string = AccessRole.Owner)
{
  let subject = 'ownership-test';
  if (type.startsWith('member.'))
    subject = `member-${String(data['memberId'])}`;
  const event = envelope('test', subject, type, data, `${canary}-${id}`);
  event.id = id;
  event.time = '2026-10-03T01:02:03Z';
  event.principal = { kind: Principal.Human, id: actor };
  return event;
}

/** Reject unexpected writes to the same stream while preparing the history. */
async function append(event: EventEnvelope)
{
  const expectedSequence = await nats.store.head(event.subject);
  assert.equal((await nats.store.append({ event, expectedSequence })).status, WorkStatus.Appended);
}

/** Prepare the owner, administrator and readers with separate grants. */
async function setup()
{
  nats = await natsFixture();
  dbs = await databases();
  fga = await openfga();
  auth = memberAuthorisation(await createStore(fga.apiUrl, 'test'));
  db = pgDb(dbs.queue);
  runner = new ProjectionRunner(db, nats.store, logger);
  await runner.initialise(members);
  await runner.initialise(auditTrail);
  for (const role of [AccessRole.Owner, Reader.Admin, Reader.Member, readerId] as const) {
    const memberRole = role === readerId ? Reader.Member : role;
    const invited = saved(AuditEvent.Invited, `invite-${role}`, {
      memberId: role, role: memberRole, email: `${canary}@example.test`, invitedBy: AccessRole.Owner,
      invitationId: `invitation-${role}`, invitedIdentity: { issuer: config.issuerUrl, sub: role },
      expiresAt: '2030-01-01T00:00:00Z',
    });
    const joined = saved(AuditEvent.Joined, `join-${role}`, {
      memberId: role, role: memberRole, email: `${canary}@example.test`, displayName: canary,
      invitationId: `invitation-${role}`,
    }, role);
    await append(invited);
    await append(joined);
    await auth.handler.handle(joined, db);
  }
  const seed = saved('ownership.seeded', 'ownership-seed-test', { ownerIds: [AccessRole.Owner] });
  await append(seed);
  await auth.handler.handle(seed, db);
  await runner.run(members);
  feed = await connectMemberFeed(String(dbs.queue.options.connectionString));
  const audit = { silo: 'test', store: nats.store, db, feed, binding: auth.binding };
  app = buildServer(config, { audit });
}

/** Close the audit route and all test services, including after a failed read. */
async function cleanup()
{
  vi.restoreAllMocks();
  await app?.close();
  await feed?.close();
  await fga?.close();
  await dbs?.close();
  await nats?.close();
}
beforeEach(setup, 120_000);
afterEach(cleanup);

/** Sign a short session for the requested reader and organisation. */
function headers(member: string = Reader.Admin, orgId: string = organisation)
{
  const now = Math.floor(Date.now() / 1000);
  const session = { sub: member, orgId, roles: [], authTime: now, exp: now + 600 };
  return { cookie: sessionCookie(config, session).cookie };
}

/** Validate the response before checking the selected action and its progress. */
async function detail(id: string)
{
  const response = await app.inject({ url: `/api/org/history/${id}`, headers: headers() });
  assert.equal(response.statusCode, 200);
  assert.equal(response.headers['cache-control'], 'no-store');
  const bodyCheck = expect(response.body);
  bodyCheck.not.toContain(canary);
  const result = auditDetailSchema.parse(response.json());
  assert.equal(result.records.length, 1);
  const record = result.records[0];
  assert.ok(record);
  return record;
}
const role = saved(AuditEvent.RoleChanged, 'role', {
  memberId: Reader.Member, previousRole: Reader.Member, newRole: Reader.Admin, changedBy: AccessRole.Owner,
});
const removal = saved(AuditEvent.Removed, removalId, {
  memberId: Reader.Member, removedBy: AccessRole.Owner, reason: accessRemoved,
});
const joined = saved(AuditEvent.Joined, 'joined', {
  memberId: Reader.Member, role: Reader.Member, invitationId: 'original-invitation',
  email: `${canary}@example.test`, displayName: canary,
  identity: { issuer: config.issuerUrl, sub: `${canary}-sso-subject` },
}, `${canary}-sso-subject`);
const intent = saved('ownership.transferred', 'intent', {
  memberId: Reader.Member, transferredBy: AccessRole.Owner, awaitingConfirmation: true,
});
const confirmation = saved('member.ownership_confirmed', 'confirmation', {
  memberId: Reader.Member, appointmentId: 'intent',
});
confirmation.principal = { kind: Principal.System, id: 'confirmation-worker' };

/** Keep ownership and role changes distinct and check their actors after replay. */
async function safeMetadata()
{
  const appointment = saved('ownership.transferred', ownerAppointment, {
    memberId: Reader.Member, transferredBy: AccessRole.Owner,
  });
  const stepDown = saved('ownership.stepped_down', 'step-down', { memberId: AccessRole.Owner });
  const events = [role, intent, confirmation, appointment, stepDown, removal];
  const expected = [
    { operation: roleChange, memberId: Reader.Member, previousRole: Reader.Member, newRole: Reader.Admin },
    { operation: transferIntent, memberId: Reader.Member },
    { operation: ownershipConfirmed, memberId: Reader.Member,
      appointmentId: 'intent', newRole: AccessRole.Owner },
    { operation: ownerAppointment, memberId: Reader.Member, newRole: AccessRole.Owner },
    { operation: ownerStepDown, memberId: AccessRole.Owner, previousRole: AccessRole.Owner,
      newRole: Reader.Admin },
    { operation: removeMember, memberId: Reader.Member, reason: membershipEnded },
  ];
  for (const event of events)
    await append(event);
  await runner.run(auditTrail);
  for (let index = 0; index < events.length; index++) {
    const event = events[index];
    assert.ok(event);
    const expectedRecord = expected[index];
    assert.ok(expectedRecord);
    const record = await detail(event.id);
    const recordCheck = expect(record);
    recordCheck.toMatchObject(expectedRecord);
    assert.equal(record.recordedAt, event.time);
    assert.ok(event.principal);
    const kind = event === confirmation ? Principal.System : person;
    assert.deepEqual(record.actor, { kind, id: event.principal.id });
    const hash = createHash('sha256');
    assert.ok(event.commandId);
    hash.update(event.commandId);
    assert.equal(record.commandRef, hash.digest('hex'));
    assert.equal(record.status, AuditOutcome.Recorded);
  }
  assert.equal((await detail('intent')).newRole, undefined);
  const before = await readAudit(pgDb(dbs.queue), 'test');
  const stringifyCheck = expect(JSON.stringify(before));
  stringifyCheck.not.toContain('checkedAt');
  const stringifyCheckAgain = expect(JSON.stringify(before));
  stringifyCheckAgain.not.toContain(canary);
  const appends = vi.spyOn(nats.store, 'append');
  await rebuildAuditProjection(pgDb(dbs.queue), nats.store, logger, { verify: true });
  const readAuditCheck = expect(await readAudit(pgDb(dbs.queue), 'test'));
  readAuditCheck.toEqual(before);
  assert.equal(appends.mock.calls.length, 0);
  const roleData = memberRoleChangedDataSchema.parse(role.data);
  const spoofed = { ...role, id: 'spoofed', data: { ...roleData, actor: 'mallory' },
    principal: { kind: Principal.Human, id: 'mallory' } };
  const agent = { ...role, id: Principal.Agent, principal: { kind: Principal.Agent, id: AccessRole.Owner } };
  await auditTrail.apply(pgDb(dbs.queue), spoofed, 100);
  await auditTrail.apply(pgDb(dbs.queue), agent, 101);
  const responseCheck = expect((await detail('spoofed')).actor);
  responseCheck.toEqual({ kind: unverified });
  const responseCheckAgain = expect((await detail(Principal.Agent)).actor);
  responseCheckAgain.toEqual({ kind: Principal.Agent, id: AccessRole.Owner });
}

it('keeps distinct safe role and ownership facts and verified actors through replay', safeMetadata);

type Progress = typeof applying | typeof current;

/** Require the exact projection and permission states for one saved command. */
async function expectProgress(id: string, readModel: Progress, iam: Progress)
{
  const record = await detail(id);
  assert.equal(record.progress?.readModel, readModel);
  assert.equal(record.progress?.iam, iam);
}

/** Tie each progress update to its original change even when a later role replaces it. */
async function exactProgress(intentFirst: boolean)
{
  await append(role);
  await append(intent);
  await runner.run(auditTrail);
  const appends = vi.spyOn(nats.store, 'append');
  const firstRead = await detail('role');
  const firstReadCheck = expect(firstRead);
  firstReadCheck.toMatchObject({ progress: { readModel: applying, iam: applying } });
  await runner.run(members);
  if (intentFirst)
    await auth.handler.handle(intent, db);
  const detailCheck = expect(await detail('intent'));
  detailCheck.toMatchObject({ progress: { readModel: applying, iam: applying } });
  const detailCheckAgain = expect(await detail('role'));
  detailCheckAgain.toMatchObject({ progress: { readModel: current, iam: applying } });
  assert.equal(appends.mock.calls.length, 0);
  appends.mockRestore();
  const otherIntent = saved('ownership.transferred', 'other-intent', {
    memberId: Reader.Member, transferredBy: AccessRole.Owner, awaitingConfirmation: true,
  });
  const otherConfirmation = saved('member.ownership_confirmed', 'other-confirmation', {
    memberId: Reader.Member, appointmentId: 'other-intent',
  });
  await append(otherIntent);
  await append(otherConfirmation);
  await runner.run(auditTrail);
  await runner.run(members);
  await auth.handler.handle(otherIntent, db);
  await auth.handler.handle(otherConfirmation, db);
  await expectProgress('intent', applying, applying);
  await append(confirmation);
  const later = saved(AuditEvent.RoleChanged, 'later', {
    memberId: Reader.Member, previousRole: Reader.Admin, newRole: Reader.Member, changedBy: AccessRole.Owner,
  });
  await append(later);
  await runner.run(auditTrail);
  await expectProgress('confirmation', applying, applying);
  await expectProgress('intent', applying, applying);
  await runner.run(members);
  await expectProgress('confirmation', current, applying);
  await auth.handler.handle(confirmation, pgDb(dbs.queue));
  await auth.handler.handle(later, pgDb(dbs.queue));
  await expectProgress('intent', current, intentFirst ? current : applying);
  await auth.handler.handle(intent, db);
  await expectProgress('intent', current, current);
  await expectProgress('confirmation', current, current);
  await expectProgress('role', current, applying);
  const before = await readAudit(pgDb(dbs.queue), 'test');
  await rebuildAuditProjection(pgDb(dbs.queue), nats.store, logger, { verify: true });
  await auth.handler.handle(role, pgDb(dbs.queue));
  const lastRead = await detail('role');
  const lastReadCheck = expect(lastRead);
  lastReadCheck.toMatchObject({ progress: { readModel: current, iam: current } });
  assert.notEqual(lastRead.progress?.checkedAt, firstRead.progress?.checkedAt);
  const readAuditCheck = expect(await readAudit(pgDb(dbs.queue), 'test'));
  readAuditCheck.toEqual(before);
  const missing = await app.inject({ url: `/api/org/history/${missingId}`, headers: headers() });
  assert.equal(missing.statusCode, 404);
}

it.each([true, false])(
  'checks exact receipts despite later roles and replay, intent IAM first: %s', exactProgress);

/** Recheck the reader after a slow lookup without treating unrelated activity as revocation. */
async function blockedRead(change: typeof demotion | typeof removalId | typeof slow, target = role)
{
  await append(target);
  await runner.run(auditTrail);
  const query = db.query.bind(db);
  let blocked = false;

  /** Change membership while the audit database is reading the original event. */
  async function holdQuery<
    Row extends Awaited<ReturnType<typeof query>>['rows'][number],
    Arguments extends Parameters<typeof query>,
  >(...args: Arguments)
  {
    if (!blocked && args[0].includes('projection_events')) {
      blocked = true;
      if (change === slow) {
        const message = saved(SharedEvent.MessagePosted, 'unrelated-message', {
          conversationId: 'unrelated', authorId: Reader.Admin, authorKind: Principal.Human,
          utterance: 'Saved conversation prose', contentType: MessageField.Text,
        });
        message.subject = 'conversation-unrelated';
        await append(message);
        reads.mockClear();
        heads.mockClear();
        await delay(beyondAccessWindowMs);
      } else {
        let event = saved(AuditEvent.Removed, 'removed-admin', {
          memberId: Reader.Admin, removedBy: AccessRole.Owner,
        });
        if (change === demotion) {
          event = saved(AuditEvent.RoleChanged, 'demoted-admin', {
            memberId: Reader.Admin, previousRole: Reader.Admin, newRole: Reader.Member,
            changedBy: AccessRole.Owner,
          });
        }
        await append(event);
        // Exclude the fixture write when counting the route's access reads.
        reads.mockClear();
        heads.mockClear();
      }
    }
    return query<Row>(args[0], args[1], args[2]);
  }
  const querySpy = vi.spyOn(db, 'query');
  querySpy.mockImplementation(holdQuery);
  const reads = vi.spyOn(nats.store, 'readStream');
  const heads = vi.spyOn(nats.store, 'head');
  const response = await app.inject({ url: `/api/org/history/${target.id}`, headers: headers() });
  assert.equal(blocked, true);
  assert.equal(response.statusCode, change === slow ? 200 : 403);
  if (change !== slow)
    assert.ok(!response.body.includes(Reader.Member));

  const subjects = reads.mock.calls.map(streamSubject);
  assert.deepEqual(subjects, ['member-admin', 'ownership-test']);
  assert.equal(heads.mock.calls.length, 0);
}

/** Delay the role lookup until after a possible change in access. */
async function blockedRoleRead(change: typeof demotion | typeof removalId | typeof slow)
{
  await blockedRead(change, role);
}

it.each([demotion, removalId, slow] as const)(
  'checks access once after a blocked progress read: %s', blockedRoleRead);

/** Apply the same late access check to a removal receipt. */
async function blockedRemovalRead(change: typeof demotion | typeof removalId | typeof slow)
{
  await blockedRead(change, removal);
}

it.each([demotion, removalId, slow] as const)(
  'checks access once after a blocked removal progress read: %s', blockedRemovalRead);

/** Apply the same late access check to an admission receipt. */
async function blockedJoinRead(change: typeof demotion | typeof removalId | typeof slow)
{
  await blockedRead(change, joined);
}

it.each([demotion, removalId, slow] as const)(
  'checks access once after a blocked join progress read: %s', blockedJoinRead);

/** Keep private details out of the replies seen by other members and organisations. */
async function privateReads()
{
  await append(role);
  const foreign = { ...role, id: 'foreign-role', silo: 'foreign', subject: 'member-foreign' };
  await append(foreign);
  await runner.run(auditTrail);
  for (const path of ['', '/role']) {
    for (const [member, org] of [[readerId, organisation], ['outsider', organisation],
      [Reader.Admin, 'foreign-org']]) {
      const response = await app.inject({ url: `/api/org/history${path}`,
        headers: headers(member, org) });
      assert.equal(response.statusCode, 403);
      assert.equal(response.body, '{"status":"refused"}');
    }
  }
  const response = await app.inject({ url: '/api/org/history', headers: headers() });
  const bodyCheck = expect(response.body);
  bodyCheck.not.toContain(canary);
  const bodyCheckAgain = expect(response.body);
  bodyCheckAgain.not.toContain('foreign-role');
  assert.ok(auditResponseSchema.parse(response.json()).rows.length > 0);
  const detailResponse = await app.inject({ url: '/api/org/history/foreign-role', headers: headers() });
  assert.equal(detailResponse.statusCode, 404);
}

it('withholds private values and target ids from outsiders and foreign silos', privateReads);

type RefusedCaller = typeof ordinary | typeof demoted | typeof removed;

/** Give the caller a known reason to be denied access to all history. */
async function refusedMember(caller: RefusedCaller, applyPermissions = false)
{
  if (caller === ordinary) {
    return readerId;
  }
  let change = saved(AuditEvent.Removed, 'removed-admin', {
    memberId: Reader.Admin, removedBy: AccessRole.Owner,
  });
  if (caller === demoted) {
    change = saved(AuditEvent.RoleChanged, 'demoted-admin', {
      memberId: Reader.Admin, previousRole: Reader.Admin, newRole: Reader.Member,
        changedBy: AccessRole.Owner,
    });
  }
  await append(change);
  if (applyPermissions) {
    await auth.handler.handle(change, db);
  }
  // Keep the identity mapping so removed people still reach the saved-membership check.
  return Reader.Admin;
}

/** Select the subject of each read without exposing the event data. */
function streamSubject(call: Parameters<typeof nats.store.readStream>)
{
  return call[0];
}

/** Hide whether a record exists from an unauthorised caller during a permission outage. */
async function unavailableProgress(caller: RefusedCaller)
{
  await append(role);
  await append(intent);
  await append(removal);
  await append(joined);
  const foreignJoin = { ...joined, id: 'foreign-join', silo: 'foreign',
    subject: 'member-foreign' };
  await append(foreignJoin);
  const foreign = { ...role, id: 'foreign-role', silo: 'foreign', subject: 'member-foreign' };
  await append(foreign);
  const foreignRemoval = { ...removal, id: 'foreign-removal', silo: 'foreign',
    subject: 'member-foreign' };
  await append(foreignRemoval);
  await runner.run(auditTrail);
  const memberId = await refusedMember(caller);
  await app.close();
  const binding = { ...auth.binding, apiUrl: 'http://127.0.0.1:1' };
  const audit = { silo: 'test', store: nats.store, db, feed, binding };
  app = buildServer(config, { audit });
  const reads = vi.spyOn(nats.store, 'readStream');
  const heads = vi.spyOn(nats.store, 'head');
  const appends = vi.spyOn(nats.store, 'append');
  const ids = [missingId, 'foreign-role', 'role', 'intent', removalId, 'foreign-removal',
    'joined', 'foreign-join'];
  for (const id of ids) {
    reads.mockClear();
    const request = { url: `/api/org/history/${id}`, headers: headers(memberId) };
    const response = await app.inject(request);
    const status = expect.soft(response.statusCode, id);
    status.toBe(403);
    const reply = expect.soft(response.body, id);
    reply.toBe('{"status":"refused"}');
    const cache = expect.soft(response.headers['cache-control'], id);
    cache.toBe('no-store');
    const subjects = reads.mock.calls.map(streamSubject);
    const readsForMember = expect.soft(subjects, id);
    readsForMember.toEqual([`member-${memberId}`, 'ownership-test']);
  }
  assert.equal(heads.mock.calls.length, 0);
  assert.equal(appends.mock.calls.length, 0);
}

it.each([ordinary, demoted, removed] as const)(
  'hides existing, missing and foreign history during an IAM outage from %s callers',
  unavailableProgress);

/** Report a service failure when an authorised reader cannot confirm a removal. */
async function authorisedRemovalOutage()
{
  await append(removal);
  await runner.run(auditTrail);
  await app.close();
  const binding = { ...auth.binding, apiUrl: 'http://127.0.0.1:1' };
  const audit = { silo: 'test', store: nats.store, db, feed, binding };
  app = buildServer(config, { audit });
  const reads = vi.spyOn(nats.store, 'readStream');
  const response = await app.inject({ url: '/api/org/history/removal', headers: headers() });
  assert.equal(response.statusCode, 503);
  assert.equal(response.body, '{"status":"unavailable"}');
  assert.equal(response.headers['cache-control'], 'no-store');
  const subjects = reads.mock.calls.map(streamSubject);
  assert.deepEqual(subjects, ['member-admin', 'ownership-test']);
}

it('keeps authorised removal reads unavailable during an IAM outage', authorisedRemovalOutage);

/** Check access even when a database error stops the original history lookup. */
async function failedHistoryReads(caller: RefusedCaller)
{
  // Apply demotion so conversation access reaches its permission check, rather than missing IAM.
  const memberId = await refusedMember(caller, true);
  const reads = vi.spyOn(nats.store, 'readStream');
  const heads = vi.spyOn(nats.store, 'head');
  const appends = vi.spyOn(nats.store, 'append');

  /** Refuse the read before it can return any membership details. */
  function failQuery(): Promise<never>
  {
    assert.equal(reads.mock.calls.length, 0);
    return Promise.reject(new Error(canary));
  }
  const queries = vi.spyOn(db, 'query');
  queries.mockImplementation(failQuery);
  const paths = ['/api/org/history', '/api/org/history/role', '/api/org/history/removal',
    '/api/org/history/joined', '/api/org/history/foreign-join',
    '/api/org/history/foreign-removal', `/api/org/history/${missingId}`,
    '/api/org/history/foreign-role', '/api/conversations/protected/history'];
  for (const url of paths) {
    reads.mockClear();
    queries.mockClear();
    const request = { url, headers: headers(memberId) };
    const response = await app.inject(request);
    const status = expect.soft(response.statusCode, url);
    status.toBe(403);
    const reply = expect.soft(response.body, url);
    reply.toBe('{"status":"refused"}');
    const cache = expect.soft(response.headers['cache-control'], url);
    cache.toBe('no-store');
    const lookup = expect.soft(queries, url);
    lookup.toHaveBeenCalled();
    const subjects = reads.mock.calls.map(streamSubject);
    const readsForMember = expect.soft(subjects, url);
    readsForMember.toEqual([`member-${memberId}`, 'ownership-test']);
  }
  assert.equal(heads.mock.calls.length, 0);
  assert.equal(appends.mock.calls.length, 0);
}

it.each([ordinary, demoted, removed] as const)(
  'checks access after failed list and detail loading for %s callers', failedHistoryReads);

/** Return a safe error to an authorised reader and inspect the resulting log. */
async function authorisedLoadFailure(stage: typeof historyStage | typeof progressStage)
{
  await append(role);
  await append(removal);
  await append(joined);
  await runner.run(auditTrail);
  let logs = '';

  /** Capture diagnostic text so that the test can check it for private values. */
  function write(chunk: Buffer, _encoding: BufferEncoding, callback: () => void)
  {
    logs += chunk.toString();
    callback();
  }
  const sink = new Writable({ write });
  vi.stubEnv('LOG_LEVEL', 'info');
  await app.close();
  const audit = { silo: 'test', store: nats.store, db, feed, binding: auth.binding };
  app = buildServer(config, { audit, logDestination: sink });
  vi.unstubAllEnvs();
  const reads = vi.spyOn(nats.store, 'readStream');
  const query = db.query.bind(db);

  /** Interrupt either history or progress while the caller remains authorised. */
  async function failLoad<
    Row extends Awaited<ReturnType<typeof query>>['rows'][number],
    Arguments extends Parameters<typeof query>,
  >(...args: Arguments)
  {
    if (stage === historyStage || args[0].includes('projection_events')) {
      assert.equal(reads.mock.calls.length, 0);
      throw new Error(canary);
    }
    return query<Row>(args[0], args[1], args[2]);
  }
  const querySpy = vi.spyOn(db, 'query');
  querySpy.mockImplementation(failLoad);
  const paths = ['/api/org/history/role', '/api/org/history/removal', '/api/org/history/joined'];
  if (stage === historyStage) {
    paths.push('/api/org/history');
  }
  for (const url of paths) {
    reads.mockClear();
    const request = { url, headers: headers() };
    const response = await app.inject(request);
    const status = expect.soft(response.statusCode, url);
    status.toBe(503);
    const reply = expect.soft(response.body, url);
    reply.toBe('{"status":"unavailable"}');
    const cache = expect.soft(response.headers['cache-control'], url);
    cache.toBe('no-store');
    const subjects = reads.mock.calls.map(streamSubject);
    const readsForMember = expect.soft(subjects, url);
    readsForMember.toEqual(['member-admin', 'ownership-test']);
  }
  const logsCheck = expect(logs);
  logsCheck.toContain('Audit detail unavailable');
  const logsCheckAgain = expect(logs);
  logsCheckAgain.not.toContain(canary);
}

it.each([historyStage, progressStage] as const)(
  'returns a fixed loading error only after checking authorised access: %s',
  authorisedLoadFailure);

/** Identify the genuine remover and withhold details when the evidence disagrees. */
async function removalMetadata()
{
  const privateData = { memberId: Reader.Member, removedBy: AccessRole.Owner, reason: canary,
    email: `${canary}@example.test`, displayName: canary, invitationId: canary,
    inventory: [canary], privateCount: 12345, instructions: canary };
  const untrusted = { ...removal, id: 'untrusted-removal', data: privateData };
  const forged = { ...removal, id: 'forged-removal', data: {
    memberId: Reader.Member, removedBy: 'mallory', actor: AccessRole.Owner,
  } };
  const otherPrincipal = saved(AuditEvent.Removed, 'different-principal', {
    memberId: Reader.Member, removedBy: AccessRole.Owner,
  }, 'mallory');
  const agent = { ...removal, id: 'agent-removal',
    principal: { kind: Principal.Agent, id: AccessRole.Owner } };
  const events = [untrusted, forged, otherPrincipal, agent];
  let position = 100;
  for (const event of events) {
    await auditTrail.apply(db, event, position++);
  }
  const record = await detail(untrusted.id);
  const hash = createHash('sha256');
  assert.ok(untrusted.commandId);
  hash.update(untrusted.commandId);
  assert.deepEqual(record, { eventId: untrusted.id, type: AuditEvent.Removed, position: 100,
    operation: removeMember, memberId: Reader.Member, reason: withheld,
    actor: { kind: person, id: AccessRole.Owner }, recordedAt: untrusted.time,
    commandRef: hash.digest('hex'), source: 'authoritative', status: AuditOutcome.Recorded,
    progress: { readModel: applying, iam: applying, checkedAt: record.progress?.checkedAt } });
  const responseCheck = expect((await detail(forged.id)).actor);
  responseCheck.toEqual({ kind: unverified });
  const responseCheckAgain = expect((await detail(otherPrincipal.id)).actor);
  responseCheckAgain.toEqual({ kind: unverified });
  assert.deepEqual((await detail(agent.id)).actor, { kind: Principal.Agent, id: AccessRole.Owner });
  assert.equal((await detail(forged.id)).reason, undefined);
}

it('keeps removal metadata safe and rejects forged removers and different principals',
  removalMetadata);

/** Report removal progress for either order of the two updates. */
async function removalProgress(iamFirst: boolean)
{
  await append(removal);
  await runner.run(auditTrail);
  const first = await detail(removal.id);
  const progressCheck = expect(first.progress);
  progressCheck.toMatchObject({ readModel: applying, iam: applying });
  const rejoined = saved(AuditEvent.Joined, 'rejoined', {
    memberId: Reader.Member, role: Reader.Member, email: `${canary}@example.test`, displayName: canary,
  }, Reader.Member);
  const removedAgain = saved(AuditEvent.Removed, 'removed-again', {
    memberId: Reader.Member, removedBy: AccessRole.Owner,
  });
  for (const event of [rejoined, role, removedAgain]) {
    await append(event);
    await auth.handler.handle(event, db);
    const responseCheck = expect((await detail(removal.id)).progress);
    responseCheck.toMatchObject({
      readModel: applying, iam: applying,
    });
  }
  await runner.run(auditTrail);
  await runner.run(members);
  // Simulate the original receipt being absent while every later receipt exists.
  await db.query('DELETE FROM projection_events WHERE projection = $1 AND event_id = $2',
    ['members', removal.id]);
  const responseCheck = expect((await detail(removal.id)).progress);
  responseCheck.toMatchObject({
    readModel: applying, iam: applying,
  });
  if (iamFirst) {
    await auth.handler.handle(removal, db);
    const responseCheck = expect((await detail(removal.id)).progress);
    responseCheck.toMatchObject({
      readModel: applying, iam: current,
    });
  }
  await runner.rebuild(members);
  const expectedIam = iamFirst ? current : applying;
  const responseCheckAgain = expect((await detail(removal.id)).progress);
  responseCheckAgain.toMatchObject({
    readModel: current, iam: expectedIam,
  });
  const before = await readAudit(db, 'test');
  const stringifyCheck = expect(JSON.stringify(before));
  stringifyCheck.not.toContain('checkedAt');
  const stringifyCheckAgain = expect(JSON.stringify(before));
  stringifyCheckAgain.not.toContain(canary);
  const appends = vi.spyOn(nats.store, 'append');
  await rebuildAuditProjection(db, nats.store, logger, { verify: true });
  const readAuditCheck = expect(await readAudit(db, 'test'));
  readAuditCheck.toEqual(before);
  await expectProgress(removal.id, current, expectedIam);
  await auth.handler.handle(removal, db);
  const last = await detail(removal.id);
  assert.deepEqual(last.progress, {
    readModel: current, iam: current, checkedAt: last.progress?.checkedAt,
  });
  assert.notEqual(last.progress?.checkedAt, first.progress?.checkedAt);
  const readAuditCheckAgain = expect(await readAudit(db, 'test'));
  readAuditCheckAgain.toEqual(before);
  const lastCheck = expect(last);
  lastCheck.not.toHaveProperty('cleanup');
  assert.equal(appends.mock.calls.length, 0);
}

it.each([true, false])(
  'requires exact removal receipts despite rejoin, role change, removal and replay: IAM first %s',
  removalProgress);

/** Walk every detail page and reject duplicate or missing changes. */
async function membershipPaging(target: EventEnvelope, operation: typeof removeMember | typeof joinMember)
{
  for (let index = 0; index < 52; index++) {
    const event = { ...target, id: `${target.id}-${index}`, commandId: `command-${index}`,
      time: '2026-10-05T00:00:00Z',
      correlation: { conversation: 'conversation', turn: 'departures' } };
    await append(event);
  }
  await runner.run(auditTrail);
  const appends = vi.spyOn(nats.store, 'append');
  const firstResponse = await app.inject({
    url: `/api/org/history/${target.id}-0?limit=50`, headers: headers(),
  });
  assert.equal(firstResponse.statusCode, 200);
  const first = auditDetailSchema.parse(firstResponse.json());
  assert.equal(first.records.length, 50);
  assert.notEqual(first.nextBefore, undefined);
  const nextResponse = await app.inject({
    url: `/api/org/history/${target.id}-0?limit=50&before=${String(first.nextBefore)}`,
    headers: headers(),
  });
  assert.equal(nextResponse.statusCode, 200);
  const next = auditDetailSchema.parse(nextResponse.json());
  assert.equal(next.records.length, 2);
  assert.equal(next.nextBefore, undefined);
  const ids = new Set<string>();
  for (const record of [...first.records, ...next.records]) {
    ids.add(record.eventId);
    assert.equal(record.operation, operation);
    const progressCheck = expect(record.progress);
    progressCheck.toMatchObject({ readModel: applying, iam: applying });
  }
  assert.equal(ids.size, 52);
  assert.equal(appends.mock.calls.length, 0);
}

/** Follow a removal history across a page boundary. */
async function removalPaging()
{
  await membershipPaging(removal, removeMember);
}

it('keeps removal detail pages bounded without repeating or skipping records', removalPaging);

/** Retain the original join and any later admission as separate records. */
async function joinMetadata()
{
  const fresh = saved(AuditEvent.Joined, 'fresh-join', {
    memberId: Reader.Member, role: Reader.Admin, invitationId: 'fresh-invitation',
    email: `${canary}@example.test`, displayName: canary,
  }, `${canary}-sso-subject`);
  fresh.time = '2026-10-04T02:03:04Z';
  await append(joined);
  await append(removal);
  await append(fresh);
  await runner.run(auditTrail);
  for (const [event, invitationId, role] of [
    [joined, 'original-invitation', Reader.Member], [fresh, 'fresh-invitation', Reader.Admin],
  ] as const) {
    const record = await detail(event.id);
    const hash = createHash('sha256');
    assert.ok(event.commandId);
    hash.update(event.commandId);
    const recordCheck = expect(record);
    recordCheck.toMatchObject({ eventId: event.id, type: AuditEvent.Joined,
      operation: joinMember, memberId: Reader.Member, role, invitationId,
      recordedAt: event.time, commandRef: hash.digest('hex'),
      actor: { kind: unverified }, source: 'authoritative', status: AuditOutcome.Recorded });
  }
  const before = await readAudit(db, 'test');
  const appends = vi.spyOn(nats.store, 'append');
  await rebuildAuditProjection(db, nats.store, logger, { verify: true });
  const readAuditCheck = expect(await readAudit(db, 'test'));
  readAuditCheck.toEqual(before);
  assert.equal(appends.mock.calls.length, 0);
}

it('retains each original and fresh join with its own safe metadata through replay', joinMetadata);

/** Confirm the same admission from the membership and permission records in either order. */
async function joinProgress(iamFirst: boolean)
{
  await append(joined);
  await runner.run(auditTrail);
  const first = await detail(joined.id);
  const progressCheck = expect(first.progress);
  progressCheck.toMatchObject({ readModel: applying, iam: applying });
  const fresh = { ...joined, id: 'fresh-join', commandId: 'fresh-command', data: {
    memberId: Reader.Member, role: Reader.Admin, invitationId: 'fresh-invitation',
    email: `${canary}@example.test`, displayName: canary,
  } };
  for (const event of [removal, fresh, role]) {
    await append(event);
    await auth.handler.handle(event, db);
  }
  await runner.run(auditTrail);
  await runner.run(members);
  // Remove just the original receipt to represent a missing acknowledgement.
  await db.query('DELETE FROM projection_events WHERE projection = $1 AND event_id = $2',
    ['members', joined.id]);
  const responseCheck = expect((await detail(fresh.id)).progress);
  responseCheck.toMatchObject({
    readModel: current, iam: current,
  });
  const responseCheckAgain = expect((await detail(joined.id)).progress);
  responseCheckAgain.toMatchObject({
    readModel: applying, iam: applying,
  });
  if (iamFirst) {
    await auth.handler.handle(joined, db);
    const responseCheck = expect((await detail(joined.id)).progress);
    responseCheck.toMatchObject({
      readModel: applying, iam: current,
    });
  }
  await runner.rebuild(members);
  const expectedIam = iamFirst ? current : applying;
  await expectProgress(joined.id, current, expectedIam);
  const before = await readAudit(db, 'test');
  const stringifyCheck = expect(JSON.stringify(before));
  stringifyCheck.not.toContain('checkedAt');
  const appends = vi.spyOn(nats.store, 'append');
  await rebuildAuditProjection(db, nats.store, logger, { verify: true });
  await expectProgress(joined.id, current, expectedIam);
  await auth.handler.handle(joined, db);
  const last = await detail(joined.id);
  assert.deepEqual(last.progress, {
    readModel: current, iam: current, checkedAt: last.progress?.checkedAt,
  });
  assert.notEqual(last.progress?.checkedAt, first.progress?.checkedAt);
  const readAuditCheck = expect(await readAudit(db, 'test'));
  readAuditCheck.toEqual(before);
  assert.equal(appends.mock.calls.length, 0);
}

it.each([true, false])(
  'requires exact join receipts despite fresh admission, role change and replay: IAM first %s',
  joinProgress);

/** Distinguish an authenticated person from a service or an unverified actor. */
async function joinAttribution()
{
  const data = { memberId: Reader.Member, role: Reader.Member, actor: Reader.Member, joinedBy: Reader.Member,
    identity: { issuer: `https://${canary}.test`, sub: canary },
    email: `${canary}@example.test`, displayName: canary, credential: canary,
    inventory: [canary], privateCount: 12345 };
  const legacy = { ...joined, id: 'legacy-join', data };
  const forged = { ...legacy, id: 'forged-join',
    principal: { kind: Principal.Human, id: Reader.Member } };
  const agent = { ...legacy, id: 'agent-join',
    principal: { kind: Principal.Agent, id: Reader.Member } };
  const system = { ...legacy, id: 'system-join',
    principal: { kind: Principal.System, id: Reader.Member } };
  let position = 100;
  for (const [event, actor] of [
    [legacy, { kind: unverified }], [forged, { kind: unverified }],
    [agent, { kind: Principal.Agent, id: Reader.Member }], [system, { kind: Principal.System,
      id: Reader.Member }],
  ] as const) {
    await auditTrail.apply(db, event, position++);
    const record = await detail(event.id);
    const recordCheck = expect(record);
    recordCheck.toMatchObject({ operation: joinMember, memberId: Reader.Member,
      role: Reader.Member, actor });
    assert.equal(record.invitationId, undefined);
  }
}

it('keeps legacy joins without invitations and never promotes untrusted join actors to people',
  joinAttribution);

/** Keep invitations and refused joins out of successful admission progress. */
async function invitationProgressStaysAbsent()
{
  const refused = saved('member.command_refused', 'refused-join', {
    memberId: Reader.Member, operation: joinMember, reason: wrongIdentity,
    originalCommandDigest: 'a'.repeat(64), inputDigest: 'b'.repeat(64),
  });
  await auditTrail.apply(db, refused, 100);
  await runner.run(auditTrail);
  assert.equal((await detail(refused.id)).progress, undefined);
  assert.equal((await detail('invite-member')).progress, undefined);
}

it('does not treat a refused join or invitation as an applied admission',
  invitationProgressStaysAbsent);

/** Check both list and detail cursors across more than one page of joins. */
async function joinPaging()
{
  await membershipPaging(joined, joinMember);
  const ids = new Set<string>();
  let before: number | undefined;
  for (const expectedCount of [50, 2]) {
    let url = '/api/org/history?limit=50&from=2026-10-05T00:00:00Z&type=member';
    if (before !== undefined) {
      url += `&before=${before}`;
    }
    const response = await app.inject({ url, headers: headers() });
    assert.equal(response.statusCode, 200);
    const bodyCheck = expect(response.body);
    bodyCheck.not.toContain(canary);
    const page = auditResponseSchema.parse(response.json());
    assert.equal(page.rows.length, expectedCount);
    for (const row of page.rows) {
      ids.add(row.id);
      assert.equal(row.records[0]?.operation, joinMember);
      assert.equal(row.records[0]?.progress, undefined);
    }
    before = page.nextBefore;
  }
  assert.equal(before, undefined);
  assert.equal(ids.size, 52);
}

it('pages more than fifty joins in list and detail without duplicates or gaps', joinPaging);
