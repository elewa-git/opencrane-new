/** @file Exercise personal and organisation routine lists across access changes and replay. */

import assert from 'node:assert/strict';
import { afterEach, beforeEach, it, vi } from 'vitest';
import { z } from 'zod';

import { encodeSession } from '@opencrane/auth/session';
import { testAuthConfig } from '@opencrane/auth/testing/fixtures';
import { createStore } from '@opencrane/authz/client';
import { memberAuthorisation } from '@opencrane/authz/members';
import { openfga } from '@opencrane/authz/testing';
import { event, natsFixture } from '@opencrane/nats-broker-fixture';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import * as models from '@opencrane/models/approvals';
import { createLogger } from '@opencrane/observability';
import { listCursor } from '@opencrane/projections-pagination';
import type { Db, Query } from '@opencrane/projections/db';
import { rebuildRoutineProjection } from '@opencrane/projections/routine-rebuild';
import { routines } from '@opencrane/projections/routines';
import { ProjectionRunner } from '@opencrane/projections/runner';
import { database } from '@opencrane/projections-database/testing';

import { joinedMember, routine } from '../../../../../libs/authz/main/test/routine-fixture.ts';
import { routineMetadataSchema } from '../../../src/routines/reads/routine-read.ts';
import { buildServer } from '../../../src/server.ts';
import { ActorId, AccessRole, HttpMethod } from '../../conversations/examples.ts';
import { RoutineExample, RoutineRecord, restartReply } from '../examples.ts';

const setupTimeoutMs = 30_000;
const fullViewTimeoutMs = 60_000;
const lockedQueryTimeoutMs = 15_000;
const defaultPage = '';
const organisation = 'org-test';
const outsider = 'outsider';
const outsiderSilo = 'foreign';
const administrator = 'admin';
const newAdministrator = 'other-admin';
const ownView = 'mine';
const adminView = 'all';
const refusedPage = 'refused';
const unavailablePage = 'unavailable';
const refusedReply = z.strictObject({ status: z.literal(refusedPage) });
const unavailableReply = z.strictObject({ status: z.literal(unavailablePage) });
const failureMarker = 'private-canary';
const hiddenRoutine = 'private';
const firstId = 'first';
const lastId = 'last';
const orderId = 'orders';
const laterId = 'later';
const retiredId = 'retired';
const removedMember = 'member.removed';
const roleChanged = 'member.role_changed';
const pageSelect = 'FROM routines WHERE';
const progressSelect = 'JOIN projection_generations';
const unavailableCase = {
  Missing: 'missing', Lagging: 'lagging', Generation: 'generation', Checkpoint: 'checkpoint',
} as const;
const accessCase = {
  Reassign: 'reassign', Remove: 'remove', Failed: 'remove-failed', Rebuild: 'rebuild',
  FinalRemoval: 'remove-final', FinalReassignment: 'reassign-final', Demote: 'demote',
} as const;
const adminLoad = {
  Empty: 'empty', Rows: 'rows', Failed: 'failed', Malformed: 'malformed',
} as const;
const reassignAfter = { Candidates: 'candidates', Final: 'final' } as const;

const readers = [[ownView, ActorId.Alice], [adminView, administrator]];
const config = testAuthConfig({ expectedOrgId: organisation });
const logger = createLogger('routine-list-test', { level: 'silent' });
let nats: Awaited<ReturnType<typeof natsFixture>>;
let fga: Awaited<ReturnType<typeof openfga>>;
let storage: Awaited<ReturnType<typeof database>>;
let binding: Awaited<ReturnType<typeof createStore>>;
let runner: ProjectionRunner;
let app: ReturnType<typeof buildServer>;
let db: Db;
let logs: string[];

function write(line: string)
{
  logs.push(line);
}

function memberId(_silo: string, _issuer: string, sub: string)
{
  return Promise.resolve(sub);
}

function record(id: string, owner: string = ActorId.Alice, type: string = RoutineRecord.Created)
{
  const saved = routine(type, owner, `${type}-${id}`);
  if (!saved.data || typeof saved.data !== 'object')
    throw new Error('Missing fixture data');
  const data = { ...saved.data, routineId: id };
  return { ...saved, subject: `routine-${id}`, data };
}

