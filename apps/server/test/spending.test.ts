import { setTimeout as delay } from 'node:timers/promises';
import { z } from 'zod';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { sessionCookie, testAuthConfig } from '@opencrane/auth/testing/fixtures';
import { createStore } from '@opencrane/authz/client';
import { memberAuthorisation } from '@opencrane/authz/members';
import { databases, openfga } from '@opencrane/authz/testing';
import { appendEvent, event, natsFixture } from '@opencrane/event-store/testing';
import { getEventDefinition } from '@opencrane/events/event-lookup';
import { BudgetActor } from '@opencrane/models/budget-actor';
import { budgets, type SpendingCall } from '@opencrane/models/accounting';
import {
  initialiseBudgetProjection,
  rebuildBudgetProjection,
} from '@opencrane/models/budget-projection';
import { priceTableId } from '@opencrane/models-pricing';
import { createLogger } from '@opencrane/observability';
import { spendingCallsResponseSchema } from '@opencrane/protocol-models-spending/responses';
import { budgetSummarySchema } from '@opencrane/protocol-models-budgets';
import { pgDb } from '@opencrane/projections/postgres';
import { ProjectionRunner } from '@opencrane/projections/runner';
import { buildServer } from '../src/server.ts';
import { loadSource } from '../src/overview/routes.ts';
import type { OverviewRow } from '@opencrane/admin-overview/types';
import type { IntegrationOptions } from '../src/integrations/routes.ts';

const config = testAuthConfig({ expectedOrgId: 'org-acme' });
const logger = createLogger('spending-test', { level: 'silent' });
let nats: Awaited<ReturnType<typeof natsFixture>>;
let fga: Awaited<ReturnType<typeof openfga>>;
let dbs: Awaited<ReturnType<typeof databases>>;
let options: IntegrationOptions;
let app: ReturnType<typeof buildServer>;
let runner: ProjectionRunner;
let actor: BudgetActor;
let clock = new Date('2026-10-31T23:59:00.000Z');
let serial = 0;
let upstreamCalls = 0;
const expected: Omit<SpendingCall, 'silo'>[] = [];
type Page = { rows: typeof expected; next: string | null; sequence: number; generation: number };
function now() {
  return clock;
}
function memberId(_silo: string, _issuer: string, sub: string) {
  return Promise.resolve(sub);
}
function noCalls(): Promise<never> {
  upstreamCalls += 1;
  throw new Error('GET must not call tools or models');
}

