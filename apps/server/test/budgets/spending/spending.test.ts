/** @file Check paid calls, original billing periods and the organisation’s public totals. */

import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { z } from 'zod';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';

import { messageObjectSchema } from '@opencrane/protocol-json';
import { sessionCookie, testAuthConfig } from '@opencrane/auth/testing/fixtures';
import { createStore } from '@opencrane/authz/client';
import { memberAuthorisation } from '@opencrane/authz/members';
import { databases, openfga } from '@opencrane/authz/testing';
import { appendEvent, event, natsFixture } from '@opencrane/event-store/testing';
import { getEventDefinition } from '@opencrane/events/event-lookup';
import { BudgetActor } from '@opencrane/models/budget-actor';
import { budgets } from '@opencrane/budgets-accounting';
import type { SpendingCall } from '@opencrane/budgets-accounting/types';
import {
  initialiseBudgetProjection, rebuildBudgetProjection,
} from '@opencrane/budgets-accounting/rebuild';
import { priceTableId } from '@opencrane/models-pricing';
import { createLogger } from '@opencrane/observability';
import { spendingCallsResponseSchema } from '@opencrane/protocol-models-spending/responses';
import { budgetSummarySchema } from '@opencrane/protocol-models-budgets';
import { pgDb } from '@opencrane/projections-database/postgres';
import { ProjectionRunner } from '@opencrane/projections/runner';
import type { OverviewRow } from '@opencrane/admin-overview/types';

import { buildServer } from '../../../src/server.ts';
import { loadSource } from '../../../src/overview/routes.ts';
import type { IntegrationOptions } from '../../../src/integrations/routes.ts';
import {
  AccessRole, SharedEvent, MessageField, HttpMethod,
} from '../../conversations/examples.ts';
import { SpendingExample } from './examples.ts';
import { refusedReport } from './refusal.ts';

const config = testAuthConfig({ expectedOrgId: SpendingExample.Organisation });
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

/** Use the test clock so calls can cross a month boundary. */
function now()
{
  return clock;
}

/** Keep the signed subject as the member id in this test installation. */
function memberId(_silo: string, _issuer: string, sub: string)
{
  return Promise.resolve(sub);
}

/** Fail if a report attempts an outside call. */
function noCalls(): Promise<never>
{
  upstreamCalls += 1;
  throw new Error('GET must not call tools or models');
}

/** Start a paid call using the selected group and assistant. */
async function beginCall(index: number, writer = actor)
{
  const payingGroupId = index % 3 === 0 ? SpendingExample.Sales : SpendingExample.Support;
  const assistantId = index % 3 === 2 ? SpendingExample.SupportAssistant : SpendingExample.SalesAssistant;
  const call = { model: 'gpt-6-luna', priceTableId, payingGroupId, assistantId,
    computerId: 'private-computer', requesterId: AccessRole.Owner, conversationId: 'private-chat',
    turnId: 'private-turn', threadId: 'private-thread', contextDigest: '0'.repeat(64) };
  const reservationId = await writer.beginCall(call);
  const reservedAt = clock.toISOString();
  const day = reservedAt.slice(0, 10);
  const month = reservedAt.slice(0, 7);
  return { reservationId, permitId: reservationId, payingGroupId, assistantId,
    position: await nats.store.head(SpendingExample.BudgetStream), reservedAt, day, month,
    heldCents: 0, settledCents: null, evidence: 'held' };
}

