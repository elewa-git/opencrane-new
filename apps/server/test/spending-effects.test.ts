/** @file Check each observed or resolved charge in the order recorded for a permit. */

import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { afterAll, beforeAll, expect, it } from 'vitest';

import type { SpendingEffectsResponse } from '@opencrane/protocol-models-spending/types';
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
  spendingCallsResponseSchema, spendingEffectsResponseSchema,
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
const logger = createLogger('spending-effects-test', { level: 'silent' });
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
const expected: SpendingEffectsResponse['rows'] = [];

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

/** Append an observation, missing usage or resolution and build its public row. */
async function saveEffect(index: number, silo: string = SpendingExample.Silo)
{
  const permitId = permits[index % 2]!;
  const types = [SpendingExample.Observed, SpendingExample.Uncertain, SpendingExample.Resolved] as const;
  const type = types[index % 3]!;
  const payloads = [
    { permitId, computerId: 'private-computer', tool: 'private-tool',
      destination: 'private-destination', costCents: index, outcome: SpendingExample.Success,
      usage: { inputTokens: 100, outputTokens: 10, priceTableId: 'private-tariff' } },
    { permitId, computerId: 'private-computer', reason: SpendingExample.MissingUsage },
    { permitId, reservationId: permitId, resolvedBy: AccessRole.Owner, outcome: SpendingExample.Settled,
      settledCents: 0, evidence: [{ kind: SpendingExample.ProviderReceipt, reference: 'private-receipt',
        digest: '0'.repeat(64), amountCents: 0 }] },
  ] as const;
  const { event: record } = await appendEvent(nats.store, {
    silo: silo, subject: `effect-${permitId}`,
    type: type, data: payloads[index % 3]!,
    id: `spending-effect-${++serial}`, commandId: `change-${serial}`,
    source: 'opencrane-server', principal: { kind: MessageField.Human, id: AccessRole.Owner }
  });
  const row: SpendingEffectsResponse['rows'][number] = { eventId: record.id, permitId,
    position: await nats.store.head(),
    time: record.time, type, outcome: null, costCents: null,
    settledCents: null, resolvedBy: null,
    changeRef: null };
  if (type === SpendingExample.Observed) {
    row.outcome = SpendingExample.Success;
    row.costCents = index;
  } else if (type === SpendingExample.Resolved) {
    row.outcome = SpendingExample.Settled;
    row.settledCents = 0;
    row.resolvedBy = AccessRole.Owner;
    row.changeRef = record.commandId;
  }
  return row;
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
      id: `spending-effect-${++serial}`, commandId: `change-${serial}`,
      source: 'opencrane-server', principal: { kind: MessageField.Human, id: AccessRole.Owner }
    });
    if (id !== SpendingExample.Denied)
      await auth.handler.handle(joined, database);
  }
  await appendEvent(nats.store, {
    silo: SpendingExample.Silo, subject: 'member-removed',
    type: SpendingExample.MemberRemoved, data: { memberId: SpendingExample.Removed,
      removedBy: AccessRole.Owner },
    id: `spending-effect-${++serial}`, commandId: `change-${serial}`,
    source: 'opencrane-server', principal: { kind: MessageField.Human, id: AccessRole.Owner }
  });
  await appendEvent(nats.store, {
    silo: SpendingExample.Silo, subject: 'member-demoted',
    type: SharedEvent.MemberRoleChanged, data: {
      memberId: 'demoted', previousRole: AccessRole.Admin, newRole: AccessRole.Member,
        changedBy: AccessRole.Owner,
    },
    id: `spending-effect-${++serial}`, commandId: `change-${serial}`,
    source: 'opencrane-server', principal: { kind: MessageField.Human, id: AccessRole.Owner }
  });
  actor = new BudgetActor(nats.store, SpendingExample.Silo);
  await actor.start(20_000, 20_000, SpendingExample.Sales);
  const call = { model: 'gpt-6-luna', priceTableId, payingGroupId: SpendingExample.Sales,
    assistantId: 'assistant',
    computerId: 'private-computer', requesterId: AccessRole.Owner, conversationId: 'private-chat',
    turnId: 'private-turn', threadId: 'private-thread', contextDigest: '0'.repeat(64) };
  permits.push(await actor.beginCall(call), await actor.beginCall(call));
  for (let index = 0; index < 63; index++) {
    expected.push(await saveEffect(index));
    await saveEffect(index, SpendingExample.Foreign);
  }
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
function request(query: string = SpendingExample.Empty, sub: string = AccessRole.Owner,
  orgId: string = SpendingExample.Organisation, route: string = SpendingExample.HistoryRoute)
{
  const session = { sub, orgId, roles: [], authTime: 1790856000, exp: 2000000000 };
  const headers = { cookie: sessionCookie(config, session).cookie };
  return app.inject({ method: HttpMethod.Read, url: `/api/org/spending${route}?${query}`, headers });
}