async function beginCall(index: number, writer = actor) {
  const payingGroupId = index % 3 === 0 ? 'sales' : 'support';
  const assistantId = index % 3 === 2 ? 'support-assistant' : 'sales-assistant';
  const call = { model: 'gpt-6-luna', priceTableId, payingGroupId, assistantId,
    computerId: 'private-computer', requesterId: 'owner', conversationId: 'private-chat',
    turnId: 'private-turn', threadId: 'private-thread', contextDigest: '0'.repeat(64) };
  const reservationId = await writer.beginCall(call);
  const reservedAt = clock.toISOString();
  const day = reservedAt.slice(0, 10);
  const month = reservedAt.slice(0, 7);
  return { reservationId, permitId: reservationId, payingGroupId, assistantId,
    position: await nats.store.head('budget-acme'), reservedAt, day, month,
    heldCents: 0, settledCents: null, evidence: 'held' };
}
async function initialise() {
  nats = await natsFixture();
  fga = await openfga();
  dbs = await databases();
  const database = pgDb(dbs.queue);
  const binding = await createStore(fga.apiUrl, 'acme');
  options = { silo: 'acme', binding, store: nats.store, modelDb: database,
    feed: { memberId }, catalogue: { rows: noCalls, tools: noCalls } };
  const auth = memberAuthorisation(binding);
  for (const [id, role] of [['owner', 'owner'], ['admin', 'admin'], ['member', 'member'],
    ['removed', 'admin'], ['denied', 'admin'], ['demote', 'admin'], ['revoke', 'admin'],
    ['demote-failed', 'admin'], ['revoke-failed', 'admin']]) {
    const { event: joined } = await appendEvent(nats.store, {
      silo: 'acme', subject: `member-${id}`,
      type: 'member.joined', data: {
        memberId: id, role, email: `${id}@example.test`, displayName: id,
      },
      id: `spending-${++serial}`, principal: { kind: 'human', id: 'owner' }
    });
    if (id !== 'denied') await auth.handler.handle(joined, database);
  }
  await appendEvent(nats.store, {
    silo: 'acme', subject: 'member-removed',
    type: 'member.removed', data: { memberId: 'removed', removedBy: 'owner' },
    id: `spending-${++serial}`, principal: { kind: 'human', id: 'owner' }
  });
  actor = new BudgetActor(nats.store, 'acme', now);
  await actor.start(20_000, 20_000, 'sales');
  for (let index = 0; index < 63; index++) {
    if (index === 33) clock = new Date('2026-11-01T00:00:00.000Z');
    const row = await beginCall(index);
    expected.push({ ...row, evidence: 'held' });
  }
  const foreign = new BudgetActor(nats.store, 'other', now);
  await foreign.start(1000, 1000, 'sales');
  await beginCall(0, foreign);
  await initialiseBudgetProjection(database, nats.reader, logger);
  runner = new ProjectionRunner(database, nats.reader, logger);
  app = buildServer(config, { integrations: options, memberReads: {
    silo: 'acme', binding, store: nats.store, db: database, feed: { memberId },
  } });
}
async function close() {
  await app?.close();
  await dbs?.close();
  await fga?.close();
  await nats?.close();
}
function request(query = '', sub = 'owner', orgId = 'org-acme', server = app) {
  const session = { sub, orgId, roles: [], authTime: 1790856000, exp: 2000000000 };
  const headers = { cookie: sessionCookie(config, session).cookie };
  return server.inject({ method: 'GET', url: `/api/org/spending?${query}`, headers });
}
async function page(query = '', sub = 'owner') {
  const response = await request(query, sub);
  expect(response.statusCode).toBe(200);
  expect(response.headers['cache-control']).toBe('no-store');
  return spendingCallsResponseSchema.parse(response.json());
}
beforeAll(initialise, 120_000);
afterAll(close);

async function pagesCalls(sub: string) {
  const before = await nats.store.head();
  const state = structuredClone(actor.state);
  const found: Page['rows'] = [];
  let continuation = '';
  do {
    const result = await page(continuation, sub);
    expect(result.rows.length).toBeLessThanOrEqual(20);
    expect(result.sequence).toBe(before);
    expect(result.generation).toBeGreaterThanOrEqual(0);
    found.push(...result.rows);
    continuation = result.next ? `continuation=${result.next}` : '';
  } while (continuation);
  expect(found).toEqual(expected);
  expect(await nats.store.head()).toBe(before);
  expect(actor.state).toEqual(state);
  expect(upstreamCalls).toBe(0);
}
it.each(['owner', 'admin'])('pages 63 mixed calls with stable positions as %s', pagesCalls);

async function checkEffectReports(expectedStatus: 200 | 503)
{
  const session = { sub: 'owner', orgId: 'org-acme', roles: [], authTime: 1790856000,
    exp: 2000000000 };
  const headers = { cookie: sessionCookie(config, session).cookie };
  const reports = ['/api/org/spending/effects', '/api/org/spending/current-effects'];
  for (const url of reports)
  {
    const read = { method: 'GET' as const, url, headers };
    const response = await app.inject(read);
    expect(response.statusCode).toBe(expectedStatus);
  }
}

async function spendingPositions()
{
  const previous = await page('limit=1');
  const joined = {
    silo: 'acme',
    subject: 'member-later',
    type: 'member.joined' as const,
    data: { memberId: 'later', role: 'member', email: 'later@example.test', displayName: 'Later' },
    id: `spending-${++serial}`,
    principal: { kind: 'human' as const, id: 'owner' },
  };
  await appendEvent(nats.store, joined);
  try
  {
    const calls = await page('limit=1');
    expect(calls).toEqual(previous);
    await checkEffectReports(503);
  }
  finally
  {
    await runner.run(budgets);
  }
  await checkEffectReports(200);
}
it('keeps calls available while both effect reports wait for global progress', spendingPositions);

