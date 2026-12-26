/** @file Check the latest charge per permit against its saved observations and resolutions. */

import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { afterAll, beforeAll, expect, it } from 'vitest';

import type { CurrentEffectsResponse } from '@opencrane/protocol-models-spending/types';
import { sessionCookie, testAuthConfig } from '@opencrane/auth/testing/fixtures';
import { createStore } from '@opencrane/authz/client';
import { memberAuthorisation } from '@opencrane/authz/members';
import { databases, openfga } from '@opencrane/authz/testing';
import { appendEvent, event, natsFixture } from '@opencrane/event-store/testing';
import { getEventDefinition } from '@opencrane/events/event-lookup';
import { BudgetActor } from '@opencrane/models/budget-actor';
import { budgets } from '@opencrane/models/accounting';
import {
  initialiseBudgetProjection, rebuildBudgetProjection,
} from '@opencrane/models/budget-projection';
import { priceTableId } from '@opencrane/models-pricing';
import { createLogger } from '@opencrane/observability';
import {
  spendingEffectsResponseSchema, currentEffectsResponseSchema,
} from '@opencrane/protocol-models-spending/responses';
import { pgDb } from '@opencrane/projections/postgres';
import { ProjectionRunner } from '@opencrane/projections/runner';

import { buildServer } from '../src/server.ts';
import type { IntegrationOptions } from '../src/integrations/routes.ts';
import {
  AccessRole, SharedEvent, MessageField, HttpMethod,
} from './conversations/examples.ts';
import { SpendingExample } from './budgets/spending/examples.ts';
import { refusedReport } from './budgets/spending/refusal.ts';

const config = testAuthConfig({ expectedOrgId: SpendingExample.Organisation });
const logger = createLogger('current-effects-test', { level: 'silent' });
let nats: Awaited<ReturnType<typeof natsFixture>>;
let fga: Awaited<ReturnType<typeof openfga>>;
let dbs: Awaited<ReturnType<typeof databases>>;
let options: IntegrationOptions;
let app: ReturnType<typeof buildServer>;
let runner: ProjectionRunner;
let actor: BudgetActor;
let serial = 0;
let outsideCalls = 0;
const permits: string[] = [];
const expected: CurrentEffectsResponse['rows'] = [];
let clock = new Date('2026-09-30T23:59:00.000Z');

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
  outsideCalls += 1;
  throw new Error('private-outside-call');
}