/** Start isolated services and save enough charges for multiple pages. */
async function initialise()
{
  nats = await natsFixture();
  fga = await openfga();
  dbs = await databases();
  const database = pgDb(dbs.queue);
  const binding = await createStore(fga.apiUrl, SpendingExample.Silo);
  options = { silo: SpendingExample.Silo, binding, store: nats.store, modelDb: database,
    feed: { memberId }, catalogue: { rows: noCalls, tools: noCalls } };
  const auth = memberAuthorisation(binding);
  for (const [id, role] of [[AccessRole.Owner, AccessRole.Owner], [AccessRole.Admin, AccessRole.Admin],
    [AccessRole.Member, AccessRole.Member],
    [SpendingExample.Removed, AccessRole.Admin], [SpendingExample.Denied, AccessRole.Admin], ['demote',
      AccessRole.Admin], ['revoke', AccessRole.Admin],
    [SpendingExample.DemoteFailed, AccessRole.Admin], ['revoke-failed', AccessRole.Admin]]) {
    const { event: joined } = await appendEvent(nats.store, {
      silo: SpendingExample.Silo, subject: `member-${id}`,
      type: SharedEvent.MemberJoined, data: {
        memberId: id, role, email: `${id}@example.test`, displayName: id,
      },
      id: `spending-${++serial}`, principal: { kind: MessageField.Human, id: AccessRole.Owner }
    });
    if (id !== SpendingExample.Denied)
      await auth.handler.handle(joined, database);
  }
  await appendEvent(nats.store, {
    silo: SpendingExample.Silo, subject: 'member-removed',
    type: SpendingExample.MemberRemoved, data: { memberId: SpendingExample.Removed,
      removedBy: AccessRole.Owner },
    id: `spending-${++serial}`, principal: { kind: MessageField.Human, id: AccessRole.Owner }
  });
  actor = new BudgetActor(nats.store, SpendingExample.Silo, now);
  await actor.start(20_000, 20_000, SpendingExample.Sales);
  for (let index = 0; index < 63; index++) {
    if (index === 33)
      clock = new Date('2026-11-01T00:00:00.000Z');
    const row = await beginCall(index);
    expected.push({ ...row, evidence: 'held' });
  }
  const foreign = new BudgetActor(nats.store, 'other', now);
  await foreign.start(1000, 1000, SpendingExample.Sales);
  await beginCall(0, foreign);
  await initialiseBudgetProjection(database, nats.reader, logger);
  runner = new ProjectionRunner(database, nats.reader, logger);
  app = buildServer(config, { integrations: options, memberReads: {
    silo: SpendingExample.Silo, binding, store: nats.store, db: database, feed: { memberId },
  } });
}

/** Release the local server and its backing stores after the final report. */
async function close()
{
  await app?.close();
  await dbs?.close();
  await fga?.close();
  await nats?.close();
}

/** Read one page using the selected member’s session. */
function request(query: string = SpendingExample.Empty, sub: string = AccessRole.Owner,
  orgId: string = SpendingExample.Organisation, server = app)
{
  const session = { sub, orgId, roles: [], authTime: 1790856000, exp: 2000000000 };
  const headers = { cookie: sessionCookie(config, session).cookie };
  return server.inject({ method: HttpMethod.Read, url: `/api/org/spending?${query}`, headers });
}

/** Check the report shape and cache policy before returning its rows. */
async function page(query: string = SpendingExample.Empty, sub: string = AccessRole.Owner)
{
  const response = await request(query, sub);
  assert.equal(response.statusCode, 200);
  assert.equal(response.headers['cache-control'], 'no-store');
  return spendingCallsResponseSchema.parse(response.json());
}
beforeAll(initialise, 120_000);
afterAll(close);

/** Read the complete report without losing records between pages. */
async function pagesCalls(sub: string)
{
  const before = await nats.store.head();
  const state = structuredClone(actor.state);
  const found: Page['rows'] = [];
  let continuation: string = SpendingExample.Empty;
  do {
    const result = await page(continuation, sub);
    assert.ok(result.rows.length <= 20);
    assert.equal(result.sequence, before);
    assert.ok(result.generation >= 0);
    found.push(...result.rows);
    continuation = result.next ? `continuation=${result.next}` : SpendingExample.Empty;
  } while (continuation);
  const foundCheck = expect(found);
  foundCheck.toEqual(expected);
  assert.equal(await nats.store.head(), before);
  const stateCheck = expect(actor.state);
  stateCheck.toEqual(state);
  assert.equal(upstreamCalls, 0);
}
it.each([AccessRole.Owner, AccessRole.Admin])('pages 63 mixed calls with stable positions as %s',
  pagesCalls);

/** Compare availability of current charges and historical changes. */
async function checkEffectReports(expectedStatus: 200 | 503)
{
  const session = { sub: AccessRole.Owner, orgId: SpendingExample.Organisation, roles: [],
    authTime: 1790856000,
    exp: 2000000000 };
  const headers = { cookie: sessionCookie(config, session).cookie };
  const reports = ['/api/org/spending/effects', '/api/org/spending/current-effects'];
  for (const url of reports)
  {
    const read = { method: HttpMethod.Read, url, headers };
    const response = await app.inject(read);
    assert.equal(response.statusCode, expectedStatus);
  }
}