async function filtersCompose() {
  for (const filters of [{ payingGroupId: 'sales' }, { assistantId: 'sales-assistant' },
    { payingGroupId: 'support', assistantId: 'sales-assistant' }]) {
    function matches(row: Page['rows'][number]) {
      return (!filters.payingGroupId || row.payingGroupId === filters.payingGroupId) &&
        (!filters.assistantId || row.assistantId === filters.assistantId);
    }
    const query = new URLSearchParams({ ...filters, limit: '50' }).toString();
    expect((await page(query)).rows).toEqual(expected.filter(matches));
  }
}
it('composes payer and assistant filters without foreign rows', filtersCompose);
async function monthPages() {
  const before = await nats.store.head();
  const state = structuredClone(actor.state);
  for (const month of ['2026-10', '2026-11', '2026-12']) {
    for (const filters of [{}, { payingGroupId: 'sales' }, { assistantId: 'sales-assistant' },
      { payingGroupId: 'support', assistantId: 'sales-assistant' }]) {
      function matches(row: Page['rows'][number]) {
        return row.month === month &&
          (!filters.payingGroupId || row.payingGroupId === filters.payingGroupId) &&
          (!filters.assistantId || row.assistantId === filters.assistantId);
      }
      for (const limit of ['1', '50']) {
        const parameters = new URLSearchParams({ ...filters, month, limit });
        const query = parameters.toString();
        const found: Page['rows'] = [];
        let next: string | null = null;
        do {
          let currentQuery = query;
          if (next !== null) currentQuery += `&continuation=${next}`;
          const result = await page(currentQuery);
          expect(result.rows.length).toBeLessThanOrEqual(Number(limit));
          found.push(...result.rows);
          next = result.next;
        } while (next);
        expect(found).toEqual(expected.filter(matches));
      }
    }
  }
  expect(await nats.store.head()).toBe(before);
  expect(actor.state).toEqual(state);
  expect(upstreamCalls).toBe(0);
}
it('pages original UTC months with both filters and limits 1 and 50 without duplicates', monthPages);
async function rejectsQuery(query: string) {
  const response = await request(query);
  expect(response.statusCode).toBe(400);
  expect(response.json()).toEqual({ status: 'refused' });
}
it.each(['limit=0', 'limit=51', 'limit=1.5', 'limit=9007199254740992', 'limit=2&limit=3',
  'month=', 'month=2026-1', 'month=26-10', 'month=2026-00', 'month=2026-13',
  'month=2026-10-01', 'month=2026-10Z', 'month=2026-10%20', 'month=2026-10%0A',
  'month=2026-10&month=2026-11',
  'rootId=private', 'after=1', 'payingGroupId=', 'assistantId=*',
  'total=true'])('rejects unsupported or invalid query %s', rejectsQuery);