async function save(saved: EventEnvelope, iam = true, project = true)
{
  await nats.seed([saved]);
  const auth = memberAuthorisation(binding, nats.store);
  if (iam && auth.handler.eventTypes.includes(saved.type))
    await auth.handler.handle(saved, db);
  if (project)
    await runner.run(routines);
}

async function setup()
{
  logs = [];
  storage = await database('pg');
  db = storage.db;
  nats = await natsFixture();
  fga = await openfga();
  binding = await createStore(fga.apiUrl, RoutineExample.Silo);
  runner = new ProjectionRunner(db, nats.reader, logger);
  await runner.initialise(routines);
  for (const actor of [ActorId.Alice, administrator, ActorId.Bob])
    await save(joinedMember(actor));
  const memberReads = {
    silo: RoutineExample.Silo, store: nats.store, binding, db, feed: { memberId },
  };
  app = buildServer(config, { memberReads, logDestination: { write } });
}

async function cleanup()
{
  vi.restoreAllMocks();
  await app?.close();
  await fga?.close();
  await nats?.close();
  await storage?.close();
}
beforeEach(setup, setupTimeoutMs);
afterEach(cleanup);

function memberHeaders(actor: string, orgId: string)
{
  const session = { sub: actor, orgId, roles: [], authTime: 1790856000, exp: 2000000000 };
  const token = encodeSession(config, session);
  return { cookie: `${config.cookieName}=${token}` };
}

function request(
  query = defaultPage, actor: string = ActorId.Alice, orgId = organisation, view = ownView,
)
{
  const headers = memberHeaders(actor, orgId);
  const pageRequest = { method: HttpMethod.Read, url: `/api/routines?view=${view}&${query}`, headers };
  return app.inject(pageRequest);
}

type Item = z.infer<typeof routineMetadataSchema>;
const integer = z.int();
const sequence = integer.nonnegative();
const token = z.string();
const listReply = z.strictObject({
  rows: z.array(routineMetadataSchema), next: token.nullable(), complete: z.boolean(),
  executionAvailable: z.literal(false), generation: sequence, sequence,
});
const adminQuery = z.tuple([z.literal(RoutineExample.Silo), z.number(), z.number()]);
const ownQuery = z.tuple([
  z.literal(RoutineExample.Silo), z.enum([ActorId.Alice, administrator]), z.number(), z.number(),
]);
const checkedOwner = z.object({ ownerId: z.literal(ActorId.Alice) });

async function page(query = defaultPage, actor: string = ActorId.Alice, view = ownView)
{
  const response = await request(query, actor, organisation, view);
  assert.equal(response.statusCode, 200);
  assert.equal(response.headers['cache-control'], 'no-store');
  assert.doesNotMatch(response.body + logs.join(''),
    /private-canary|ciphertext|key:1|orders-bot|conversationId|resultReference|Cents/u);
  const result = listReply.parse(response.json());
  assert.equal(result.executionAvailable, false);
  const fields = Object.keys(result);
  fields.sort();
  assert.deepEqual(fields,
    ['complete', 'executionAvailable', 'generation', 'next', 'rows', 'sequence']);
  return result;
}

function identity(row: Item)
{
  return row.routineId;
}