/** Read the call page even when both other reports are behind. */
async function spendingPositions()
{
  const previous = await page('limit=1');
  const joined = {
    silo: SpendingExample.Silo,
    subject: 'member-later',
    type: SharedEvent.MemberJoined,
    data: { memberId: 'later', role: AccessRole.Member, email: 'later@example.test', displayName: 'Later' },
    id: `spending-${++serial}`,
    principal: { kind: MessageField.Human, id: AccessRole.Owner },
  };
  await appendEvent(nats.store, joined);
  try
  {
    const calls = await page('limit=1');
    const callsCheck = expect(calls);
    callsCheck.toEqual(previous);
    await checkEffectReports(503);
  }
  finally
  {
    await runner.run(budgets);
  }
  await checkEffectReports(200);
}
it('keeps calls available while both effect reports wait for global progress', spendingPositions);

/** Verify that the payer and assistant filters are both applied. */
async function filtersCompose()
{
  for (const filters of [{ payingGroupId: SpendingExample.Sales },
    { assistantId: SpendingExample.SalesAssistant },
    { payingGroupId: SpendingExample.Support, assistantId: SpendingExample.SalesAssistant }]) {

    /** Select expected rows independently of the database query. */
    function matches(row: Page['rows'][number])
    {
      return (!filters.payingGroupId || row.payingGroupId === filters.payingGroupId) &&
        (!filters.assistantId || row.assistantId === filters.assistantId);
    }
    const query = new URLSearchParams({ ...filters, limit: '50' }).toString();
    const responseCheck = expect((await page(query)).rows);
    responseCheck.toEqual(expected.filter(matches));
  }
}
it('composes payer and assistant filters without foreign rows', filtersCompose);

/** Keep charges in the original month across filter and page size changes. */
async function monthPages()
{
  const before = await nats.store.head();
  const state = structuredClone(actor.state);
  for (const month of ['2026-10', '2026-11', '2026-12']) {
    for (const filters of [{}, { payingGroupId: SpendingExample.Sales },
      { assistantId: SpendingExample.SalesAssistant },
      { payingGroupId: SpendingExample.Support, assistantId: SpendingExample.SalesAssistant }]) {

      /** Select expected rows independently of the database query. */
      function matches(row: Page['rows'][number])
      {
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
          if (next !== null)
            currentQuery += `&continuation=${next}`;
          const result = await page(currentQuery);
          assert.ok(result.rows.length <= Number(limit));
          found.push(...result.rows);
          next = result.next;
        } while (next);
        const foundCheck = expect(found);
        foundCheck.toEqual(expected.filter(matches));
      }
    }
  }
  assert.equal(await nats.store.head(), before);
  const stateCheck = expect(actor.state);
  stateCheck.toEqual(state);
  assert.equal(upstreamCalls, 0);
}
it('pages original UTC months with both filters and limits 1 and 50 without duplicates', monthPages);

/** Refuse unsupported filters before reading charge data. */
async function rejectsQuery(query: string)
{
  const response = await request(query);
  assert.equal(response.statusCode, 400);
  const jsonCheck = expect(refusedReport(response));
  jsonCheck.toEqual({ status: SpendingExample.Refused });
}
it.each(['limit=0', 'limit=51', 'limit=1.5', 'limit=9007199254740992', 'limit=2&limit=3',
  'month=', 'month=2026-1', 'month=26-10', 'month=2026-00', 'month=2026-13',
  'month=2026-10-01', 'month=2026-10Z', 'month=2026-10%20', 'month=2026-10%0A',
  'month=2026-10&month=2026-11',
  'rootId=private', 'after=1', 'payingGroupId=', 'assistantId=*',
  'total=true'])('rejects unsupported or invalid query %s', rejectsQuery);

/** Keep an unauthorised session out of spending history. */
async function refusesCaller(sub: string)
{
  const response = await request(SpendingExample.Empty, sub);
  assert.equal(response.statusCode, 403);
  const jsonCheck = expect(refusedReport(response));
  jsonCheck.toEqual({ status: SpendingExample.Refused });
}
it.each([AccessRole.Member, SpendingExample.Removed,
  SpendingExample.Denied])('hides all money and references from %s', refusesCaller);