/** Save an administrative decision about the cost of an earlier call. */
async function resolution(permitId: string, cents: number)
{
  const saved = await appendEvent(nats.store, {
    silo: SpendingExample.Silo, subject: `effect-${permitId}`,
    type: SpendingExample.Resolved, data: {
      permitId, reservationId: permitId, resolvedBy: AccessRole.Owner, outcome: SpendingExample.Settled,
      settledCents: cents, evidence: [{
        kind: SpendingExample.ProviderReceipt, reference: 'private-receipt',
        digest: '0'.repeat(64), amountCents: cents
      }],
    },
    id: `current-effect-${++serial}`, commandId: `change-${serial}`,
    source: 'opencrane-server', principal: { kind: MessageField.Human, id: AccessRole.Owner }
  });
  return saved.event;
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
  for (const id of [AccessRole.Owner, AccessRole.Admin, SpendingExample.Removed, 'demoted',
    SpendingExample.Denied]) {
    const role = id === AccessRole.Owner ? AccessRole.Owner : AccessRole.Admin;
    const { event: joined } = await appendEvent(nats.store, {
      silo: SpendingExample.Silo, subject: `member-${id}`,
      type: SharedEvent.MemberJoined, data: {
        memberId: id, role, email: `${id}@example.test`, displayName: id,
      },
      id: `current-effect-${++serial}`, commandId: `change-${serial}`,
      source: 'opencrane-server', principal: { kind: MessageField.Human, id: AccessRole.Owner }
    });
    if (id !== SpendingExample.Denied)
      await auth.handler.handle(joined, database);
  }
  await appendEvent(nats.store, {
    silo: SpendingExample.Silo, subject: 'member-removed',
    type: SpendingExample.MemberRemoved, data: { memberId: SpendingExample.Removed,
      removedBy: AccessRole.Owner },
    id: `current-effect-${++serial}`, commandId: `change-${serial}`,
    source: 'opencrane-server', principal: { kind: MessageField.Human, id: AccessRole.Owner }
  });
  await appendEvent(nats.store, {
    silo: SpendingExample.Silo, subject: 'member-demoted',
    type: SharedEvent.MemberRoleChanged, data: {
      memberId: 'demoted', previousRole: AccessRole.Admin, newRole: AccessRole.Member,
        changedBy: AccessRole.Owner,
    },
    id: `current-effect-${++serial}`, commandId: `change-${serial}`,
    source: 'opencrane-server', principal: { kind: MessageField.Human, id: AccessRole.Owner }
  });
  actor = new BudgetActor(nats.store, SpendingExample.Silo, now);
  await actor.start(20_000, 20_000, SpendingExample.Sales);
  for (let index = 0; index < 63; index++) {
    const payingGroupId = index % 2 === 0 ? SpendingExample.Sales : SpendingExample.Support;
    const assistantId = `${payingGroupId}-assistant`;
    const call = { model: 'gpt-6-luna', priceTableId, payingGroupId, assistantId,
      computerId: 'private-computer', requesterId: AccessRole.Owner, conversationId: 'private-chat',
      turnId: 'private-turn', threadId: 'private-thread', contextDigest: '0'.repeat(64) };
    const permitId = await actor.beginCall(call);
    permits.push(permitId);
    const position = await nats.store.head();
    expected.push({ permitId, position, payingGroupId, assistantId,
      reservedAt: clock.toISOString(), heldCents: 0, settledCents: null,
      state: SpendingExample.OutcomeUnknown, conflict: false, budgetPosition: position, effectPosition: 0 });
  }
  clock = new Date('2026-10-01T00:01:00.000Z');
  await actor.period();
  await resolution(permits[1]!, 70);
  Object.assign(expected[1]!, { state: SpendingExample.Pending,
    effectPosition: await nats.store.head() });
  for (const cents of [70, 180]) {
    const saved = await resolution(permits[2]!, cents);
    const effectPosition = await nats.store.head();
    await actor.settleRecorded(permits[2]!, saved.id);
    Object.assign(expected[2]!, { settledCents: cents, conflict: cents === 180,
      effectPosition, budgetPosition: effectPosition + 1 });
  }
  const foreign = new BudgetActor(nats.store, SpendingExample.Foreign, now);
  await foreign.start(1000, 1000, SpendingExample.Foreign);
  const foreignCall = { ...actor.state.reservations[0]!.call,
    payingGroupId: SpendingExample.Foreign, assistantId: SpendingExample.Foreign };
  await foreign.beginCall(foreignCall);
  await initialiseBudgetProjection(database, nats.reader, logger);
  runner = new ProjectionRunner(database, nats.reader, logger);
  app = buildServer(config, { integrations: options });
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
async function request(query: string = SpendingExample.Empty, sub: string = AccessRole.Owner,
  orgId: string = SpendingExample.Organisation, route: string = SpendingExample.CurrentRoute)
{
  const session = { sub, orgId, roles: [], authTime: 1790856000, exp: 2000000000 };
  const headers = { cookie: sessionCookie(config, session).cookie };
  const response = await app.inject({ method: HttpMethod.Read,
    url: `/api/org/spending${route}?${query}`, headers });
  assert.equal(response.headers['cache-control'], 'no-store');
  const bodyCheck = expect(response.body);
  bodyCheck.not.toContain('private-');
  return response;
}

/** Check the report shape and cache policy before returning its rows. */
async function page(query: string = SpendingExample.Empty, sub: string = AccessRole.Owner)
{
  const response = await request(query, sub);
  assert.equal(response.statusCode, 200);
  assert.equal(response.headers['cache-control'], 'no-store');
  const bodyCheck = expect(response.body);
  bodyCheck.not.toContain('private-');
  return currentEffectsResponseSchema.parse(response.json());
}
beforeAll(initialise, 120_000);
afterAll(close);

/** Follow the continuation until every permitted record has appeared exactly once. */
async function pagesRecords(sub: string)
{
  const found: typeof expected = [];
  let next: string | null = null;
  do {
    const query = next === null ? SpendingExample.Empty : `continuation=${next}`;
    const result = await page(query, sub);
    assert.ok(result.rows.length <= 20);
    found.push(...result.rows);
    next = result.next;
  } while (next);
  const foundCheck = expect(found);
  foundCheck.toEqual(expected);
  assert.equal(found.length, 63);
}
it.each([AccessRole.Owner, AccessRole.Admin])('pages original holds, pending and conflicting money as %s',
  pagesRecords);

/** Check the public response to a malformed page request. */
async function invalidQuery(query: string)
{
  const response = await request(query);
  assert.equal(response.statusCode, 400);
  const jsonCheck = expect(refusedReport(response));
  jsonCheck.toEqual({ status: SpendingExample.Refused });
}
it.each(['limit=0', 'limit=51', 'limit=1.5', 'limit=2&limit=3', 'permitId=anything', 'assistantId=anything',
  'permitId=a&permitId=b', 'after=1', 'month=2026-10', 'total=true'])(
  'rejects invalid query %s', invalidQuery);

/** Reject a continuation bound to a different route, filter or projection. */
async function continuations()
{
  const first = await page('limit=1');
  const saved = await request('limit=1', AccessRole.Owner, SpendingExample.Organisation,
    SpendingExample.HistoryRoute);
  const savedPage = spendingEffectsResponseSchema.parse(saved.json());
  const [encoded, signature] = first.next!.split('.');
  const changed = signature![0] === SpendingExample.FirstByte ? SpendingExample.OtherByte : SpendingExample.FirstByte;
  const altered = `${encoded}.${changed}${signature!.slice(1)}`;
  for (const query of [`limit=1&continuation=${savedPage.next}`,
    `limit=2&continuation=${first.next}`, `limit=1&continuation=${altered}`,
    `limit=1&continuation=${first.next}!`]) {
    const response = await request(query);
    assert.equal(response.statusCode, 409);
    const jsonCheck = expect(refusedReport(response));
    jsonCheck.toEqual({ status: SpendingExample.Restart });
  }
  const crossRoute = await request(`limit=1&continuation=${first.next}`,
    AccessRole.Owner, SpendingExample.Organisation, SpendingExample.HistoryRoute);
  assert.equal(crossRoute.statusCode, 409);
  const responseCheck = expect((await page(`limit=1&continuation=${first.next}`)).rows);
  responseCheck.toEqual([expected[1]]);
  const originalBinding = options.binding;
  const foreignBinding = await createStore(fga.apiUrl, SpendingExample.Foreign);
  const { event: joined } = await appendEvent(nats.store, {
    silo: SpendingExample.Foreign, subject: 'member-foreign-owner',
    type: SharedEvent.MemberJoined, data: {
      memberId: 'foreign-owner', role: AccessRole.Owner, email: 'owner@example.test', displayName: 'Owner',
    },
    id: `current-effect-${++serial}`, commandId: `change-${serial}`,
    source: 'opencrane-server', principal: { kind: MessageField.Human, id: AccessRole.Owner }
  });
  const foreignAuth = memberAuthorisation(foreignBinding);
  await foreignAuth.handler.handle(joined, pgDb(dbs.queue));
  options.silo = SpendingExample.Foreign;
  options.binding = foreignBinding;
  try {
    const response = await request(`limit=1&continuation=${first.next}`, 'foreign-owner');
    assert.equal(response.statusCode, 409);
  } finally {
    options.silo = SpendingExample.Silo;
    options.binding = originalBinding;
  }
  await options.modelDb!.query('DELETE FROM model_current_effects WHERE permit_id = $1',
    [permits[0]]);
  await rebuildBudgetProjection(pgDb(dbs.queue), nats.reader, logger);
  assert.equal((await request(`limit=1&continuation=${first.next}`)).statusCode, 409);
}
it('refuses altered, cross-route, cross-silo, changed-query and rebuilt continuations', continuations);

/** Give a former or unrecognised member the same refusal even on a failed read. */
async function finalAccess(kind: string)
{
  const database = options.modelDb!;
  const original = database.query.bind(database);
  /** Observe this report query without changing the original parameters or deadline. */
  const query: typeof original = async function observe<Arguments extends Parameters<typeof original>>(
    ...parameters: Arguments
  )
  {
    if (kind === SpendingExample.Failed)
      throw new Error('private-load-error');
    return original(parameters[0], parameters[1], parameters[2]);
  };
  database.query = query;
  try {
    const queryString = kind === SpendingExample.Bad ? SpendingExample.BadQuery : SpendingExample.Empty;
    for (const sub of [SpendingExample.Removed, 'demoted', SpendingExample.Denied,
      SpendingExample.Foreign]) {
      const response = await request(queryString, sub);
      assert.equal(response.statusCode, 403);
      const jsonCheck = expect(refusedReport(response));
      jsonCheck.toEqual({ status: SpendingExample.Refused });
    }
    assert.equal((await request(queryString, AccessRole.Owner, SpendingExample.Foreign)).statusCode, 403);
  } finally {
    database.query = original;
  }
}
it.each(['loaded', SpendingExample.Failed, SpendingExample.Bad])('gives equal refusals after %s loads',
  finalAccess);

/** Change a projection or membership before the database returns its result. */
async function duringRead(action: string)
{
  await runner.run(budgets);
  const database = options.modelDb!;
  const original = database.query.bind(database);
  /** Observe this report query without changing the original parameters or deadline. */
  const query: typeof original = async function observe<
    Row extends Awaited<ReturnType<typeof original>>['rows'][number],
    Arguments extends Parameters<typeof original>,
  >(...parameters: Arguments)
  {
    const sql = parameters[0];
    const result = await original<Row>(sql, parameters[1], parameters[2]);
    if (sql.includes('FROM model_current_effects')) {
      if (action === SpendingExample.Slow) {
        await delay(2100);
      } else if (action === SpendingExample.Rebuild) {
        await original('UPDATE projection_generations SET generation = generation + 1');
      } else if (action === SpendingExample.Chat) {
        // Seed unrelated fixture history without passing it through command validation.
        const record = {
          ...event(`current-effect-${++serial}`, 'conversation-private', SharedEvent.ConversationCreated),
          silo: SpendingExample.Silo, data: getEventDefinition(SharedEvent.ConversationCreated)!.example,
          commandId: `change-${serial}`, source: 'opencrane-server',
          principal: { kind: MessageField.Human, id: AccessRole.Owner },
        };
        await nats.seed([record]);
      } else if (action.startsWith('remove')) {
        await appendEvent(nats.store, {
          silo: SpendingExample.Silo, subject: 'member-admin',
          type: SpendingExample.MemberRemoved, data: { memberId: AccessRole.Admin,
            removedBy: AccessRole.Owner },
          id: `current-effect-${++serial}`, commandId: `change-${serial}`,
          source: 'opencrane-server', principal: { kind: MessageField.Human, id: AccessRole.Owner }
        });
        if (action === SpendingExample.RemoveFailed)
          throw new Error('private-load-error');
      } else {
        await appendEvent(nats.store, {
          silo: SpendingExample.Silo, subject: 'member-admin',
          type: SharedEvent.MemberRoleChanged, data: {
            memberId: AccessRole.Admin, previousRole: AccessRole.Admin, newRole: AccessRole.Member,
              changedBy: AccessRole.Owner,
          },
          id: `current-effect-${++serial}`, commandId: `change-${serial}`,
          source: 'opencrane-server', principal: { kind: MessageField.Human, id: AccessRole.Owner }
        });
        if (action === SpendingExample.DemoteFailed)
          throw new Error('private-load-error');
      }
    }
    return result;
  };
  database.query = query;
  try {
    const changesAccess = action.startsWith('demote') || action.startsWith('remove');
    const sub = changesAccess ? AccessRole.Admin : AccessRole.Owner;
    const response = await request(SpendingExample.Empty, sub);
    const statuses: Record<string, number> = { chat: 200, slow: 503, rebuild: 503,
      demote: 403, [SpendingExample.DemoteFailed]: 403, remove: 403, [SpendingExample.RemoveFailed]: 403 };
    assert.equal(response.statusCode, statuses[action]);
  } finally {
    database.query = original;
    await appendEvent(nats.store, {
      silo: SpendingExample.Silo, subject: 'member-admin',
      type: SharedEvent.MemberJoined, data: {
        memberId: AccessRole.Admin, role: AccessRole.Admin, email: 'admin@example.test',
          displayName: 'Admin',
      },
      id: `current-effect-${++serial}`, commandId: `change-${serial}`,
      source: 'opencrane-server', principal: { kind: MessageField.Human, id: AccessRole.Owner }
    });
    await runner.run(budgets);
  }
}
it.each([SpendingExample.Chat, SpendingExample.Slow, SpendingExample.Rebuild, 'demote',
  SpendingExample.DemoteFailed, 'remove', SpendingExample.RemoveFailed])(
  'checks access after loading and ignores unrelated activity: %s', duringRead);

/** Refuse to report an amount when the projection cannot confirm it. */
async function unavailable(kind: string)
{
  const database = options.modelDb!;
  const original = database.query.bind(database);
  /** Observe this report query without changing the original parameters or deadline. */
  const query: typeof original = async function observe<Arguments extends Parameters<typeof original>>(
    ...parameters: Arguments
  )
  {
    const sql = parameters[0];
    if (kind === SpendingExample.Missing)
      throw new Error('private-database-error');
    if (kind === SpendingExample.Malformed && sql.includes('FROM model_current_effects')) {
      return original(`SELECT 'private-malformed' AS state`);
    }
    if (sql.includes('SELECT version')) {
      if (kind === SpendingExample.Old)
        return original('SELECT 4 AS version, 999 AS sequence, 1 AS generation');
      if (kind === SpendingExample.Absent)
        return { rows: [] };
    }
    return original(parameters[0], parameters[1], parameters[2]);
  };
  if (kind === SpendingExample.Lag)
    await resolution(permits[1]!, 70);
  database.query = query;
  try {
    const response = await request();
    assert.equal(response.statusCode, 503);
    const jsonCheck = expect(refusedReport(response));
    jsonCheck.toEqual({ status: SpendingExample.Unavailable });
  } finally {
    database.query = original;
    await runner.run(budgets);
  }
}
it.each([SpendingExample.Missing, SpendingExample.Old, SpendingExample.Absent, SpendingExample.Lag,
  SpendingExample.Malformed])('refuses %s projections safely', unavailable);

/** Keep a database lock until the report gives up and verify recovery afterwards. */
async function blockedRead()
{
  const client = await dbs.queue.connect();
  await client.query('BEGIN');
  await client.query('LOCK TABLE model_current_effects IN ACCESS EXCLUSIVE MODE');
  const pending = request();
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
it('expires blocked data within the shared deadline without reporting lost access', blockedRead);

/** Check the read deadline, selected columns and absence of side effects. */
async function boundedReadOnly()
{
  const database = options.modelDb!;
  const original = database.query.bind(database);
  const readStream = nats.store.readStream.bind(nats.store);
  const head = nats.store.head.bind(nats.store);
  const before = await head();
  const state = structuredClone(actor.state);
  let deadline: number | undefined;
  let captures = 0;
  let memberReads = 0;

  /** Record the single saved position and deadline used for the page. */
  async function capture(subject?: string, readDeadline?: number)
  {
    assert.equal(subject, undefined);
    deadline = readDeadline;
    captures += 1;
    return head(subject, readDeadline);
  }
  /** Observe this report query without changing the original parameters or deadline. */
  const query: typeof original = async function observe<Arguments extends Parameters<typeof original>>(
    ...parameters: Arguments
  )
  {
    const sql = parameters[0];
    assert.doesNotMatch(sql, /FROM model_budgets|FROM model_budget_effects|SELECT \*/u);
    assert.equal(parameters[2]?.deadline, deadline);
    assert.ok(deadline !== undefined && deadline > performance.now());
    if (sql.includes('FROM model_current_effects'))
      assert.equal(parameters[1]?.at(-1), 51);
    return original(parameters[0], parameters[1], parameters[2]);
  };

  /** Allow only the small streams that determine whether the caller can read the report. */
  function read(...args: Parameters<typeof readStream>)
  {
    assert.match(args[0], /^(member-|ownership-)/u);
    if (args[0] === SpendingExample.OwnerStream)
      memberReads += 1;
    return readStream(...args);
  }
  database.query = query;
  nats.store.readStream = read;
  nats.store.head = capture;
  try {
    const result = await page('limit=50');
    assert.equal(result.rows.length, 50);
    assert.equal(result.sequence, before);
    assert.equal(captures, 1);
    assert.equal(memberReads, 1);
  } finally {
    database.query = original;
    nats.store.readStream = readStream;
    nats.store.head = head;
  }
  const beforeReplay = await page('limit=50');
  await rebuildBudgetProjection(pgDb(dbs.queue), nats.reader, logger, { verify: true });
  const responseCheck = expect((await page('limit=50')).rows);
  responseCheck.toEqual(beforeReplay.rows);
  const stateCheck = expect(actor.state);
  stateCheck.toEqual(state);
  assert.equal(await head(), before);
  assert.equal(outsideCalls, 0);
}
it('uses one bounded position and deadline; GET and replay leave holds and outside work alone',
  boundedReadOnly);

/** Reject extra private fields and amounts that cannot be represented safely. */
async function strictReply()
{
  const result = await page();
  const schema = currentEffectsResponseSchema;
  for (const field of ['heldCents', 'settledCents']) {
    for (const amount of [-1, 0.5, Number.MAX_SAFE_INTEGER + 1]) {
      const rows = [{ ...result.rows[0], [field]: amount }];
      assert.equal(schema.safeParse({ ...result, rows }).success, false);
    }
  }
  const rows = [{ ...result.rows[0], evidence: 'private-evidence' }];
  assert.equal(schema.safeParse({ ...result, rows }).success, false);
  assert.equal(schema.safeParse({ ...result, totalCents: 0 }).success, false);
}
it('rejects unsafe cents and private or extra reply fields', strictReply);