async function boundedPages()
{
  const expected = [retiredId];
  await save({ ...record(outsiderSilo), silo: outsiderSilo }, false);
  await save(record(retiredId));
  await save(record(retiredId, ActorId.Alice, RoutineRecord.Retired));
  for (let index = 0; index < 55; index++) {
    const id = `own-${index}`;
    await save(record(id));
    await save(record(`other-${index}`, ActorId.Bob));
    expected.push(id);
  }
  const position = await nats.store.head();
  const append = vi.spyOn(nats.store, 'append');
  const approval = vi.spyOn(models, 'readApproval');
  const originalQuery = db.query.bind(db);
  async function boundedQuery<Parameter>(
    sql: string, values?: Parameter[], options?: Parameters<Query['query']>[2],
  )
  {
    const result = await originalQuery(sql, values, options);
    if (sql.includes(pageSelect)) {
      const [, , , limit] = ownQuery.parse(values);
      assert.ok(result.rows.length <= limit);
      assert.ok(result.rows.length <= 51);
      for (let index = 0; index < result.rows.length; index++) {
        checkedOwner.parse(result.rows[index]);
        assert.ok(!('state' in result.rows[index]!));
      }
    }
    return result;
  }
  const boundedQuerySpy = vi.spyOn(db, 'query');
  boundedQuerySpy.mockImplementation(boundedQuery);
  const read = nats.store.readStream.bind(nats.store);
  async function* limited(subject: string, from?: number, deadline?: number)
  {
    assert.doesNotMatch(subject, /conversation|\*/u);
    assert.doesNotMatch(subject, /^routine-other-/u);
    yield* read(subject, from, deadline);
  }
  const limitedSpy = vi.spyOn(nats.store, 'readStream');
  limitedSpy.mockImplementation(limited);
  const first = await page('limit=50');
  assert.equal(first.rows.length, 50);
  assert.equal(first.complete, false);
  const last = await page(`limit=50&continuation=${first.next}`);
  const rows = [...first.rows, ...last.rows];
  assert.deepEqual(rows.map(identity), expected);
  assert.equal(rows[0]?.status, RoutineExample.Retired);
  assert.equal(last.next, null);
  assert.equal(last.complete, true);
  assert.equal((await page()).rows.length, 20);
  assert.deepEqual((await page('', administrator)).rows, []);
  await rebuildRoutineProjection(db, nats.reader, logger, { verify: true });
  assert.deepEqual((await page('limit=50')).rows, first.rows);
  const stale = await request(`limit=50&continuation=${first.next}`);
  assert.equal(stale.statusCode, 409);
  restartReply.parse(stale.json());
  assert.equal(append.mock.calls.length, 0);
  assert.equal(approval.mock.calls.length, 0);
  assert.equal(await nats.store.head(), position);
}
it('pages over fifty own routines among other owners, including retirement, without effects',
  boundedPages, fullViewTimeoutMs);

async function filteredPages(view: string, actor: string)
{
  await save(record(firstId));
  await save(record('denied'), false);
  await save(record(lastId));
  const first = await page('limit=1', actor, view);
  const middle = await page(`limit=1&continuation=${first.next}`, actor, view);
  assert.deepEqual(middle.rows, []);
  const rendered = JSON.stringify(middle);
  assert.ok(!rendered.includes('denied'));
  assert.equal(middle.complete, false);
  assert.notEqual(middle.next, null);
  const last = await page(`limit=1&continuation=${middle.next}`, actor, view);
  assert.deepEqual(last.rows.map(identity), [lastId]);
  assert.equal(last.next, null);
  await save(record('denied-end'), false);
  const refreshed = await page('limit=3', actor, view);
  const end = await page(`limit=3&continuation=${refreshed.next}`, actor, view);
  assert.deepEqual(end.rows, []);
  assert.equal(end.next, null);
  assert.equal(end.complete, false);
}
it.each(readers)(
  'retains continuation on an empty filtered %s intermediate page', filteredPages);