/** Refuse a signed session for another organisation. */
async function foreignCaller()
{
  assert.equal((await request(SpendingExample.Empty, AccessRole.Owner, 'other')).statusCode, 403);
  const server = buildServer(config, { integrations: { ...options, silo: 'other' } });
  try {
    const response = await request(SpendingExample.Empty, AccessRole.Owner,
      SpendingExample.Organisation, server);
    assert.equal(response.statusCode, 403);
    const jsonCheck = expect(refusedReport(response));
    jsonCheck.toEqual({ status: SpendingExample.Refused });
  } finally {
    await server.close();
  }
}
it('refuses other organisations and mismatched silo bindings', foreignCaller);

/** Hold the data read until the caller’s authority or the report changes. */
async function changesDuringRead(action: string)
{
  const database = options.modelDb!;
  const original = database.query.bind(database);
  const loaded = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<void>();
  /** Observe this report query without changing the original parameters or deadline. */
  const query: typeof original = async function observe<Arguments extends Parameters<typeof original>>(
    ...parameters: Arguments
  )
  {
    const sql = parameters[0];
    if (sql.includes('FROM model_budget_calls')) {
      loaded.resolve();
      await resume.promise;
      if (action.endsWith('-failed'))
        throw new Error('Private loading failure');
    }
    return original(parameters[0], parameters[1], parameters[2]);
  };
  database.query = query;
  let sub: string = AccessRole.Owner;
  if (action.startsWith('demote') || action.startsWith('revoke'))
    sub = action;
  const pending = request('month=2026-10', sub);
  try {
    await Promise.race([loaded.promise, delay(3000)]);
    if (action.startsWith('demote')) {
      await appendEvent(nats.store, {
        silo: SpendingExample.Silo, subject: `member-${sub}`,
        type: SharedEvent.MemberRoleChanged, data: {
          memberId: sub, previousRole: AccessRole.Admin, newRole: AccessRole.Member,
            changedBy: AccessRole.Owner,
        },
        id: `spending-${++serial}`, principal: { kind: MessageField.Human, id: AccessRole.Owner }
      });
    } else if (action.startsWith('revoke')) {
      await appendEvent(nats.store, {
        silo: SpendingExample.Silo, subject: `member-${sub}`,
        type: SpendingExample.MemberRemoved, data: { memberId: sub, removedBy: AccessRole.Owner },
        id: `spending-${++serial}`, principal: { kind: MessageField.Human, id: AccessRole.Owner }
      });
    } else if (action === SpendingExample.Rebuild) {
      await original(`UPDATE projection_generations SET generation = generation + 1
        WHERE name = 'model-budgets'`);
    } else {
      // Seed unrelated fixture history without passing it through command validation.
      const record = {
        ...event(`spending-${++serial}`, 'conversation-private', SharedEvent.ConversationCreated),
        silo: SpendingExample.Silo, data: getEventDefinition(SharedEvent.ConversationCreated)!.example,
        principal: { kind: MessageField.Human, id: AccessRole.Owner },
      };
      await nats.seed([record]);
    }
    resume.resolve();
    const response = await pending;
    if (action === SpendingExample.Rebuild) {
      assert.equal(response.statusCode, 409);
      const jsonCheck = expect(refusedReport(response));
      jsonCheck.toEqual({ status: SpendingExample.Restart });
    } else {
      assert.equal(response.statusCode, action === SpendingExample.Chat ? 200 : 403);
      if (action !== SpendingExample.Chat)
        assert.deepEqual(refusedReport(response), { status: SpendingExample.Refused });
    }
  } finally {
    resume.resolve();
    database.query = original;
  }
}
it.each([SpendingExample.Chat, 'demote', 'revoke', SpendingExample.DemoteFailed, 'revoke-failed',
  SpendingExample.Rebuild])(
  'checks current access after spending data read: %s', changesDuringRead);