/** Check the report shape and cache policy before returning its rows. */
async function page(query: string = SpendingExample.Empty, sub: string = AccessRole.Owner)
{
  const response = await request(query, sub);
  assert.equal(response.statusCode, 200);
  assert.equal(response.headers['cache-control'], 'no-store');
  const bodyCheck = expect(response.body);
  bodyCheck.not.toContain('private-');
  return spendingEffectsResponseSchema.parse(response.json());
}
beforeAll(initialise, 120_000);
afterAll(close);

/** Follow the continuation until every permitted record has appeared exactly once. */
async function pagesRecords(sub: string)
{
  for (const permitId of [undefined, permits[0], SpendingExample.Absent]) {
    const found: typeof expected = [];
    const filter = permitId === undefined ? SpendingExample.Empty : `permitId=${permitId}&`;
    let next: string | null = null;
    do {
      let query = filter;
      if (next !== null)
        query += `continuation=${next}`;
      const result = await page(query, sub);
      assert.ok(result.rows.length <= 20);
      found.push(...result.rows);
      next = result.next;
    } while (next);

    /** Select expected rows independently of the database query. */
    function matches(row: SpendingEffectsResponse['rows'][number])
    {
      return permitId === undefined || row.permitId === permitId;
    }
    const foundCheck = expect(found);
    foundCheck.toEqual(expected.filter(matches));
  }
}
it.each([AccessRole.Owner, AccessRole.Admin])('pages separate mixed records without gaps or foreign rows as %s',
  pagesRecords);

/** Check the public response to a malformed page request. */
async function invalidQuery(query: string)
{
  const response = await request(query);
  assert.equal(response.statusCode, 400);
  const jsonCheck = expect(refusedReport(response));
  jsonCheck.toEqual({ status: SpendingExample.Refused });
}
it.each(['limit=0', 'limit=51', 'limit=1.5', 'limit=2&limit=3', 'permitId=', 'permitId=*',
  'permitId=a&permitId=b', 'after=1', 'month=2026-10', 'total=true'])(
  'rejects invalid query %s', invalidQuery);