async function refusesCaller(sub: string) {
  const response = await request('', sub);
  expect(response.statusCode).toBe(403);
  expect(response.json()).toEqual({ status: 'refused' });
}
it.each(['member', 'removed', 'denied'])('hides all money and references from %s', refusesCaller);
async function foreignCaller() {
  expect((await request('', 'owner', 'other')).statusCode).toBe(403);
  const server = buildServer(config, { integrations: { ...options, silo: 'other' } });
  try {
    const response = await request('', 'owner', 'org-acme', server);
    expect(response.statusCode).toBe(403);
    expect(response.json()).toEqual({ status: 'refused' });
  } finally {
    await server.close();
  }
}
it('refuses other organisations and mismatched silo bindings', foreignCaller);
async function changesDuringRead(action: string) {
  const database = options.modelDb!;
  const original = database.query.bind(database);
  const loaded = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<void>();
  async function query<Row extends Record<string, unknown>>(sql: string, values?: unknown[],
    readOptions?: { deadline: number }) {
    if (sql.includes('FROM model_budget_calls')) {
      loaded.resolve();
      await resume.promise;
      if (action.endsWith('-failed')) throw new Error('Private loading failure');
    }
    return original<Row>(sql, values, readOptions);
  }
  database.query = query;
  let sub = 'owner';
  if (action.startsWith('demote') || action.startsWith('revoke')) sub = action;
  const pending = request('month=2026-10', sub);
  try {
    await Promise.race([loaded.promise, delay(3000)]);
    if (action.startsWith('demote')) {
      await appendEvent(nats.store, {
        silo: 'acme', subject: `member-${sub}`,
        type: 'member.role_changed', data: {
          memberId: sub, previousRole: 'admin', newRole: 'member', changedBy: 'owner',
        },
        id: `spending-${++serial}`, principal: { kind: 'human', id: 'owner' }
      });
    } else if (action.startsWith('revoke')) {
      await appendEvent(nats.store, {
        silo: 'acme', subject: `member-${sub}`,
        type: 'member.removed', data: { memberId: sub, removedBy: 'owner' },
        id: `spending-${++serial}`, principal: { kind: 'human', id: 'owner' }
      });
    } else if (action === 'rebuild') {
      await original(`UPDATE projection_generations SET generation = generation + 1
        WHERE name = 'model-budgets'`);
    } else {
      // Seed unrelated fixture history without passing it through command validation.
      const record = {
        ...event(`spending-${++serial}`, 'conversation-private', 'conversation.created'),
        silo: 'acme', data: getEventDefinition('conversation.created')!.example,
        principal: { kind: 'human' as const, id: 'owner' },
      };
      await nats.seed([record]);
    }
    resume.resolve();
    const response = await pending;
    if (action === 'rebuild') {
      expect(response.statusCode).toBe(409);
      expect(response.json()).toEqual({ status: 'restart' });
    } else {
      expect(response.statusCode).toBe(action === 'chat' ? 200 : 403);
      if (action !== 'chat') expect(response.json()).toEqual({ status: 'refused' });
    }
  } finally {
    resume.resolve();
    database.query = original;
  }
}
it.each(['chat', 'demote', 'revoke', 'demote-failed', 'revoke-failed', 'rebuild'])(
  'checks current access after spending data read: %s', changesDuringRead);
async function refusesUnavailable(kind: string) {
  const database = options.modelDb!;
  const original = database.query.bind(database);
  async function query<Row extends Record<string, unknown>>(sql: string, values?: unknown[],
    readOptions?: { deadline: number }) {
    expect(sql).not.toContain('FROM model_budgets');
    expect(readOptions?.deadline).toBeGreaterThan(performance.now());
    if (sql.includes('FROM model_budget_calls')) {
      expect(values?.at(-1)).toBe(21);
      if (kind === 'missing') throw new Error('Private database canary');
    }
    if (sql.includes('SELECT version')) {
      if (kind === 'old') {
        return original<Row>('SELECT 2 AS version, 999 AS sequence, 1 AS generation');
      }
      if (kind === 'absent') return { rows: [] };
      if (kind === 'lag') {
        return original<Row>(`SELECT version, 0 AS sequence, 1 AS generation
          FROM projection_versions WHERE name = 'model-budgets'`);
      }
    }
    return original<Row>(sql, values, readOptions);
  }
  database.query = query;
  try {
    const response = await request('month=2026-10');
    expect(response.statusCode).toBe(503);
    expect(response.json()).toEqual({ status: 'unavailable' });
    await refusesCaller('member');
  } finally {
    database.query = original;
  }
}
it.each(['missing', 'old', 'absent', 'lag'])('keeps %s index unavailable', refusesUnavailable);
async function lockedRead() {
  const client = await dbs.queue.connect();
  await client.query('BEGIN');
  await client.query('LOCK TABLE model_budget_calls IN ACCESS EXCLUSIVE MODE');
  const pending = request('month=2026-10');
  try {
    const response = await Promise.race([pending, delay(3000)]);
    expect(response).toBeDefined();
    expect(response!.statusCode).toBe(503);
    expect(response!.json()).toEqual({ status: 'unavailable' });
  } finally {
    await client.query('ROLLBACK');
    client.release();
    await pending;
  }
  await page();
}
it('expires SQL while the lock remains held and recovers', lockedRead);
async function continuationBinding() {
  const first = await page('limit=1&payingGroupId=support');
  const october = await page('limit=1&month=2026-10');
  for (const month of ['', '&month=2026-11']) {
    const response = await request(`continuation=${october.next}${month}`);
    expect(response.statusCode).toBe(409);
    expect(response.json()).toEqual({ status: 'restart' });
  }
  expect((await page(`month=2026-10&continuation=${october.next}&limit=1`)).rows)
    .toEqual([expected[1]]);
  for (const query of [`continuation=${first.next}`, `continuation=${first.next}x`,
    `continuation=${first.next}&payingGroupId=support&month=2026-10`,
    `continuation=${first.next}&payingGroupId=support&assistantId=sales-assistant`]) {
    const response = await request(query);
    expect(response.statusCode).toBe(409);
    expect(response.json()).toEqual({ status: 'restart' });
  }
  expect((await page(`limit=2&payingGroupId=support&continuation=${first.next}`)).rows)
    .toEqual([expected[2], expected[4]]);
  await options.modelDb!.query('DELETE FROM model_budget_calls WHERE reservation_id = $1',
    [expected[0]!.reservationId]);
  await rebuildBudgetProjection(pgDb(dbs.queue), nats.reader, logger);
  const response = await request(`continuation=${first.next}&payingGroupId=support`);
  expect(response.statusCode).toBe(409);
  expect(response.json()).toEqual({ status: 'restart' });
  expect((await page('limit=50')).rows).toEqual(expected.slice(0, 50));
}
it('binds continuation to filters and generation, with explicit restart after rebuild',
  continuationBinding);