async function mixedLegacyPages()
{
  await save(record(firstId));
  const baseline = await page('', administrator, adminView);
  const baselineIds = baseline.rows.map(identity);
  assert.deepEqual(baselineIds, [firstId]);
  const legacyData = { routineId: 'legacy-private-canary', assistantId: failureMarker,
    schedule: '* * * * *', createdBy: ActorId.Alice };
  const legacy = { ...record('legacy-private-canary'), data: legacyData };
  await save(legacy);
  await save(record(lastId, ActorId.Bob));
  const headers = memberHeaders(administrator, organisation);
  const detailRequest = { method: HttpMethod.Read,
    url: '/api/routines/legacy-private-canary', headers };
  const detail = await app.inject(detailRequest);
  assert.equal(detail.statusCode, 403);
  refusedReply.parse(detail.json());
  const position = await nats.store.head();
  const append = vi.spyOn(nats.store, 'append');
  for (const replay of [false, true]) {
    if (replay) {
      await rebuildRoutineProjection(db, nats.reader, logger, { verify: true });
    }
    const first = await page('limit=2', administrator, adminView);
    const firstIds = first.rows.map(identity);
    assert.deepEqual(firstIds, [firstId]);
    assert.equal(first.complete, false);
    assert.notEqual(first.next, null);
    const last = await page(`limit=2&continuation=${first.next}`, administrator, adminView);
    const lastIds = last.rows.map(identity);
    assert.deepEqual(lastIds, [lastId]);
    assert.equal(last.next, null);
    assert.equal(last.complete, true);
    const single = await page('limit=1', administrator, adminView);
    const filtered = await page(`limit=1&continuation=${single.next}`, administrator, adminView);
    assert.deepEqual(filtered.rows, []);
    assert.equal(filtered.complete, false);
    assert.notEqual(filtered.next, null);
    const following = `limit=1&continuation=${filtered.next}`;
    const afterFiltered = await page(following, administrator, adminView);
    const afterFilteredIds = afterFiltered.rows.map(identity);
    assert.deepEqual(afterFilteredIds, [lastId]);
    const all = await page('', administrator, adminView);
    const allIds = all.rows.map(identity);
    assert.deepEqual(allIds, [firstId, lastId]);
    assert.equal(all.next, null);
    assert.equal(all.complete, false);
  }
  assert.equal(append.mock.calls.length, 0);
  assert.equal(await nats.store.head(), position);
}
it('keeps mixed modern and denied legacy admin pages readable before and after replay',
  mixedLegacyPages);

async function continuations(view: string, actor: string)
{
  await save(record(firstId));
  await save(record(lastId));
  const joined = event('joined-other-admin', 'member-other-admin');
  const otherAdmin = { ...joined, data: { ...joined.data, role: AccessRole.Admin } };
  await save(otherAdmin);
  const first = await page('limit=1', actor, view);
  const lastRoutine = await nats.store.head('routine-*');
  const foreignList = ['routine-list', outsiderSilo, actor, view, 1, lastRoutine];
  const foreign = listCursor(config.cookieSecret, foreignList);
  for (const continuation of ['changed', `${first.next}x`, foreign.next([0, 1])]) {
    const parameters = `limit=1&continuation=${continuation}`;
    const changed = await request(parameters, actor, organisation, view);
    assert.equal(changed.statusCode, 409);
    restartReply.parse(changed.json());
  }
  const query = `limit=1&continuation=${first.next}`;
  const otherMember = await request(query, newAdministrator, organisation, view);
  assert.equal(otherMember.statusCode, 409);
  restartReply.parse(otherMember.json());
  const otherLimit = await request(`limit=2&continuation=${first.next}`, actor, organisation, view);
  assert.equal(otherLimit.statusCode, 409);
  restartReply.parse(otherLimit.json());
  await save(event('chat', 'conversation-busy'), false, false);
  const afterChat = await page(query, actor, view);
  assert.deepEqual(afterChat.rows.map(identity), [lastId]);
  await save(record('new'));
  const stale = await request(query, actor, organisation, view);
  assert.equal(stale.statusCode, 409);
  restartReply.parse(stale.json());
}
it.each(readers)(
  'binds %s continuations to member, silo, query and routine changes but ignores chat activity',
  continuations);

async function unreadableRoutineChanges(duringLoading: boolean)
{
  await save(record(firstId));
  await save(record('middle'));
  await save(record(lastId));
  await save(record(hiddenRoutine, ActorId.Bob));
  const headers = memberHeaders(ActorId.Alice, organisation);
  const detailRequest = { method: HttpMethod.Read, url: '/api/routines/private', headers };
  const denied = await app.inject(detailRequest);
  assert.equal(denied.statusCode, 403);
  const first = await page('limit=1');
  const query = `limit=1&continuation=${first.next}`;
  const before = await page(query);
  assert.deepEqual(before.rows.map(identity), ['middle']);
  assert.notEqual(before.next, null);
  if (duringLoading) {
    const original = db.query.bind(db);
    let progressReads = 0;
    async function retireDuringLoading<Parameter>(
      sql: string, values?: Parameter[], options?: Parameters<Query['query']>[2],
    )
    {
      const result = await original(sql, values, options);
      if (sql.includes(progressSelect)) {
        progressReads += 1;
        if (progressReads === 2) {
          await save(record(hiddenRoutine, ActorId.Bob, RoutineRecord.Retired));
        }
      }
      return result;
    }
    const retireDuringLoadingSpy = vi.spyOn(db, 'query');
    retireDuringLoadingSpy.mockImplementation(retireDuringLoading);
  } else {
    await save(record(hiddenRoutine, ActorId.Bob, RoutineRecord.Retired));
  }
  const after = await page(query);
  assert.deepEqual(after, before);
  assert.equal((await page('limit=1')).next, first.next);
}
it.each([false, true])(
  'keeps the exact HTTP page when an unreadable routine changes (during loading: %s)',
  unreadableRoutineChanges);