/** Withhold unconfirmed amounts and recheck the caller before reporting failure. */
async function refusesUnavailable(kind: string)
{
  const database = options.modelDb!;
  const original = database.query.bind(database);
  /** Observe this report query without changing the original parameters or deadline. */
  const query: typeof original = async function observe<Arguments extends Parameters<typeof original>>(
    ...parameters: Arguments
  )
  {
    const sql = parameters[0];
    const sqlCheck = expect(sql);
    sqlCheck.not.toContain('FROM model_budgets');
    const deadline = parameters[2]?.deadline;
    assert.ok(deadline !== undefined && deadline > performance.now());
    if (sql.includes('FROM model_budget_calls')) {
      assert.equal(parameters[1]?.at(-1), 21);
      if (kind === SpendingExample.Missing)
        throw new Error('Private database canary');
    }
    if (sql.includes('SELECT version')) {
      if (kind === SpendingExample.Old) {
        return original('SELECT 2 AS version, 999 AS sequence, 1 AS generation');
      }
      if (kind === SpendingExample.Absent)
        return { rows: [] };
      if (kind === SpendingExample.Lag) {
        return original(`SELECT version, 0 AS sequence, 1 AS generation
          FROM projection_versions WHERE name = 'model-budgets'`);
      }
    }
    return original(parameters[0], parameters[1], parameters[2]);
  };
  database.query = query;
  try {
    const response = await request('month=2026-10');
    assert.equal(response.statusCode, 503);
    const jsonCheck = expect(refusedReport(response));
    jsonCheck.toEqual({ status: SpendingExample.Unavailable });
    await refusesCaller(AccessRole.Member);
  } finally {
    database.query = original;
  }
}
it.each([SpendingExample.Missing, SpendingExample.Old, SpendingExample.Absent,
  SpendingExample.Lag])('keeps %s index unavailable', refusesUnavailable);

/** Hold a lock through the read deadline and confirm the next request can succeed. */
async function lockedRead()
{
  const client = await dbs.queue.connect();
  await client.query('BEGIN');
  await client.query('LOCK TABLE model_budget_calls IN ACCESS EXCLUSIVE MODE');
  const pending = request('month=2026-10');
  try {
    const response = await Promise.race([pending, delay(3000)]);
    assert.ok(response);
    assert.equal(response.statusCode, 503);
    const jsonCheck = expect(refusedReport(response));
    jsonCheck.toEqual({ status: SpendingExample.Unavailable });
  } finally {
    await client.query('ROLLBACK');
    client.release();
    await pending;
  }
  await page();
}
it('expires SQL while the lock remains held and recovers', lockedRead);

/** Keep continuations specific to one filter, period and generation. */
async function continuationBinding()
{
  const first = await page('limit=1&payingGroupId=support');
  const october = await page('limit=1&month=2026-10');
  for (const month of [SpendingExample.Empty, '&month=2026-11']) {
    const response = await request(`continuation=${october.next}${month}`);
    assert.equal(response.statusCode, 409);
    const jsonCheck = expect(refusedReport(response));
    jsonCheck.toEqual({ status: SpendingExample.Restart });
  }
  const responseCheck = expect((await page(`month=2026-10&continuation=${october.next}&limit=1`)).rows);
  responseCheck
    .toEqual([expected[1]]);
  for (const query of [`continuation=${first.next}`, `continuation=${first.next}x`,
    `continuation=${first.next}&payingGroupId=support&month=2026-10`,
    `continuation=${first.next}&payingGroupId=support&assistantId=sales-assistant`]) {
    const response = await request(query);
    assert.equal(response.statusCode, 409);
    const jsonCheck = expect(refusedReport(response));
    jsonCheck.toEqual({ status: SpendingExample.Restart });
  }
  const responseCheckAgain = expect((await page(`limit=2&payingGroupId=support&continuation=${first.next}`)).rows);
  responseCheckAgain
    .toEqual([expected[2], expected[4]]);
  await options.modelDb!.query('DELETE FROM model_budget_calls WHERE reservation_id = $1',
    [expected[0]!.reservationId]);
  await rebuildBudgetProjection(pgDb(dbs.queue), nats.reader, logger);
  const response = await request(`continuation=${first.next}&payingGroupId=support`);
  assert.equal(response.statusCode, 409);
  const jsonCheck = expect(refusedReport(response));
  jsonCheck.toEqual({ status: SpendingExample.Restart });
  const firstPage = await page('limit=50');
  assert.deepEqual(firstPage.rows, expected.slice(0, 50));
}
it('binds continuation to filters and generation, with explicit restart after rebuild',
  continuationBinding);