/** Reject a continuation bound to a different route, filter or projection. */
async function continuations()
{
  const first = await page(`limit=1&permitId=${permits[0]}`);
  const calls = await request('limit=1', AccessRole.Owner, SpendingExample.Organisation,
    SpendingExample.Empty);
  const callPage = spendingCallsResponseSchema.parse(calls.json());
  const [encoded, signature] = first.next!.split('.');
  const changed = signature![0] === SpendingExample.FirstByte ? SpendingExample.OtherByte : SpendingExample.FirstByte;
  const altered = `${encoded}.${changed}${signature!.slice(1)}`;
  for (const query of [`continuation=${callPage.next}`, `continuation=${first.next}`,
    `permitId=${permits[1]}&continuation=${first.next}`,
    `permitId=${permits[0]}&continuation=${altered}`]) {
    const response = await request(query);
    assert.equal(response.statusCode, 409);
    const jsonCheck = expect(refusedReport(response));
    jsonCheck.toEqual({ status: SpendingExample.Restart });
  }
  const responseCheck = expect((await page(`permitId=${permits[0]}&limit=1&continuation=${first.next}`)).rows);
  responseCheck
    .toEqual([expected[2]]);
  await options.modelDb!.query('DELETE FROM model_budget_effects WHERE event_id = $1',
    [expected[0]!['eventId']]);
  await rebuildBudgetProjection(pgDb(dbs.queue), nats.reader, logger);
  assert.equal((await request(`permitId=${permits[0]}&continuation=${first.next}`)).statusCode, 409);
}
it('requires restart for call pages, changed permits, signatures and rebuilt generations',
  continuations);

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
    if (sql.includes('FROM model_budget_effects')) {
      if (action === SpendingExample.Slow) {
        await delay(2100);
      } else if (action === SpendingExample.Rebuild) {
        await original('UPDATE projection_generations SET generation = generation + 1');
      } else if (action === SpendingExample.Chat) {
        // Seed unrelated fixture history without passing it through command validation.
        const record = {
          ...event(`spending-effect-${++serial}`, 'conversation-private', SharedEvent.ConversationCreated),
          silo: SpendingExample.Silo, data: getEventDefinition(SharedEvent.ConversationCreated)!.example,
          commandId: `change-${serial}`, source: 'opencrane-server',
          principal: { kind: MessageField.Human, id: AccessRole.Owner },
        };
        await nats.seed([record]);
      } else {
        await appendEvent(nats.store, {
          silo: SpendingExample.Silo, subject: 'member-admin',
          type: SharedEvent.MemberRoleChanged, data: {
            memberId: AccessRole.Admin, previousRole: AccessRole.Admin, newRole: AccessRole.Member,
              changedBy: AccessRole.Owner,
          },
          id: `spending-effect-${++serial}`, commandId: `change-${serial}`,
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
    const response = await request(SpendingExample.Empty,
      action.startsWith('demote') ? AccessRole.Admin : AccessRole.Owner);
    const statuses: Record<string, number> = { chat: 200, slow: 503, rebuild: 409,
      demote: 403, [SpendingExample.DemoteFailed]: 403 };
    assert.equal(response.statusCode, statuses[action]);
  } finally {
    database.query = original;
    await appendEvent(nats.store, {
      silo: SpendingExample.Silo, subject: 'member-admin',
      type: SharedEvent.MemberRoleChanged, data: {
        memberId: AccessRole.Admin, previousRole: AccessRole.Member, newRole: AccessRole.Admin,
          changedBy: AccessRole.Owner,
      },
      id: `spending-effect-${++serial}`, commandId: `change-${serial}`,
      source: 'opencrane-server', principal: { kind: MessageField.Human, id: AccessRole.Owner }
    });
    await runner.run(budgets);
  }
}
it.each([SpendingExample.Chat, SpendingExample.Slow, SpendingExample.Rebuild, 'demote',
  SpendingExample.DemoteFailed])(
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
    if (sql.includes('SELECT version')) {
      if (kind === SpendingExample.Old)
        return original('SELECT 4 AS version, 999 AS sequence, 1 AS generation');
      if (kind === SpendingExample.Absent)
        return { rows: [] };
    }
    return original(parameters[0], parameters[1], parameters[2]);
  };
  if (kind === SpendingExample.Lag)
    await saveEffect(64);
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
it.each([SpendingExample.Missing, SpendingExample.Old, SpendingExample.Absent,
  SpendingExample.Lag])('refuses %s projections safely', unavailable);

/** Keep a database lock until the report gives up and verify recovery afterwards. */
async function blockedRead()
{
  const client = await dbs.queue.connect();
  await client.query('BEGIN');
  await client.query('LOCK TABLE model_budget_effects IN ACCESS EXCLUSIVE MODE');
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
    const sqlCheck = expect(sql);
    sqlCheck.not.toContain('FROM model_budgets');
    assert.equal(parameters[2]?.deadline, deadline);
    assert.ok(deadline !== undefined && deadline > performance.now());
    if (sql.includes('FROM model_budget_effects'))
      assert.equal(parameters[1]?.at(-1), 51);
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
  nats.store.head = capture;
  try {
    const result = await page('limit=50');
    assert.equal(result.rows.length, 50);
    assert.equal(result.sequence, before);
    assert.equal(captures, 1);
  } finally {
    database.query = original;
    nats.store.readStream = readStream;
    nats.store.head = head;
  }
  const callResponse = await request(SpendingExample.Empty, AccessRole.Owner,
    SpendingExample.Organisation, SpendingExample.Empty);
  const calls = spendingCallsResponseSchema.parse(callResponse.json());
  for (const call of calls.rows) {
    assert.equal(call.heldCents, 0);
    assert.equal(call.settledCents, null);
  }
  await rebuildBudgetProjection(pgDb(dbs.queue), nats.reader, logger, { verify: true });
  const responseCheck = expect((await page('limit=50')).rows);
  responseCheck.toEqual(expected.slice(0, 50));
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
  const schema = spendingEffectsResponseSchema;
  for (const field of ['costCents', 'settledCents']) {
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