async function accountingEvidence() {
  const [zero, released, unknown, late] = expected;
  clock = new Date('2026-11-01T00:01:00.000Z');
  async function settle(id: string, cents: number) {
    const { event: receipt } = await appendEvent(nats.store, {
      silo: 'acme', subject: `effect-${id}`,
      type: 'effect.resolved', data: {
        reservationId: id, permitId: id, settledCents: cents, outcome: 'settled',
        resolvedBy: 'owner', evidence: [{
          kind: 'provider_receipt', reference: 'receipt',
          digest: '0'.repeat(64), amountCents: cents
        }],
      },
      id: `spending-${++serial}`, principal: { kind: 'human', id: 'owner' }
    });
    await actor.settleRecorded(id, receipt.id);
  }
  await settle(zero!.reservationId, 0);
  await actor.releaseUndispatched(released!.reservationId);
  await settle(unknown!.reservationId, 80);
  await settle(unknown!.reservationId, 180);
  await settle(late!.reservationId, 70);
  await beginCall(0);
  await runner.run(budgets);
  const before = await page('limit=50&month=2026-10');
  expect(before.rows).toHaveLength(33);
  expect(before.next).toBeNull();
  expect(before.rows.slice(0, 4)).toMatchObject([
    { settledCents: 0, heldCents: 0, evidence: 'settled' },
    { settledCents: 0, heldCents: 0, evidence: 'not_dispatched' },
    { settledCents: 180, heldCents: 0, evidence: 'unknown' },
    { settledCents: 70, day: '2026-10-31', month: '2026-10' },
  ]);
  expect(before.rows[4]).toMatchObject({ settledCents: null, heldCents: 0 });
  const next = await page('limit=50&month=2026-11');
  expect(next.rows).toHaveLength(31);
  for (const row of next.rows) expect(row.month).toBe('2026-11');
  expect(next.rows.at(-1)).toMatchObject({ month: '2026-11', day: '2026-11-01' });
  const position = await nats.store.head();
  await rebuildBudgetProjection(pgDb(dbs.queue), nats.reader, logger, { verify: true });
  expect((await page('limit=50&month=2026-10')).rows).toEqual(before.rows);
  expect(await nats.store.head()).toBe(position);
}
it('preserves zero, null, release, unknown usage and late original-period charges through replay',
  accountingEvidence);