/** Compare holds and settlements before and after a complete replay. */
async function accountingEvidence()
{
  const [zero, released, unconfirmed, late] = expected;
  clock = new Date('2026-11-01T00:01:00.000Z');

  /** Apply the saved provider receipt to the budget. */
  async function settle(id: string, cents: number)
  {
    const { event: receipt } = await appendEvent(nats.store, {
      silo: SpendingExample.Silo, subject: `effect-${id}`,
      type: SpendingExample.Resolved, data: {
        reservationId: id, permitId: id, settledCents: cents, outcome: SpendingExample.Settled,
        resolvedBy: AccessRole.Owner, evidence: [{
          kind: SpendingExample.ProviderReceipt, reference: 'receipt',
          digest: '0'.repeat(64), amountCents: cents
        }],
      },
      id: `spending-${++serial}`, principal: { kind: MessageField.Human, id: AccessRole.Owner }
    });
    await actor.settleRecorded(id, receipt.id);
  }
  await settle(zero!.reservationId, 0);
  await actor.releaseUndispatched(released!.reservationId);
  await settle(unconfirmed!.reservationId, 80);
  await settle(unconfirmed!.reservationId, 180);
  await settle(late!.reservationId, 70);
  await beginCall(0);
  await runner.run(budgets);
  const before = await page('limit=50&month=2026-10');
  assert.equal(before.rows.length, 33);
  assert.equal(before.next, null);
  const sliceCheck = expect(before.rows.slice(0, 4));
  sliceCheck.toMatchObject([
    { settledCents: 0, heldCents: 0, evidence: SpendingExample.Settled },
    { settledCents: 0, heldCents: 0, evidence: 'not_dispatched' },
    { settledCents: 180, heldCents: 0, evidence: SpendingExample.Unconfirmed },
    { settledCents: 70, day: '2026-10-31', month: '2026-10' },
  ]);
  const responseCheck = expect(before.rows[4]);
  responseCheck.toMatchObject({ settledCents: null, heldCents: 0 });
  const next = await page('limit=50&month=2026-11');
  assert.equal(next.rows.length, 31);
  for (const row of next.rows) assert.equal(row.month, '2026-11');
  const atCheck = expect(next.rows.at(-1));
  atCheck.toMatchObject({ month: '2026-11', day: '2026-11-01' });
  const position = await nats.store.head();
  await rebuildBudgetProjection(pgDb(dbs.queue), nats.reader, logger, { verify: true });
  const responseCheckAgain = expect((await page('limit=50&month=2026-10')).rows);
  responseCheckAgain.toEqual(before.rows);
  assert.equal(await nats.store.head(), position);
}
it('preserves zero, null, release, unknown usage and late original-period charges through replay',
  accountingEvidence);

/** Check the read deadline, selected columns and absence of side effects. */
async function boundedReadOnly()
{
  const database = options.modelDb!;
  const original = database.query.bind(database);
  const readStream = nats.store.readStream.bind(nats.store);
  const statements: { sql: string; includesExtraRow: boolean;
    deadline: number | undefined }[] = [];
  /** Observe this report query without changing the original parameters or deadline. */
  const query: typeof original = async function observe<Arguments extends Parameters<typeof original>>(
    ...parameters: Arguments
  )
  {
    const sql = parameters[0];
    const includesExtraRow = parameters[1]?.at(-1) === 51;
    statements.push({ sql, includesExtraRow, deadline: parameters[2]?.deadline });
    return original(parameters[0], parameters[1], parameters[2]);
  };

  /** Allow only the small streams that determine whether the caller can read the report. */
  function read(...args: Parameters<typeof readStream>)
  {
    assert.match(args[0], /^(member-|ownership-)/u);
    return readStream(...args);
  }
  database.query = query;
  nats.store.readStream = read;
  const before = await nats.store.head();
  try {
    const state = structuredClone(actor.state);
    const result = await page('limit=50&month=2026-10');
    assert.equal(result.rows.length, 33);
    const stateCheck = expect(actor.state);
    stateCheck.toEqual(state);
    assert.equal(upstreamCalls, 0);
    const startedDeadline = statements[0]!.deadline;
    assert.notEqual(startedDeadline, undefined);
    for (const statement of statements) {
      const sqlCheck = expect(statement.sql);
      sqlCheck.not.toContain('FROM model_budgets');
      assert.equal(statement.deadline, startedDeadline);
      if (statement.sql.includes('FROM model_budget_calls')) {
        const sqlCheck = expect(statement.sql);
        sqlCheck.toContain('LIMIT');
        assert.equal(statement.includesExtraRow, true);
      }
    }
    assert.equal(await nats.store.head(), before);
    const schema = spendingCallsResponseSchema;
    assert.equal(schema.safeParse({ ...result, totalCents: 0 }).success, false);
    for (const amount of [-1, 0.5, Number.MAX_SAFE_INTEGER + 1]) {
      const rows = [{ ...result.rows[0], heldCents: amount }];
      assert.equal(schema.safeParse({ ...result, rows }).success, false);
    }
    const rows = [{ ...result.rows[0], conversationId: 'private-chat' }];
    assert.equal(schema.safeParse({ ...result, rows }).success, false);
  } finally {
    database.query = original;
    nats.store.readStream = readStream;
  }
}
it('reads limit plus one with one deadline, no private history, totals or writes', boundedReadOnly);