async function transport()
{
  assert.equal((await app.inject('/api/routines?view=mine')).statusCode, 401);
  assert.equal((await request('', ActorId.Alice, outsiderSilo)).statusCode, 403);
  assert.equal((await request('', outsider)).statusCode, 403);
  for (const query of ['limit=51', 'limit=0', 'limit=1.5', 'limit=2&limit=3',
    'ownerId=bob', 'view=all', 'extra=1']) {
    assert.equal((await request(query)).statusCode, 400);
  }
}
it('requires membership and valid bounds without an owner parameter', transport);

async function unavailable(kind: string, view: string)
{
  if (kind === unavailableCase.Missing)
    await db.query('DROP TABLE routines');
  if (kind === unavailableCase.Lagging)
    await save(record('pending'), true, false);
  if (kind === unavailableCase.Generation)
    await db.query('DELETE FROM projection_generations');
  if (kind === unavailableCase.Checkpoint)
    await db.query('DELETE FROM projection_checkpoints');
  const response = await request('', administrator, organisation, view);
  assert.equal(response.statusCode, 503);
  unavailableReply.parse(response.json());
}
const missingPages = [
  [unavailableCase.Missing, ownView], [unavailableCase.Lagging, ownView],
  [unavailableCase.Generation, ownView], [unavailableCase.Checkpoint, ownView],
  [unavailableCase.Missing, adminView], [unavailableCase.Lagging, adminView],
  [unavailableCase.Generation, adminView], [unavailableCase.Checkpoint, adminView],
];
it.each(missingPages)(
  'never calls a %s projection empty', unavailable);

async function locked(view: string)
{
  const acquired = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  async function hold(tx: Query)
  {
    await tx.query('LOCK TABLE routines IN ACCESS EXCLUSIVE MODE');
    acquired.resolve();
    await release.promise;
  }
  const pending = db.transaction(hold);
  await acquired.promise;
  try {
    assert.equal((await request('', administrator, organisation, view)).statusCode, 503);
  } finally {
    release.resolve();
    await pending;
  }
  assert.equal((await page('', administrator, view)).complete, true);
}
it.each([ownView, adminView])('bounds a locked %s candidate query', locked, lockedQueryTimeoutMs);