async function boundedReadOnly() {
  const database = options.modelDb!;
  const original = database.query.bind(database);
  const readStream = nats.store.readStream.bind(nats.store);
  const statements: { sql: string; values: unknown[] | undefined;
    deadline: number | undefined }[] = [];
  async function query<Row extends Record<string, unknown>>(sql: string, values?: unknown[],
    readOptions?: { deadline: number }) {
    statements.push({ sql, values, deadline: readOptions?.deadline });
    return original<Row>(sql, values, readOptions);
  }
  function read(...args: Parameters<typeof readStream>) {
    expect(args[0]).toMatch(/^(member-|ownership-)/u);
    return readStream(...args);
  }
  database.query = query;
  nats.store.readStream = read;
  const before = await nats.store.head();
  try {
    const state = structuredClone(actor.state);
    const result = await page('limit=50&month=2026-10');
    expect(result.rows).toHaveLength(33);
    expect(actor.state).toEqual(state);
    expect(upstreamCalls).toBe(0);
    const startedDeadline = statements[0]!.deadline;
    expect(startedDeadline).toBeDefined();
    for (const statement of statements) {
      expect(statement.sql).not.toContain('FROM model_budgets');
      expect(statement.deadline).toBe(startedDeadline);
      if (statement.sql.includes('FROM model_budget_calls')) {
        expect(statement.sql).toContain('LIMIT');
        expect(statement.values?.at(-1)).toBe(51);
      }
    }
    expect(await nats.store.head()).toBe(before);
    const schema = spendingCallsResponseSchema;
    expect(schema.safeParse({ ...result, totalCents: 0 }).success).toBe(false);
    for (const amount of [-1, 0.5, Number.MAX_SAFE_INTEGER + 1]) {
      const rows = [{ ...result.rows[0], heldCents: amount }];
      expect(schema.safeParse({ ...result, rows }).success).toBe(false);
    }
    const rows = [{ ...result.rows[0], conversationId: 'private-chat' }];
    expect(schema.safeParse({ ...result, rows }).success).toBe(false);
  } finally {
    database.query = original;
    nats.store.readStream = readStream;
  }
}
it('reads limit plus one with one deadline, no private history, totals or writes', boundedReadOnly);

async function overviewAccess() {
  const before = await nats.store.head();
  const owner = await app.inject({ method: 'GET', url: '/api/org/overview',
    headers: { cookie: sessionCookie(config, { sub: 'owner',
      orgId: 'org-acme', roles: [], authTime: 1790856000, exp: 2000000000 }).cookie } });
  expect(owner.statusCode).toBe(200);
  expect(owner.headers['cache-control']).toBe('no-store');
  const body = JSON.stringify(owner.json());
  expect(body).not.toContain('private-chat');
  expect(body).not.toContain('heldCents');
  expect(body).not.toContain('settledCents');
  expect(owner.json()).toMatchObject({ allClear: false });
  expect(body).toContain('"source":"spending"');
  expect(owner.json()).toMatchObject({ capabilities: { ownership: { manage: true },
    changeHistory: { read: false } } });
  const adminSession = { sub: 'admin', orgId: 'org-acme', roles: [],
    authTime: 1790856000, exp: 2000000000 };
  const admin = await app.inject({ method: 'GET', url: '/api/org/overview',
    headers: { cookie: sessionCookie(config, adminSession).cookie } });
  expect(admin.statusCode).toBe(200);
  expect(admin.json()).toMatchObject({ capabilities: { ownership: { manage: false } } });
  const foreignSession = { sub: 'owner', orgId: 'other-org', roles: [],
    authTime: 1790856000, exp: 2000000000 };
  const foreign = await app.inject({ method: 'GET', url: '/api/org/overview',
    headers: { cookie: sessionCookie(config, foreignSession).cookie } });
  expect(foreign.statusCode).toBe(403);
  expect(body).toContain('"name":"people","status":"unavailable"');
  for (const sub of ['member', 'removed', 'denied']) {
    const session = { sub, orgId: 'org-acme', roles: [],
      authTime: 1790856000, exp: 2000000000 };
    const cookie = sessionCookie(config, session).cookie;
    const response = await app.inject({ method: 'GET', url: '/api/org/overview',
      headers: { cookie } });
    expect(response.statusCode).toBe(403);
    expect(JSON.stringify(response.json())).not.toContain('permitId');
  }
  expect(await nats.store.head()).toBe(before);
  expect(upstreamCalls).toBe(0);
}
it('keeps the overview private and read only', overviewAccess);

function overviewFixtureRow(record: { id: string }): OverviewRow {
  return { source: 'spending', id: record.id, sourceId: record.id,
    priority: 'unknown', eventAt: null, revision: 1, action: 'view_evidence',
    href: '/api/org/effects' };
}