/** Expose only the tasks and menu permissions available to this caller. */
async function overviewAccess()
{
  const before = await nats.store.head();
  const owner = await app.inject({ method: HttpMethod.Read, url: '/api/org/overview',
    headers: { cookie: sessionCookie(config, { sub: AccessRole.Owner,
      orgId: SpendingExample.Organisation, roles: [], authTime: 1790856000, exp: 2000000000 }).cookie } });
  assert.equal(owner.statusCode, 200);
  assert.equal(owner.headers['cache-control'], 'no-store');
  const received = messageObjectSchema.parse(owner.json());
  const body = JSON.stringify(received);
  const bodyCheck = expect(body);
  bodyCheck.not.toContain('private-chat');
  const bodyCheckAgain = expect(body);
  bodyCheckAgain.not.toContain('heldCents');
  assert.ok(!body.includes('settledCents'));
  const jsonCheck = expect(received);
  jsonCheck.toMatchObject({ allClear: false });
  assert.ok(body.includes('"source":"spending"'));
  const jsonCheckAgain = expect(received);
  jsonCheckAgain.toMatchObject({ capabilities: { ownership: { manage: true },
    changeHistory: { read: false } } });
  const adminSession = { sub: AccessRole.Admin, orgId: SpendingExample.Organisation, roles: [],
    authTime: 1790856000, exp: 2000000000 };
  const admin = await app.inject({ method: HttpMethod.Read, url: '/api/org/overview',
    headers: { cookie: sessionCookie(config, adminSession).cookie } });
  assert.equal(admin.statusCode, 200);
  const adminCheck = expect(messageObjectSchema.parse(admin.json()));
  adminCheck.toMatchObject({ capabilities: { ownership: { manage: false } } });
  const foreignSession = { sub: AccessRole.Owner, orgId: 'other-org', roles: [],
    authTime: 1790856000, exp: 2000000000 };
  const foreign = await app.inject({ method: HttpMethod.Read, url: '/api/org/overview',
    headers: { cookie: sessionCookie(config, foreignSession).cookie } });
  assert.equal(foreign.statusCode, 403);
  assert.ok(body.includes('"name":"people","status":"unavailable"'));
  for (const sub of [AccessRole.Member, SpendingExample.Removed, SpendingExample.Denied]) {
    const session = { sub, orgId: SpendingExample.Organisation, roles: [],
      authTime: 1790856000, exp: 2000000000 };
    const cookie = sessionCookie(config, session).cookie;
    const response = await app.inject({ method: HttpMethod.Read, url: '/api/org/overview',
      headers: { cookie } });
    assert.equal(response.statusCode, 403);
    const stringifyCheck = expect(response.body);
    stringifyCheck.not.toContain('permitId');
  }
  assert.equal(await nats.store.head(), before);
  assert.equal(upstreamCalls, 0);
}
it('keeps the overview private and read only', overviewAccess);

/** Build a spending task without revealing a private charge. */
function overviewFixtureRow(
  record: Pick<OverviewRow, 'id'>,
): OverviewRow
{
  return { source: 'spending', id: record.id, sourceId: record.id,
    priority: SpendingExample.Unconfirmed, eventAt: null, revision: 1, action: SpendingExample.ViewEvidence,
    href: '/api/org/effects' };
}