async function duringPage(kind: string)
{
  await save(record(orderId));
  const original = db.query.bind(db);
  let progressReads = 0;
  async function query<Parameter>(
    sql: string, values?: Parameter[], options?: Parameters<Query['query']>[2],
  )
  {
    const result = await original(sql, values, options);
    if (sql.includes(progressSelect)) {
      progressReads += 1;
      if (progressReads === 2 && kind === accessCase.FinalRemoval) {
        await save(event('removed', 'member-alice', removedMember), false, false);
        throw new Error(failureMarker);
      }
      if (progressReads === 2 && kind === accessCase.FinalReassignment) {
        await save(record(orderId, ActorId.Bob, RoutineRecord.Reassigned), false, false);
      }
    }
    if (sql.includes('FROM routines AS owned')) {
      assert.deepEqual(values, [RoutineExample.Silo, ActorId.Alice]);
      assert.ok(result.rows.length <= 1);
    }
    if (sql.includes(pageSelect)) {
      assert.deepEqual(values, [RoutineExample.Silo, ActorId.Alice, 0, 21]);
      assert.ok(result.rows.length <= 21);
      if (kind === accessCase.Reassign)
        await save(record(orderId, ActorId.Bob, RoutineRecord.Reassigned), false, false);
      if (kind === accessCase.Remove || kind === accessCase.Failed) {
        await save(event('removed', 'member-alice', removedMember), false, false);
      }
      if (kind === accessCase.Failed)
        throw new Error(failureMarker);
      if (kind === accessCase.Rebuild)
        await rebuildRoutineProjection(db, nats.reader, logger);
    }
    return result;
  }
  const querySpy = vi.spyOn(db, 'query');
  querySpy.mockImplementation(query);
  const response = await request();
  const expected: Record<string, number> = {
    [accessCase.Reassign]: 409, [accessCase.Remove]: 403, [accessCase.Failed]: 403,
    [accessCase.Rebuild]: 409, [accessCase.FinalRemoval]: 403, [accessCase.FinalReassignment]: 409,
  };
  assert.equal(response.statusCode, expected[kind]);
  if (response.statusCode === 409)
    restartReply.parse(response.json());
  else
    refusedReply.parse(response.json());
  assert.doesNotMatch(response.body + logs.join(''), /Daily orders|private-canary/u);
}
const accessChanges = [
  accessCase.Reassign, accessCase.Remove,
  accessCase.Failed, accessCase.Rebuild,
  accessCase.FinalRemoval, accessCase.FinalReassignment,
];
it.each(accessChanges)(
  'suppresses protected rows after %s during loading with stale IAM', duringPage);

async function slowHistory(view: string, actor: string)
{
  await save(record(orderId));
  const read = nats.store.readStream.bind(nats.store);
  const now = performance.now.bind(performance);
  const elapsedHistoryMs = 3_000;
  let elapsed = 0;
  function clock()
  {
    return now() + elapsed;
  }
  const clockSpy = vi.spyOn(performance, 'now');
  clockSpy.mockImplementation(clock);
  async function* slow(subject: string, from?: number, deadline?: number)
  {
    assert.match(subject, /^(routine-orders|member-alice|member-admin|ownership-test)$/u);
    assert.ok(deadline !== undefined);
    assert.ok(deadline > clock());
    yield* read(subject, from, deadline);
    if (subject === RoutineExample.RoutineStream) {
      await save(event('busy-chat', 'conversation-busy'), false, false);
      elapsed += elapsedHistoryMs;
    }
  }
  const slowSpy = vi.spyOn(nats.store, 'readStream');
  slowSpy.mockImplementation(slow);
  assert.equal((await page('', actor, view)).rows.length, 1);
}
it.each(readers)(
  'keeps %s access after slow preparatory history without reading chats', slowHistory);

async function reassignedAdmin(changingDuring: string)
{
  await save(record(orderId, administrator));
  await save(record(laterId, administrator));
  const owned = await page('', administrator);
  assert.deepEqual(owned.rows.map(identity), [orderId, laterId]);
  assert.deepEqual((await page()).rows, []);
  const read = nats.store.readStream.bind(nats.store);
  async function* replace(subject: string, from?: number, deadline?: number)
  {
    if (subject === `routine-${changingDuring}`) {
      await save(record(orderId, ActorId.Bob, RoutineRecord.Reassigned), false, false);
    }
    yield* read(subject, from, deadline);
  }
  const replaceSpy = vi.spyOn(nats.store, 'readStream');
  replaceSpy.mockImplementation(replace);
  const response = await request('', administrator);
  assert.equal(response.statusCode, 409);
  restartReply.parse(response.json());
  assert.ok(!response.body.includes('Daily orders'));
}
it.each([orderId, laterId])(
  'suppresses an admin-owned routine reassigned while loading %s history', reassignedAdmin);