async function overviewSourceStates() {
  const database = options.modelDb!;
  const head = await nats.store.head();
  const deadline = performance.now() + 2000;
  const sql = 'SELECT permit_id AS id FROM model_current_effects WHERE silo = $1 LIMIT 2';
  const lagging = await loadSource('spending', database, 'acme', head + 1,
    deadline, sql, overviewFixtureRow);
  expect(lagging.status).toBe('applying');
  expect(lagging.rows).toHaveLength(2);
  const failed = await loadSource('spending', database, 'acme', head,
    deadline, 'SELECT id FROM absent_overview_source', overviewFixtureRow);
  expect(failed.status).toBe('unavailable');
  expect(failed.checkpoint).not.toBeNull();
  const missing = await loadSource('people', database, 'acme', head,
    deadline, sql, overviewFixtureRow);
  expect(missing.status).toBe('unavailable');
  const timedOut = await loadSource('spending', database, 'acme', head,
    performance.now() - 1, sql, overviewFixtureRow);
  expect(timedOut.status).toBe('unavailable');
}
it('keeps source failure, lag, missing progress and deadline expiry explicit', overviewSourceStates);

async function overviewReplay() {
  const session = { sub: 'owner', orgId: 'org-acme', roles: [],
    authTime: 1790856000, exp: 2000000000 };
  const headers = { cookie: sessionCookie(config, session).cookie };
  const before = await app.inject({ method: 'GET', url: '/api/org/overview', headers });
  expect(before.statusCode).toBe(200);
  const safeRows = z.object({ rows: z.array(z.object({ source: z.string(), id: z.string(),
    priority: z.string(), eventAt: z.string().nullable() })) }).parse(before.json()).rows;
  const position = await nats.store.head();
  await rebuildBudgetProjection(pgDb(dbs.queue), nats.reader, logger, { verify: true });
  const after = await app.inject({ method: 'GET', url: '/api/org/overview', headers });
  expect(after.statusCode).toBe(200);
  const replayedRows = z.object({ rows: z.array(z.object({ source: z.string(), id: z.string(),
    priority: z.string(), eventAt: z.string().nullable() })) }).parse(after.json()).rows;
  expect(replayedRows).toEqual(safeRows);
  expect(await nats.store.head()).toBe(position);
}
it('returns the same safe overview rows after an index rebuild', overviewReplay);

async function modelTotals(sub = 'owner') {
  const session = { sub, orgId: 'org-acme', roles: [],
    authTime: 1790856000, exp: 2000000000 };
  const headers = { cookie: sessionCookie(config, session).cookie };
  return app.inject({ method: 'GET', url: '/api/org/models', headers });
}

async function readsNewCallWithoutProjectionWorker() {
  const summaryResponse = z.object({ budget: budgetSummarySchema });
  const before = await modelTotals();
  expect(before.statusCode).toBe(200);
  const starting = summaryResponse.parse(before.json()).budget;
  await beginCall(0);
  const position = await nats.store.head();
  const current = await modelTotals();
  expect(current.statusCode).toBe(200);
  expect(current.headers['cache-control']).toBe('no-store');
  const currentBudget = summaryResponse.parse(current.json()).budget;
  expect(currentBudget.reservedCents).toBe(0);
  expect(currentBudget.monthCents).toBe(starting.monthCents);
  expect(currentBudget.sequence).toBeGreaterThan(starting.sequence);
  const repeated = await modelTotals();
  expect(summaryResponse.parse(repeated.json()).budget).toEqual(currentBudget);
  expect((await modelTotals('member')).statusCode).toBe(403);
  expect(await nats.store.head()).toBe(position);

  const readStream = nats.store.readStream.bind(nats.store);
  async function* unavailableEvents(...args: Parameters<typeof readStream>) {
    if (args[0] === 'budget-acme') throw new Error('Event store unavailable');
    yield* readStream(...args);
  }
  const reading = vi.spyOn(nats.store, 'readStream').mockImplementation(unavailableEvents);
  try {
    const unavailable = await modelTotals();
    expect(unavailable.statusCode).toBe(503);
    expect(unavailable.json()).not.toHaveProperty('budget');
  } finally {
    reading.mockRestore();
  }
}
it('keeps pending calls out of the card totals without a worker and refuses unavailable reads',
  readsNewCallWithoutProjectionWorker);
