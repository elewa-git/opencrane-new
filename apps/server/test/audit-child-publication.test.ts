/** @file Verify what an administrator can see in the audit history. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { Client } from 'minio/dist/esm/minio.mjs';
import type { FastifyRequest } from 'fastify';
import type { EventPayload } from '@opencrane/events-definitions/types';
import { sessionCookie, testAuthConfig } from '@opencrane/auth/testing/fixtures';
import { createStore } from '@opencrane/authz/client';
import { memberAuthorisation } from '@opencrane/authz/members';
import { databases, openfga } from '@opencrane/authz/testing';
import { natsFixture } from '@opencrane/event-store/testing';
import { getEventDefinition } from '@opencrane/events/event-lookup';
import { parseEventByType } from '@opencrane/events/parse';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { envelope } from '@opencrane/event-store/model-event';
import { createLogger } from '@opencrane/observability';
import { auditResponseSchema, auditDetailSchema } from '@opencrane/protocol-record-history';
import { auditTrail, readAudit, readAuditDetail } from '@opencrane/projections/audit';
import { connectMemberFeed, pgDb } from '@opencrane/projections/postgres';
import { conversations } from '@opencrane/projections/conversations';
import { members } from '@opencrane/projections/members';
import { ProjectionRunner } from '@opencrane/projections/runner';
import { rebuildAuditProjection } from '@opencrane/projections/audit-rebuild';
import { memoryScopeId } from '@opencrane/projections/memory-keys';
import { memoryProjection } from '@opencrane/projections/memory';
import { buildServer } from '../src/server.ts';

const config = { ...testAuthConfig(), expectedOrgId: 'org-test' };
const privateText = 'private-report-child-title-and-storage-key-canary';
const modernDelegationExample = {
  version: 1, delegationId: 'child', rootId: 'root', rootTurnId: 'root-turn',
  rootThreadId: 'root-thread', assistantId: 'assistant', computerId: 'computer', generation: 1,
  conversationId: 'child', requesterId: 'owner', payingGroupId: 'sales',
  parentTurnId: 'parent-turn', parentThreadId: 'parent-thread', turnId: 'child-turn',
  threadId: 'child-thread', spawnItemId: 'spawn', dataClass: 'private',
  scopes: { models: [], tools: [], resources: [], operations: [], destinations: [],
    connectionIds: [], profileIds: [] },
  computerAdmission: { eventId: 'admission', position: 1 },
} as const;
let nats: Awaited<ReturnType<typeof natsFixture>>;
let dbs: Awaited<ReturnType<typeof databases>>;
let fga: Awaited<ReturnType<typeof openfga>>;
let feed: Awaited<ReturnType<typeof connectMemberFeed>>;
let app: ReturnType<typeof buildServer>;
let runner: ProjectionRunner;
const memory = memoryProjection({ decrypt: refuseDecrypt });
let db: ReturnType<typeof pgDb>;
let auth: ReturnType<typeof memberAuthorisation>;
let logArguments: unknown[];

function refuseDecrypt(): never {
  throw new Error('Audit reads must not decrypt memory');
}

function headers(memberId: string) {
  const now = Math.floor(Date.now() / 1000);
  const session = { sub: memberId, orgId: 'org-test', roles: [], authTime: now, exp: now + 600 };
  return { cookie: sessionCookie(config, session).cookie };
}

async function append(subject: string, type: string, data: EventPayload, id: string) {
  let event: EventEnvelope;
  if (type.startsWith('delegation.') || type.startsWith('routine.')) {
    const actorId = z.object({ actorId: z.string().optional() }).parse(data).actorId ??
      'opencrane-server';
    const parsed = parseEventByType({ id, commandId: id, type, subject, silo: 'test', data,
      source: 'opencrane-server', time: '2026-10-15T12:00:00Z',
      principal: { kind: actorId === 'opencrane-server' ? 'system' : 'human', id: actorId },
      correlation: { conversation: privateText, turn: privateText } });
    if (!parsed.success) throw new Error('Invalid delegation fixture');
    event = parsed.event;
  } else {
    event = envelope('test', subject, type, data, `${privateText}-${id}`);
  }
  event.id = id;
  event.time = '2026-10-15T12:00:00Z';
  if (!type.startsWith('delegation.') && !type.startsWith('routine.')) {
    event.principal = { kind: 'human', id: 'owner' };
  }
  if (type === 'memory.maintenance_recorded') {
    const action = z.object({ action: z.string() }).parse(data).action;
    const scheduler = action === 'due' || action === 'missed';
    event.source = scheduler ? 'opencrane-nightly' : 'opencrane-server';
    event.principal = scheduler ? { kind: 'system', id: 'nightly-memory' } :
      { kind: 'system', id: 'opencrane-server' };
    event.correlation = { request: privateText, permit: privateText,
      approval: privateText, conversation: privateText, turn: privateText };
  }
  if (type === 'member.joined') event.principal = { kind: 'human', id: subject.slice(7) };
  if (type === 'conversation.child_result_published') {
    event.source = 'opencrane-server';
    event.correlation = { request: privateText, conversation: privateText,
      turn: privateText, permit: privateText, approval: privateText };
  }
  const expectedSequence = await nats.store.head(subject);
  const saved = await nats.store.append({ event, expectedSequence });
  expect(saved.status, JSON.stringify(saved)).toBe('appended');
  if (['member.joined', 'conversation.created', 'member.removed'].includes(type)) {
    await auth.handler.handle(event, db);
  }
  return event;
}

async function setup() {
  logArguments = [];
  nats = await natsFixture();
  dbs = await databases();
  fga = await openfga();
  db = pgDb(dbs.queue);
  auth = memberAuthorisation(await createStore(fga.apiUrl, 'test'));
  runner = new ProjectionRunner(db, nats.store,
    createLogger('audit-child-publication-test', { level: 'silent' }));
  await runner.initialise(members);
  await runner.initialise(conversations);
  await runner.initialise(auditTrail);
  await runner.initialise(memory);
  for (const memberId of ['owner', 'admin', 'reviewer', 'guest', 'child_reader']) {
    const role = memberId === 'owner' ? 'owner' : memberId === 'guest' ? 'member' : 'admin';
    await append(`member-${memberId}`, 'member.invited', {
      memberId, role, invitationId: `invite-${memberId}`, invitedBy: 'owner',
      email: `${memberId}@example.test`,
      invitedIdentity: { issuer: config.issuerUrl, sub: memberId },
      expiresAt: '2030-01-01T00:00:00Z',
    }, `invite-${memberId}`);
    await append(`member-${memberId}`, 'member.joined', {
      memberId, role, invitationId: `invite-${memberId}`,
      email: `${memberId}@example.test`, displayName: memberId,
      identity: { issuer: config.issuerUrl, sub: memberId },
    }, `join-${memberId}`);
  }
  const ownership = envelope('test', 'ownership-test', 'ownership.seeded', {
    ownerIds: ['owner'],
  });
  await nats.seed([ownership]);
  await auth.handler.handle(ownership, db);
  await append('conversation-parent', 'conversation.created', {
    conversationId: 'parent', createdBy: 'owner', mode: 'group', participantIds: ['owner', 'guest'],
  }, 'parent-created');
  await append('conversation-child', 'conversation.created', {
    conversationId: 'child', createdBy: 'admin', mode: 'group',
    participantIds: ['admin', 'child_reader'],
  }, 'child-created');
  await runner.run(members);
  await runner.run(conversations);
  await runner.run(auditTrail);
  await runner.run(memory);
  feed = await connectMemberFeed(String(dbs.queue.options.connectionString));
  expect(await feed.memberId('test', config.issuerUrl, 'owner')).toBe('owner');
  expect((await auth.check('owner', 'admin')).allowed).toBe(true);
  expect((await auth.check('admin', 'admin')).allowed).toBe(true);
  function unusedScan(): Promise<never> {
    return Promise.reject(new Error('The asset scanner must not start on a read'));
  }
  const shared = { silo: 'test', store: nats.store, db, feed, binding: auth.binding };
  const objects = new Client({ endPoint: '127.0.0.1' });
  app = buildServer(config, { audit: shared, memory: shared, memberReads: shared,
    files: { ...shared, objects, scan: unusedScan } });
  function captureErrors(request: FastifyRequest) {
    function recordError(...args: unknown[]) {
      logArguments.push(args);
    }
    vi.spyOn(request.log, 'error').mockImplementation(recordError);
    return Promise.resolve();
  }
  app.addHook('onRequest', captureErrors);
}

async function cleanup() {
  vi.restoreAllMocks();
  await app?.close();
  await feed?.close();
  await fga?.close();
  await dbs?.close();
  await nats?.close();
}
beforeEach(setup, 120_000);
afterEach(cleanup);

async function publish(id: string, withResult = true) {
  const data = {
    conversationId: 'parent', childConversationId: 'child', publishedBy: 'owner',
    publicationKind: withResult ? 'final' : 'interim',
    ...(withResult ? { resultEventId: 'child-result', resultPosition: 2, turnId: 'turn' } : {}),
    reviewDigest: 'a'.repeat(64), contentType: 'text',
    utterance: privateText,
  };
  await append('conversation-parent', 'conversation.child_result_published', data, id);
  await runner.run(auditTrail);
}

async function list(memberId: string, query = '?type=conversation') {
  return app.inject({ url: `/api/org/history${query}`, headers: headers(memberId) });
}
async function detail(memberId: string, id: string) {
  return app.inject({ url: `/api/org/history/${id}`, headers: headers(memberId) });
}

it('shows only independently permitted publication facts and a parent task link', async () => {
  await publish('publication');
  const before = await nats.store.head();
  const appends = vi.spyOn(nats.store, 'append');
  const readers: [string, string, string][] = [
    ['owner', 'parent', 'child'], ['admin', 'child', 'parent'],
  ];
  for (const [memberId, visibleId, hiddenId] of readers) {
    const response = await list(memberId);
    expect(response.statusCode, response.body).toBe(200);
    expect(response.body).not.toContain(privateText);
    expect(response.body).toContain(visibleId);
    expect(response.body).not.toContain(`"${hiddenId}"`);
    const page = auditResponseSchema.parse(response.json());
    expect(page.rows.filter(row => row.id === 'publication')).toHaveLength(1);
    expect(page.rows[0]?.requestId).toBeUndefined();
    expect(page.rows[0]?.permitId).toBeUndefined();
    const shown = await detail(memberId, 'publication');
    expect(shown.statusCode, shown.body).toBe(200);
    expect(shown.body).not.toContain(privateText);
    expect(shown.body).toContain(visibleId);
    expect(shown.body).not.toContain(`"${hiddenId}"`);
    const record = auditDetailSchema.parse(shown.json()).records[0]!;
    expect(record.type).toBe('conversation.child_result_published');
    expect(record).not.toHaveProperty('assetCount');
    if (memberId === 'owner') {
      expect(record).toMatchObject({ parentConversationId: 'parent',
        taskHref: '/workspace?conversation=parent' });
      expect(record.childConversationId).toBeUndefined();
      expect(record.resultEventId).toBeUndefined();
    } else {
      expect(record).toMatchObject({ childConversationId: 'child',
        resultEventId: 'child-result' });
      expect(record.parentConversationId).toBeUndefined();
      expect(record.taskHref).toBeUndefined();
    }
  }
  expect((await auth.conversation('owner', 'child', 'read')).allowed).toBe(false);
  const childHistory = await app.inject({ url: '/api/conversations/child/history',
    headers: headers('owner') });
  expect(childHistory.statusCode).toBe(403);
  const childAsset = await app.inject({
    url: '/api/conversations/child/files/view?path=uploads/child/file/report.txt',
    headers: headers('owner'),
  });
  expect(childAsset.statusCode).toBe(403);
  expect(childAsset.body).not.toContain(privateText);
  const restricted = await detail('reviewer', 'publication');
  expect(restricted.statusCode).toBe(200);
  const stub = auditDetailSchema.parse(restricted.json()).records[0]!;
  expect(stub.parentConversationId).toBeUndefined();
  expect(stub.childConversationId).toBeUndefined();
  expect(stub.resultEventId).toBeUndefined();
  expect(stub.publicationKind).toBeUndefined();
  expect(stub.actor).toBeUndefined();
  expect(stub.taskHref).toBeUndefined();
  expect(JSON.stringify(logArguments)).not.toContain(privateText);
  expect(await nats.store.head()).toBe(before);
  expect(appends).not.toHaveBeenCalled();
});

it('keeps a child publication out of a parent reader’s matching turn', async () => {
  await publish('publication');
  await append('decision-parent', 'decision.recorded', {
    requestId: 'parent-request', requesterId: 'guest', conversationId: 'parent',
    turnId: 'turn', route: 'mcp', outcome: 'allow', reason: 'policy_allow',
    contextDigest: '0'.repeat(64),
  }, 'parent-decision');
  await runner.run(auditTrail);
  expect((await auth.conversation('guest', 'parent', 'read')).allowed).toBe(true);
  expect((await auth.conversation('guest', 'child', 'read')).allowed).toBe(false);

  const projected = await readAudit(db, 'test', {
    conversationId: 'parent', requesterId: 'guest',
  });
  const decision = projected.rows.find(row => row.id === 'parent-decision');
  expect(decision).toBeDefined();
  expect(decision?.records.map(record => record.eventId)).toEqual(['parent-decision']);
  const publication = await readAuditDetail(db, 'test', 'publication', { limit: 1 });
  expect(publication?.records.map(record => record.eventId)).toEqual(['publication']);
  expect(publication?.nextBefore).toBeUndefined();
  const publicationContinuation = await readAuditDetail(db, 'test', 'publication', {
    before: publication!.records[0]!.position, limit: 1,
  });
  expect(publicationContinuation?.records).toEqual([]);

  const history = await app.inject({ url: '/api/conversations/parent/history',
    headers: headers('guest') });
  expect(history.statusCode, history.body).toBe(200);
  expect(history.body).not.toContain('child');
  const page = auditResponseSchema.parse(history.json());
  expect(page.rows.find(row => row.id === 'parent-decision')?.records)
    .toHaveLength(1);

  const detailResponse = await detail('owner', 'parent-decision');
  expect(detailResponse.statusCode, detailResponse.body).toBe(200);
  const detailPage = auditDetailSchema.parse(detailResponse.json());
  expect(detailPage.records.map(record => record.eventId)).toEqual(['parent-decision']);
});

it('hides child references when a publication reaches parent conversation history', async () => {
  await publish('publication');
  // Model an older projection that linked the publication to the parent reader.
  await db.query(`UPDATE audit_entries SET requester_id = $1
    WHERE silo = $2 AND event_id = $3`, ['guest', 'test', 'publication']);
  const projected = await readAudit(db, 'test', {
    conversationId: 'parent', requesterId: 'guest',
  });
  expect(projected.rows).toHaveLength(1);
  expect(projected.rows[0]?.records[0]).toMatchObject({
    childConversationId: 'child', resultEventId: 'child-result',
  });
  expect((await auth.conversation('guest', 'parent', 'read')).allowed).toBe(true);
  expect((await auth.conversation('guest', 'child', 'read')).allowed).toBe(false);

  const response = await app.inject({
    url: '/api/conversations/parent/history', headers: headers('guest'),
  });
  expect(response.statusCode, response.body).toBe(200);
  expect(response.body).not.toContain('"childConversationId":"child"');
  expect(response.body).not.toContain('child-result');
  const page = auditResponseSchema.parse(response.json());
  expect(page.rows).toHaveLength(1);
  expect(page.rows[0]?.id).toBe('publication');
  expect(page.rows[0]?.records[0]).toMatchObject({ parentConversationId: 'parent' });
  expect(page.rows[0]?.records[0]?.childConversationId).toBeUndefined();
  expect(page.rows[0]?.records[0]?.resultEventId).toBeUndefined();
});

it('returns a fixed error and logs no private publication text after a failed read', async () => {
  await publish('publication');
  vi.spyOn(db, 'query').mockRejectedValueOnce(new Error(privateText));
  const response = await list('owner');
  expect(response.statusCode).toBe(503);
  expect(response.body).toBe('{"status":"unavailable"}');
  expect(JSON.stringify(logArguments)).not.toContain(privateText);
});

it('rejects altered publication sources and payloads without logging private text', async () => {
  await publish('publication');
  const saved = (await nats.store.readEvent(await nats.store.head())).event;
  const publicationData = z.record(z.string(), z.unknown()).parse(saved.data);
  const invalidEvents: EventEnvelope[] = [
    { ...saved, source: 'other' },
    { ...saved, subject: 'conversation-child' },
    { ...saved, principal: { kind: 'human', id: 'admin' } },
    { ...saved, data: { ...publicationData, publishedBy: 'admin' } },
    { ...saved, data: { ...publicationData, publicationKind: 'unknown' } },
  ];
  for (const event of invalidEvents) {
    await expect(auditTrail.apply(db, event, 999))
      .rejects.toThrow('Invalid publication audit event');
  }
  expect(JSON.stringify(logArguments)).not.toContain(privateText);
  const history = await list('owner');
  expect(history.statusCode, history.body).toBe(200);
  expect(auditResponseSchema.parse(history.json()).rows).toHaveLength(1);
});

it('keeps one row across duplicate publication and replay, with stable position paging', async () => {
  await publish('publication');
  await auditTrail.apply(db, (await nats.store.readEvent(await nats.store.head())).event,
    await nats.store.head());
  await publish('publication-two', false);
  const first = await list('owner', '?type=conversation&limit=1');
  expect(first.statusCode, first.body).toBe(200);
  const firstPage = auditResponseSchema.parse(first.json());
  expect(firstPage.rows).toHaveLength(1);
  const second = await list('owner', `?type=conversation&limit=1&before=${firstPage.nextBefore}`);
  const secondPage = auditResponseSchema.parse(second.json());
  expect(secondPage.rows).toHaveLength(1);
  expect(new Set([...firstPage.rows, ...secondPage.rows].map(row => row.id)).size).toBe(2);
  const before = await list('owner');
  const appends = vi.spyOn(nats.store, 'append');
  await rebuildAuditProjection(db, nats.store,
    createLogger('audit-child-publication-replay', { level: 'silent' }), { verify: true });
  const after = await list('owner');
  expect(after.json()).toEqual(before.json());
  expect(appends).not.toHaveBeenCalled();
  expect(after.body).not.toContain(privateText);
  const unknown = auditDetailSchema.parse((await detail('owner', 'publication-two')).json());
  expect(unknown.records[0]?.resultEventId).toBeUndefined();
  expect(unknown.records[0]?.status).toBe('recorded');
});

it('refuses detail after membership removal even with an old cursor', async () => {
  await publish('publication');
  const old = auditResponseSchema.parse((await list('admin')).json());
  expect(old.rows).toHaveLength(1);
  await append('member-admin', 'member.removed', {
    memberId: 'admin', removedBy: 'owner', reason: 'access_removed',
  }, 'remove-admin');
  const response = await detail('admin', 'publication');
  expect(response.statusCode).toBe(403);
  expect(response.body).not.toContain(privateText);
  const continued = await list('admin', `?type=conversation&before=${old.rows[0]!.records[0]!.position}`);
  expect(continued.statusCode).toBe(403);
});

type DelegationStartOverrides = {
  rootId?: string;
  assistantId?: string;
  generation?: number;
};

async function delegation(id: string, conversationId: string, parentDelegationId?: string,
  overrides: DelegationStartOverrides = {}) {
  const data = { ...modernDelegationExample, delegationId: id, conversationId,
    rootId: 'private-root', assistantId: 'private-assistant',
    parentDelegationId, turnId: `${id}-turn`, threadId: `${id}-thread`,
    computerAdmission: { eventId: `${id}-admission`, position: 2 }, ...overrides };
  await append(`delegation-${id}`, 'delegation.started', data, `${id}-start`);
}

async function finishDelegation(id: string, outcome: 'completed' | 'failed' | 'cancelled') {
  const data = { version: 1, delegationId: id, outcome,
    ...(outcome === 'cancelled' ? { reason: 'root_stopped' } : {}),
    terminalEvidence: { eventId: `${id}-terminal`, position: 3 },
    resultReference: { eventId: `${id}-private-result`, position: 4 } };
  await append(`delegation-${id}`, 'delegation.completed', data, `${id}-outcome`);
  await runner.run(auditTrail);
}

it('keeps execution and unresolved money separate across terminal outcomes', async () => {
  await delegation('parent-task', 'parent');
  await delegation('child-task', 'child', 'parent-task');
  await finishDelegation('child-task', 'completed');
  const first = await list('admin', '?type=delegation');
  expect(first.statusCode, first.body).toBe(200);
  const completed = auditResponseSchema.parse(first.json()).rows[0]!.records[0]!;
  expect(completed).toMatchObject({ executionOutcome: 'completed', moneyStatus: 'unavailable',
    effectStatus: 'unavailable',
    joinStatus: 'current', delegationId: 'child-task', startEventId: 'child-task-start',
    taskHref: '/workspace?conversation=child' });
  expect(completed.startPosition).toBeGreaterThan(0);
  const linkedDetail = await detail('admin', auditResponseSchema.parse(first.json()).rows[0]!.id);
  expect(linkedDetail.statusCode, linkedDetail.body).toBe(200);
  expect(first.body).not.toContain(privateText);
  expect(first.body).not.toContain('private-result');
  for (const [id, outcome] of [['failed-task', 'failed'], ['stopped-task', 'cancelled']] as const) {
    await delegation(id, 'child');
    await finishDelegation(id, outcome);
    const response = await detail('admin', `${id}-outcome`);
    const record = auditDetailSchema.parse(response.json()).records[0]!;
    expect(record.executionOutcome).toBe(outcome);
    if (outcome === 'cancelled') expect(record.executionReason).toBe('root_stopped');
    expect(record.moneyStatus).toBe('unavailable');
  }
});

it('shows one neutral child placeholder unless its own conversation is readable', async () => {
  await delegation('parent-task', 'parent');
  await delegation('child-task', 'child', 'parent-task');
  await finishDelegation('child-task', 'failed');
  const parentOnly = await detail('owner', 'child-task-outcome');
  const parentList = await list('owner', '?type=delegation');
  expect(parentList.body).not.toContain('"delegationId":"child-task"');
  expect(parentList.body).not.toContain('private-assistant');
  const parentRecord = auditDetailSchema.parse(parentOnly.json()).records[0]!;
  expect(parentRecord.delegationAccess).toBe('restricted');
  expect(parentRecord.startEventId).toBeUndefined();
  expect(parentOnly.body).not.toContain('"delegationId":"child-task"');
  expect(parentOnly.body).not.toContain('private-assistant');
  const childOnly = await detail('admin', 'child-task-outcome');
  const childRecord = auditDetailSchema.parse(childOnly.json()).records[0]!;
  expect(childRecord.delegationId).toBe('child-task');
  expect(childRecord.parentDelegationId).toBeUndefined();
  expect(childRecord.rootId).toBeUndefined();
  expect(childRecord.taskHref).toBe('/workspace?conversation=child');
  const neither = await detail('reviewer', 'child-task-outcome');
  const neitherRecord = auditDetailSchema.parse(neither.json()).records[0]!;
  expect(neitherRecord.delegationAccess).toBe('restricted');
  expect(neither.body).not.toContain('"delegationId":"child-task"');
  expect(JSON.stringify(logArguments)).not.toContain(privateText);
});

it('finds delegation rows by their returned public id without revealing restricted ids', async () => {
  await delegation('parent-task', 'parent');
  await delegation('child-task', 'child', 'parent-task');
  await finishDelegation('child-task', 'completed');

  for (const memberId of ['owner', 'admin']) {
    const listed = await list(memberId, '?type=delegation');
    expect(listed.statusCode, listed.body).toBe(200);
    const listedPage = auditResponseSchema.parse(listed.json());
    expect(listedPage.rows).toHaveLength(1);
    const publicId = listedPage.rows[0]!.id;
    expect(publicId).toMatch(/^[a-f0-9]{64}$/u);
    expect(publicId).not.toBe('child-task-outcome');

    const found = await list(memberId, `?type=delegation&reference=${publicId}`);
    expect(found.statusCode, found.body).toBe(200);
    const foundPage = auditResponseSchema.parse(found.json());
    expect(foundPage.rows).toEqual(listedPage.rows);
    const shown = await detail(memberId, publicId);
    expect(shown.statusCode, shown.body).toBe(200);
    expect(auditDetailSchema.parse(shown.json()).id).toBe(publicId);
    if (memberId === 'owner') {
      expect(found.body).not.toContain('child-task');
      expect(shown.body).not.toContain('child-task');
    }
  }
});

it('leaves a saved child unavailable when its parent is missing or has different ancestry', async () => {
  await delegation('missing-child', 'child', 'missing-parent');
  await finishDelegation('missing-child', 'completed');
  const missing = await detail('admin', 'missing-child-outcome');
  expect(missing.statusCode, missing.body).toBe(200);
  const missingRecord = auditDetailSchema.parse(missing.json()).records[0]!;
  expect(missingRecord.joinStatus).toBe('unavailable');
  expect(missingRecord.taskHref).toBeUndefined();
  expect(missingRecord.startEventId).toBeUndefined();

  const mismatches: { name: string; overrides: DelegationStartOverrides }[] = [
    { name: 'root', overrides: { rootId: 'different-root' } },
    { name: 'assistant', overrides: { assistantId: 'different-assistant' } },
    { name: 'generation', overrides: { generation: 2 } },
  ];
  for (const mismatch of mismatches) {
    const parentId = `${mismatch.name}-parent`;
    const childId = `${mismatch.name}-child`;
    await delegation(parentId, 'parent', undefined, mismatch.overrides);
    await delegation(childId, 'child', parentId);
    await finishDelegation(childId, 'completed');
    const response = await detail('admin', `${childId}-outcome`);
    expect(response.statusCode, response.body).toBe(200);
    const record = auditDetailSchema.parse(response.json()).records[0]!;
    expect(record.joinStatus).toBe('unavailable');
    expect(record.taskHref).toBeUndefined();
    expect(record.startEventId).toBeUndefined();
  }
});

it('keeps missing delegation joins unavailable and two equal-time outcomes stable', async () => {
  await finishDelegation('orphan', 'completed');
  await delegation('parent-task', 'parent');
  await delegation('child-task', 'child', 'parent-task');
  await finishDelegation('child-task', 'cancelled');
  const first = await list('admin', '?type=delegation&limit=1');
  const page = auditResponseSchema.parse(first.json());
  const second = await list('admin', `?type=delegation&limit=1&before=${page.nextBefore}`);
  expect(new Set([...page.rows, ...auditResponseSchema.parse(second.json()).rows]
    .map(row => row.id)).size).toBe(2);
  const orphan = await detail('admin', 'orphan-outcome');
  const record = auditDetailSchema.parse(orphan.json()).records[0]!;
  expect(record.joinStatus).toBe('unavailable');
  expect(record.taskHref).toBeUndefined();
});

it('deduplicates delegation delivery and replays without work or extra appends', async () => {
  await delegation('child-task', 'child');
  await finishDelegation('child-task', 'completed');
  const saved = (await nats.store.readEvent(await nats.store.head())).event;
  await auditTrail.apply(db, saved, await nats.store.head());
  const before = await list('admin', '?type=delegation');
  expect(auditResponseSchema.parse(before.json()).rows).toHaveLength(1);
  const appendSpy = vi.spyOn(nats.store, 'append');
  await rebuildAuditProjection(db, nats.store,
    createLogger('delegation-replay', { level: 'silent' }), { verify: true });
  expect((await list('admin', '?type=delegation')).json()).toEqual(before.json());
  expect(appendSpy).not.toHaveBeenCalled();
});

it('refuses a removed admin on delegation pages and details', async () => {
  await delegation('child-task', 'child');
  await finishDelegation('child-task', 'failed');
  const page = auditResponseSchema.parse((await list('admin', '?type=delegation')).json());
  await append('member-admin', 'member.removed', {
    memberId: 'admin', removedBy: 'owner', reason: 'access_removed',
  }, 'remove-admin-delegation');
  const detailResponse = await detail('admin', page.rows[0]!.id);
  const continuation = await list('admin', `?type=delegation&before=${page.rows[0]!.records[0]!.position}`);
  expect(detailResponse.statusCode).toBe(403);
  expect(continuation.statusCode).toBe(403);
  expect(detailResponse.body).not.toContain(privateText);
});

it('rejects altered delegation evidence without echoing private fields', async () => {
  await delegation('child-task', 'child');
  const saved = (await nats.store.readEvent(await nats.store.head())).event;
  const changed = { ...saved, data: { ...z.record(z.string(), z.unknown()).parse(saved.data),
    resultText: privateText } };
  await expect(auditTrail.apply(db, changed, 999))
    .rejects.toThrow('Invalid delegation audit event');
  expect(JSON.stringify(logArguments)).not.toContain(privateText);
  expect((await list('admin', '?type=delegation')).body).not.toContain(privateText);
});

it('leaves older delegation formats out of modern history', async () => {
  const legacy = envelope('test', 'delegation-old', 'delegation.started', {
    delegationId: 'old', parentComputerId: 'parent', childComputerId: 'child',
    rootBudgetId: 'budget',
  });
  await auditTrail.apply(db, legacy, 999);
  const response = await list('admin', '?type=delegation');
  expect(auditResponseSchema.parse(response.json()).rows).toHaveLength(0);
});

const scopeId = memoryScopeId('test', 'person', 'owner');
const nightReferenceByDate: Record<string, string> = {
  '2026-10-15': '7f6a9d0e4c329b817f6a9d0e4c329b81',
  '2026-10-16': '8c2d4a6e5f109b738c2d4a6e5f109b73',
};

function deterministicNightId(memberId: string, date: string): string {
  const memberScope = memoryScopeId('test', 'person', memberId);
  const fields = JSON.stringify(['test', memberScope, date]);
  return createHash('sha256').update(fields).digest('hex');
}

async function maintenance(id: string, action: 'due' | 'prepared' | 'refused' | 'missed',
  date = '2026-10-15') {
  const reason = action === 'refused' ? 'access_denied' :
    action === 'missed' ? 'window_missed' : null;
  const data = {
    scopeId, nightId: deterministicNightId('owner', date),
    scopeKind: 'person', publicReference: nightReferenceByDate[date],
    batchKey: 'b'.repeat(64), inputRevision: 'c'.repeat(64), date, bindingRevision: 1,
    memberId: 'owner', acceptedCapCents: 100,
    intendedAt: `${date}T02:00:00.000Z`, selectedAt: `${date}T02:01:00.000Z`,
    inputRefs: [
      { memoryId: `corrected-${privateText}`, revision: 2, expiresAt: null, position: 1 },
      { memoryId: `forgotten-${privateText}`, revision: 3, expiresAt: null, position: 2 },
    ], action, reason,
    ...(action === 'prepared' ? { rootId: 'd'.repeat(64), model: 'model',
      providerId: 'provider' } : {}),
  };
  await append(`scope-${scopeId}`, 'memory.maintenance_recorded', data, id);
  await runner.run(auditTrail);
  await runner.run(memory);
}

it('shows one safe nightly row and checks the personal task link', async () => {
  const originalNightId = deterministicNightId('owner', '2026-10-15');
  await maintenance(originalNightId, 'prepared');
  const owner = await list('owner', '?type=memory');
  const admin = await list('admin', '?type=memory');
  const overview = await app.inject({ url: '/api/org/overview', headers: headers('admin') });
  expect(owner.statusCode).toBe(200);
  expect(admin.statusCode).toBe(200);
  expect(overview.statusCode).toBe(200);
  expect(owner.body).not.toContain(privateText);
  expect(admin.body).not.toContain(privateText);
  const ownerRow = auditResponseSchema.parse(owner.json()).rows[0]!;
  const adminRow = auditResponseSchema.parse(admin.json()).rows[0]!;
  expect(ownerRow.id).toBe(nightReferenceByDate['2026-10-15']);
  expect(ownerRow.records[0]?.taskHref).toBe(`/api/memory/${scopeId}/maintenance`);
  const ownStatus = await app.inject({ url: ownerRow.records[0]!.taskHref!,
    headers: headers('owner') });
  expect(ownStatus.statusCode, ownStatus.body).toBe(200);
  expect(ownStatus.body).toContain('binding');
  expect(adminRow.records[0]?.taskHref).toBeUndefined();
  expect(admin.body).not.toContain(scopeId);
  expect(admin.body).not.toContain('owner');
  expect(admin.body).not.toContain('d'.repeat(64));
  const knownMembers = ['owner', 'admin', 'reviewer', 'guest', 'child_reader'];
  for (const knownMember of knownMembers) {
    const candidateNightId = deterministicNightId(knownMember, '2026-10-15');
    expect(admin.body).not.toContain(candidateNightId);
    expect(overview.body).not.toContain(candidateNightId);
  }
  const commandDigest = createHash('sha256').update(originalNightId).digest('hex');
  expect(admin.body).not.toContain(commandDigest);
  expect(ownerRow.outcome).toBe('unknown');
  expect(ownerRow.records[0]?.amountCents).toBeUndefined();
  expect(ownerRow.records[0]?.maintenanceAllowanceCents).toBe(100);
  expect((await detail('admin', ownerRow.id)).body).not.toContain(scopeId);
  expect((await detail('admin', originalNightId)).statusCode).toBe(404);
  expect((await list('admin', `?reference=${originalNightId}`)).json())
    .toMatchObject({ rows: [] });
  expect((await detail('owner', ownerRow.id)).body).not.toContain(privateText);
  const saved = (await nats.store.readEvent(await nats.store.head())).event;
  await auditTrail.apply(db, saved, await nats.store.head());
  expect(auditResponseSchema.parse((await list('owner', '?type=memory')).json()).rows)
    .toHaveLength(1);
  const appendSpy = vi.spyOn(nats.store, 'append');
  await rebuildAuditProjection(db, nats.store,
    createLogger('maintenance-replay', { level: 'silent' }), { verify: true });
  expect((await list('owner', '?type=memory')).json()).toEqual(owner.json());
  expect(appendSpy).not.toHaveBeenCalled();
  expect(JSON.stringify(logArguments)).not.toContain(privateText);
});

it('keeps equal-time memory pages in saved order after rebuilding', async () => {
  await maintenance('night-old', 'missed');
  await maintenance('night-new', 'prepared', '2026-10-16');
  const first = auditResponseSchema.parse((await list('owner', '?type=memory&limit=1')).json());
  const second = auditResponseSchema.parse((await list('owner',
    `?type=memory&limit=1&before=${first.nextBefore}`)).json());
  const ids = [first.rows[0]?.id, second.rows[0]?.id];
  expect(ids).toEqual([nightReferenceByDate['2026-10-16'],
    nightReferenceByDate['2026-10-15']]);
  await rebuildAuditProjection(db, nats.store,
    createLogger('maintenance-page-replay', { level: 'silent' }), { verify: true });
  const rebuilt = auditResponseSchema.parse((await list('owner', '?type=memory&limit=2')).json());
  expect(rebuilt.rows.map(record => record.id)).toEqual(ids);
});

it('rejects a spoofed nightly actor without logging its private references', async () => {
  await maintenance('valid-night', 'due');
  const saved = (await nats.store.readEvent(await nats.store.head())).event;
  const spoofedKind = { ...saved, id: 'spoofed-kind',
    principal: { kind: 'human' as const, id: 'nightly-memory' } };
  await expect(auditTrail.apply(db, spoofedKind, 999))
    .rejects.toThrow('Invalid maintenance audit event');
  const spoofedId = { ...saved, id: 'spoofed-id',
    principal: { kind: 'system' as const, id: 'admin' } };
  await expect(auditTrail.apply(db, spoofedId, 1000))
    .rejects.toThrow('Invalid maintenance audit event');
  expect((await list('admin', '?type=memory')).body).not.toContain(privateText);
  expect(JSON.stringify(logArguments)).not.toContain(privateText);
});

it('skips valid shared memory receipts and continues with later audit history', async () => {
  await maintenance('personal-intent', 'due');
  const personal = (await nats.store.readEvent(await nats.store.head())).event;
  for (const kind of ['group', 'assistant_notes'] as const) {
    const sharedScope = memoryScopeId('test', kind, `shared-${kind}`);
    const shared = { ...personal, id: `shared-${kind}`, subject: `scope-${sharedScope}`,
      data: { ...z.record(z.string(), z.unknown()).parse(personal.data),
        scopeId: sharedScope, scopeKind: kind, memberId: 'owner' } };
    const parsed = parseEventByType(shared);
    expect(parsed.success).toBe(true);
    const expectedSequence = await nats.store.head(shared.subject);
    expect((await nats.store.append({ event: shared, expectedSequence })).status)
      .toBe('appended');
  }
  const legacyData = z.record(z.string(), z.unknown()).parse(personal.data);
  delete legacyData['scopeKind'];
  delete legacyData['publicReference'];
  const legacy = { ...personal, id: 'legacy-night', data: legacyData };
  const legacySequence = await nats.store.head(legacy.subject);
  expect((await nats.store.append({ event: legacy, expectedSequence: legacySequence })).status)
    .toBe('appended');
  await append('member-late', 'member.invited', {
    memberId: 'late', role: 'member', invitationId: 'invite-late', invitedBy: 'owner',
    email: 'late@example.test',
    invitedIdentity: { issuer: config.issuerUrl, sub: 'late' },
    expiresAt: '2030-01-01T00:00:00Z',
  }, 'invite-late');
  await runner.run(auditTrail);
  const response = await list('admin', '?type=member');
  expect(response.statusCode).toBe(200);
  expect(response.body).toContain('invite-late');
  expect(response.body).not.toContain('shared-group');
  expect(response.body).not.toContain('shared-assistant_notes');
  expect(response.body).not.toContain('legacy-night');
  await rebuildAuditProjection(db, nats.store,
    createLogger('shared-maintenance-replay', { level: 'silent' }), { verify: true });
  expect((await list('admin', '?type=member')).json()).toEqual(response.json());
});

it('removes a stale task link when the saved scope is missing', async () => {
  await maintenance('night-without-scope', 'prepared');
  const injectedLink = `/api/memory/${scopeId}/maintenance`;
  await db.query(`UPDATE audit_entries SET metadata =
    (metadata - 'maintenanceScopeId') || jsonb_build_object('taskHref', $1::text)
    WHERE silo = 'test' AND event_id = 'night-without-scope'`, [injectedLink]);
  const owner = auditResponseSchema.parse((await list('owner', '?type=memory')).json());
  const admin = auditResponseSchema.parse((await list('admin', '?type=memory')).json());
  expect(owner.rows[0]?.records[0]?.taskHref).toBeUndefined();
  expect(admin.rows[0]?.records[0]?.taskHref).toBeUndefined();
  expect(admin.rows[0]?.records[0]?.maintenanceRootId).toBeUndefined();
  expect(admin.rows[0]?.records[0]?.maintenanceMemberId).toBeUndefined();
});

it('keeps one row for a pending night and its result, without granting a reader access', async () => {
  await maintenance('night-due', 'due');
  await maintenance('night-refused', 'refused');
  await maintenance('second-result', 'prepared');
  await maintenance('late-due', 'due');
  const owner = auditResponseSchema.parse((await list('owner', '?type=memory')).json());
  expect(owner.rows).toHaveLength(1);
  expect(owner.rows[0]?.id).toBe(nightReferenceByDate['2026-10-15']);
  expect(owner.rows[0]?.records[0]?.maintenanceAction).toBe('refused');
  expect(owner.rows[0]?.outcome).toBe('not_dispatched');
  const querySpy = vi.spyOn(db, 'query');
  const overviewReply = await app.inject({ url: '/api/org/overview', headers: headers('owner') });
  expect(overviewReply.statusCode, overviewReply.body).toBe(200);
  let memoryQueryFound = false;
  for (const [sql] of querySpy.mock.calls) {
    if (typeof sql === 'string' &&
        sql.includes("event_type = 'memory.maintenance_recorded'")) {
      expect(sql).toContain('LIMIT 51');
      memoryQueryFound = true;
    }
  }
  expect(memoryQueryFound).toBe(true);
  const overview = z.object({ rows: z.array(z.object({ source: z.string(), id: z.string() })) })
    .parse(overviewReply.json());
  const memoryTasks = overview.rows.filter(isMemoryTask);
  expect(memoryTasks.map(task => task.id)).toEqual([nightReferenceByDate['2026-10-15']]);
  const foreign = await list('guest', '?type=memory');
  expect(foreign.statusCode).toBe(403);
  const link = owner.rows[0]?.records[0]?.taskHref;
  expect(link).toBeTruthy();
  const inaccessible = await app.inject({ url: link!, headers: headers('admin') });
  expect(inaccessible.statusCode).not.toBe(200);
  expect(inaccessible.body).not.toContain(privateText);
  await append('member-admin', 'member.removed', {
    memberId: 'admin', removedBy: 'owner', reason: 'access_removed',
  }, 'remove-admin-after-night');
  expect((await list('admin', '?type=memory')).statusCode).toBe(403);
  expect((await detail('admin', 'night-refused')).statusCode).toBe(403);
});

function isMemoryTask(row: { source: string }): boolean {
  return row.source === 'memory';
}

it('shows only safe routine metadata to two owners and an admin, then refuses removal', async () => {
  const dueDefinition = getEventDefinition('routine.due');
  const stopDefinition = getEventDefinition('routine.run_stop_requested');
  if (!dueDefinition || !stopDefinition) throw new Error('Routine examples unavailable');
  const due = z.record(z.string(), z.unknown()).parse(dueDefinition.example);
  const stop = z.record(z.string(), z.unknown()).parse(stopDefinition.example);
  const originalDefinition = z.record(z.string(), z.unknown()).parse(due['definition']);
  for (const [routineId, routineOwnerId, occurrenceId] of [
    ['first', 'owner', 'first-slot'], ['second', 'admin', 'second-slot'],
  ]) {
    await append(`routine-${routineId}`, 'routine.due', {
      ...due, routineId, occurrenceId,
      definition: { ...originalDefinition, ownerId: routineOwnerId },
    }, `due-${routineId}`);
  }
  await append('routine-first', 'routine.run_stop_requested', {
    ...stop, routineId: 'first', occurrenceId: 'first-slot', actorId: 'owner',
  }, 'stop-first');
  await runner.run(auditTrail);
  for (const memberId of ['owner', 'admin', 'reviewer']) {
    const response = await list(memberId, '?family=routines');
    expect(response.statusCode, response.body).toBe(200);
    const page = auditResponseSchema.parse(response.json());
    expect(page.rows).toHaveLength(2);
    expect(page.rows.some(row => row.records.some(record =>
      record.actor?.kind === 'person' && record.actor.id === 'owner'))).toBe(true);
    expect(response.body).not.toContain('ZmFrZS1jaXBoZXJ0ZXh0');
    expect(response.body).not.toContain('orders:read');
    expect(response.body).not.toContain(privateText);
    expect(response.body).not.toContain('routineId');
    expect(response.body).not.toContain('routineOwnerId');
  }
  expect((await list('guest', '?family=routines')).statusCode).toBe(403);
  await append('member-admin', 'member.removed', {
    memberId: 'admin', removedBy: 'owner', reason: 'access_removed',
  }, 'remove-admin-after-routine');
  expect((await list('admin', '?family=routines')).statusCode).toBe(403);
});