async function failedHistory()
{
  await save(record(orderId));
  const read = nats.store.readStream.bind(nats.store);
  async function* fail(subject: string, from?: number, deadline?: number)
  {
    if (subject === RoutineExample.RoutineStream)
      throw new Error(failureMarker);
    yield* read(subject, from, deadline);
  }
  const failSpy = vi.spyOn(nats.store, 'readStream');
  failSpy.mockImplementation(fail);
  const unavailable = await request();
  assert.equal(unavailable.statusCode, 503);
  unavailableReply.parse(unavailable.json());
  await save(event('removed', 'member-alice', removedMember), false, false);
  const refused = await request();
  assert.equal(refused.statusCode, 403);
  refusedReply.parse(refused.json());
  const output = logs.join('');
  assert.ok(!output.includes(failureMarker));
}
it('checks current access after routine history fails without exposing the cause', failedHistory);

async function adminPages()
{
  const foreign = { ...record(outsiderSilo), silo: outsiderSilo };
  await save(foreign, false);
  await save(record(retiredId, ActorId.Bob));
  await save(record(retiredId, ActorId.Bob, RoutineRecord.Retired));
  await save(record('admin-own', administrator));
  const expected = [retiredId, 'admin-own'];
  for (let index = 0; index < 25; index++) {
    for (const owner of [ActorId.Alice, ActorId.Bob]) {
      const id = `${owner}-${index}`;
      await save(record(id, owner));
      expected.push(id);
    }
  }
  const position = await nats.store.head();
  const append = vi.spyOn(nats.store, 'append');
  const approval = vi.spyOn(models, 'readApproval');
  const originalQuery = db.query.bind(db);
  async function boundedQuery<Parameter>(
    sql: string, values?: Parameter[], options?: Parameters<Query['query']>[2],
  )
  {
    const result = await originalQuery(sql, values, options);
    if (sql.includes(pageSelect)) {
      const [, , limit] = adminQuery.parse(values);
      assert.ok(result.rows.length <= limit);
      assert.ok(result.rows.length <= 51);
      for (let index = 0; index < result.rows.length; index++)
        assert.ok(!('state' in result.rows[index]!));
    }
    return result;
  }
  const querySpy = vi.spyOn(db, 'query');
  querySpy.mockImplementation(boundedQuery);
  const first = await page('limit=50', administrator, adminView);
  assert.equal(first.rows.length, 50);
  assert.equal(first.complete, false);
  const last = await page(`limit=50&continuation=${first.next}`, administrator, adminView);
  const rows = [...first.rows, ...last.rows];
  assert.deepEqual(rows.map(identity), expected);
  assert.equal(rows[0]?.status, RoutineExample.Retired);
  assert.equal(rows[0]?.ownerId, ActorId.Bob);
  assert.equal(last.next, null);
  assert.equal(last.complete, true);
  assert.equal((await page('', administrator, adminView)).rows.length, 20);
  querySpy.mockRestore();
  const adminOwn = await page('', administrator);
  assert.deepEqual(adminOwn.rows.map(identity), ['admin-own']);
  await rebuildRoutineProjection(db, nats.reader, logger, { verify: true });
  assert.deepEqual((await page('limit=50', administrator, adminView)).rows, first.rows);
  const priorPage = `limit=50&continuation=${first.next}`;
  const stale = await request(priorPage, administrator, organisation, adminView);
  assert.equal(stale.statusCode, 409);
  restartReply.parse(stale.json());
  assert.equal(append.mock.calls.length, 0);
  assert.equal(approval.mock.calls.length, 0);
  assert.equal(await nats.store.head(), position);
}
it('pages admin metadata across owners and retired routines without effects',
  adminPages, fullViewTimeoutMs);