/** Report a delayed or failed spending source separately from its tasks. */
async function overviewSourceStates()
{
  const database = options.modelDb!;
  const head = await nats.store.head();
  const deadline = performance.now() + 2000;
  const sql = 'SELECT permit_id AS id FROM model_current_effects WHERE silo = $1 LIMIT 2';
  const lagging = await loadSource('spending', database, SpendingExample.Silo, head + 1,
    deadline, sql, overviewFixtureRow);
  assert.equal(lagging.status, 'applying');
  assert.equal(lagging.rows.length, 2);
  const failed = await loadSource('spending', database, SpendingExample.Silo, head,
    deadline, 'SELECT id FROM absent_overview_source', overviewFixtureRow);
  assert.equal(failed.status, SpendingExample.Unavailable);
  assert.notEqual(failed.checkpoint, null);
  const missing = await loadSource('people', database, SpendingExample.Silo, head,
    deadline, sql, overviewFixtureRow);
  assert.equal(missing.status, SpendingExample.Unavailable);
  const timedOut = await loadSource('spending', database, SpendingExample.Silo, head,
    performance.now() - 1, sql, overviewFixtureRow);
  assert.equal(timedOut.status, SpendingExample.Unavailable);
}
it('keeps source failure, lag, missing progress and deadline expiry explicit', overviewSourceStates);

/** Compare the same public task fields after rebuilding the spending index. */
async function overviewReplay()
{
  const session = { sub: AccessRole.Owner, orgId: SpendingExample.Organisation, roles: [],
    authTime: 1790856000, exp: 2000000000 };
  const headers = { cookie: sessionCookie(config, session).cookie };
  const before = await app.inject({ method: HttpMethod.Read, url: '/api/org/overview', headers });
  assert.equal(before.statusCode, 200);
  const time = z.string();
  const task = z.object({
    source: z.string(), id: z.string(), priority: z.string(), eventAt: time.nullable(),
  });
  const overview = z.object({ rows: z.array(task) });
  const safeRows = overview.parse(before.json()).rows;
  const position = await nats.store.head();
  await rebuildBudgetProjection(pgDb(dbs.queue), nats.reader, logger, { verify: true });
  const after = await app.inject({ method: HttpMethod.Read, url: '/api/org/overview', headers });
  assert.equal(after.statusCode, 200);
  const replayedRows = overview.parse(after.json()).rows;
  const replayedRowsCheck = expect(replayedRows);
  replayedRowsCheck.toEqual(safeRows);
  assert.equal(await nats.store.head(), position);
}
it('returns the same safe overview rows after an index rebuild', overviewReplay);

/** Read the summary that appears on the model administration page. */
async function modelTotals(sub: string = AccessRole.Owner)
{
  const session = { sub, orgId: SpendingExample.Organisation, roles: [],
    authTime: 1790856000, exp: 2000000000 };
  const headers = { cookie: sessionCookie(config, session).cookie };
  return app.inject({ method: HttpMethod.Read, url: '/api/org/models', headers });
}

/** Read current budget totals without treating pending holds as charges. */
async function readsNewCallWithoutProjectionWorker()
{
  const summaryResponse = z.object({ budget: budgetSummarySchema });
  const before = await modelTotals();
  assert.equal(before.statusCode, 200);
  const starting = summaryResponse.parse(before.json()).budget;
  await beginCall(0);
  const position = await nats.store.head();
  const current = await modelTotals();
  assert.equal(current.statusCode, 200);
  assert.equal(current.headers['cache-control'], 'no-store');
  const currentBudget = summaryResponse.parse(current.json()).budget;
  assert.equal(currentBudget.reservedCents, 0);
  assert.equal(currentBudget.monthCents, starting.monthCents);
  assert.ok(currentBudget.sequence > starting.sequence);
  const repeated = await modelTotals();
  const parseCheck = expect(summaryResponse.parse(repeated.json()).budget);
  parseCheck.toEqual(currentBudget);
  assert.equal((await modelTotals(AccessRole.Member)).statusCode, 403);
  assert.equal(await nats.store.head(), position);

  const readStream = nats.store.readStream.bind(nats.store);

  /** Simulate a failure reading only the budget stream. */
  async function* unavailableEvents(...args: Parameters<typeof readStream>)
  {
    if (args[0] === SpendingExample.BudgetStream)
      throw new Error('Event store unavailable');
    yield* readStream(...args);
  }
  const reading = vi.spyOn(nats.store, 'readStream');
  reading.mockImplementation(unavailableEvents);
  try {
    const unavailable = await modelTotals();
    assert.equal(unavailable.statusCode, 503);
    const jsonCheck = expect(messageObjectSchema.parse(unavailable.json()));
    jsonCheck.not.toHaveProperty('budget');
  } finally {
    reading.mockRestore();
  }
}
it('keeps pending calls out of the card totals without a worker and refuses unavailable reads',
  readsNewCallWithoutProjectionWorker);