async function adminAccess(change: string, load: string)
{
  let actor: string = administrator;
  if (change === AccessRole.Member)
    actor = ActorId.Alice;
  if (load !== adminLoad.Empty)
    await save(record(orderId));
  const original = db.query.bind(db);
  async function loadWithAccessChange<Parameter>(
    sql: string, values?: Parameter[], options?: Parameters<Query['query']>[2],
  )
  {
    const result = await original(sql, values, options);
    if (!sql.includes(pageSelect))
      return result;
    if (change === accessCase.Remove) {
      await save(event('removed', 'member-admin', removedMember), false, false);
    }
    if (change === accessCase.Demote) {
      const demotion = { ...event('demoted', 'member-admin', roleChanged),
        data: {
          memberId: administrator,
          previousRole: AccessRole.Admin,
          newRole: AccessRole.Member,
          changedBy: ActorId.Owner,
        },
      };
      await save(demotion, false, false);
    }
    if (load === adminLoad.Failed)
      throw new Error(failureMarker);
    if (load === adminLoad.Malformed)
      Reflect.set(result.rows[0]!, 'name', null);
    return result;
  }
  const querySpy = vi.spyOn(db, 'query');
  querySpy.mockImplementation(loadWithAccessChange);
  const response = await request('', actor, organisation, adminView);
  assert.equal(response.statusCode, 403);
  assert.equal(response.headers['cache-control'], 'no-store');
  refusedReply.parse(response.json());
  assert.doesNotMatch(response.body + logs.join(''), /Daily orders|orders|private-canary/u);
}
const adminChanges: [change: string, load: string][] = [
  [AccessRole.Member, adminLoad.Empty], [AccessRole.Member, adminLoad.Rows],
  [AccessRole.Member, adminLoad.Failed], [AccessRole.Member, adminLoad.Malformed],
  [accessCase.Demote, adminLoad.Empty], [accessCase.Demote, adminLoad.Rows],
  [accessCase.Demote, adminLoad.Failed], [accessCase.Demote, adminLoad.Malformed],
  [accessCase.Remove, adminLoad.Empty], [accessCase.Remove, adminLoad.Rows],
  [accessCase.Remove, adminLoad.Failed], [accessCase.Remove, adminLoad.Malformed],
];
it.each(adminChanges)(
  'refuses all after %s with stale IAM and a %s load', adminAccess);

async function allReassignment(stage: string)
{
  await save(record(orderId));
  const original = db.query.bind(db);
  let progressReads = 0;
  let changed = false;
  async function reassign<Parameter>(
    sql: string, values?: Parameter[], options?: Parameters<Query['query']>[2],
  )
  {
    const result = await original(sql, values, options);
    if (sql.includes(progressSelect))
      progressReads += 1;
    const candidates = stage === reassignAfter.Candidates && sql.includes(pageSelect);
    const final = stage === reassignAfter.Final && progressReads === 2;
    if (!changed && (candidates || final)) {
      changed = true;
      await save(record(orderId, ActorId.Bob, RoutineRecord.Reassigned), false, false);
    }
    return result;
  }
  const querySpy = vi.spyOn(db, 'query');
  querySpy.mockImplementation(reassign);
  const response = await request('', administrator, organisation, adminView);
  assert.equal(response.statusCode, 409);
  restartReply.parse(response.json());
  const visible = response.body + logs.join('');
  assert.ok(!visible.includes('Daily orders'));
}
it.each([reassignAfter.Candidates, reassignAfter.Final])(
  'suppresses stale admin rows after reassignment at %s', allReassignment);

async function viewContinuations()
{
  await save(record(firstId, administrator));
  await save(record(lastId, administrator));
  const mine = await page('limit=1', administrator);
  const all = await page('limit=1', administrator, adminView);
  assert.deepEqual(all.rows, mine.rows);
  const intoMine = await request(`limit=1&continuation=${all.next}`, administrator);
  const ownToken = `limit=1&continuation=${mine.next}`;
  const intoAll = await request(ownToken, administrator, organisation, adminView);
  assert.equal(intoMine.statusCode, 409);
  restartReply.parse(intoMine.json());
  assert.equal(intoAll.statusCode, 409);
  restartReply.parse(intoAll.json());
}
it('never accepts an all continuation for mine or a mine continuation for all', viewContinuations);

async function ownerList()
{
  const joined = event('joined-owner', 'member-owner');
  const owner = { ...joined, data: { ...joined.data, role: AccessRole.Owner } };
  await save(owner);
  const empty = await page('', ActorId.Owner, adminView);
  assert.deepEqual(empty.rows, []);
  assert.equal(empty.complete, true);
  await save(record(orderId, ActorId.Bob));
  const wholeList = await page('', ActorId.Owner, adminView);
  assert.deepEqual(wholeList.rows.map(identity), [orderId]);
}
it('lets a current silo Owner read an empty or populated all list', ownerList);
