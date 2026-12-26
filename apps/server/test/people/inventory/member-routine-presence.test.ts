import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { EventPayload } from '@opencrane/events-definitions/types';
import { ConversationEventType } from '@opencrane/events-conversations/names';
import { MessageContentType } from '@opencrane/events-conversations-turns/fields';
import { PrincipalKind } from '@opencrane/events-envelope';
import { MemberRole } from '@opencrane/events-people-membership';
import { HistoryStatus } from '@opencrane/protocol-people-inventory/review';
import { encodeSession } from '@opencrane/auth/session';
import { createStore } from '@opencrane/authz/client';
import { memberAuthorisation } from '@opencrane/authz/members';
import { event, natsFixture } from '@opencrane/event-store/testing';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { createLogger } from '@opencrane/observability';
import { ProjectionRunner } from '@opencrane/projections/runner';
import { rebuildRoutineProjection } from '@opencrane/projections/routine-rebuild';
import { readInventoryReferences } from '@opencrane/projections/inventory-inputs';
import { routines } from '@opencrane/projections/routines';
import { members } from '@opencrane/projections/members';
import { conversations } from '@opencrane/projections/conversations';
import { computers } from '@opencrane/projections/computers';
import type { Db, Query } from '@opencrane/projections/db';
import { openfga } from '../../../../../libs/authz/main/test/services.ts';
import { joinedMember, routine } from '../../../../../libs/authz/main/test/routine-fixture.ts';
import { database } from '../../../../../libs/projections/main/test/database.ts';
import { memberInventory } from '@opencrane/people/inventory';
import { removalCommand } from '@opencrane/people/removal';
import { memberDepartureSchema } from '@opencrane/protocol-people-inventory';
import type { GroupOptions } from '@opencrane/tools-accounts/options';
import { buildServer } from '../../../src/server.ts';
import { MemberRecord, MemberReply } from '../wire/membership.ts';
import { testAuthConfig } from '@opencrane/auth/testing/fixtures';

/** Preserve the row and parameter contracts when a query pauses for a racing change. */
type ProjectionRow = Awaited<ReturnType<Query['query']>>['rows'][number];
type QueryArguments = Parameters<Query['query']>;

const administratorId = 'admin';

/** Change the data available partway through the departure check. */
const DuringRead = {
  Rebuild: 'rebuild',
  Insertion: 'insertion',
  Projected: 'projected insertion',
  Chat: 'chat',
  Removed: 'removed',
  Demoted: 'demoted',
} as const;

/** Interrupt a particular step before the final access check. */
const Preparation = {
  Ready: '',
  Lookup: 'lookup',
  Expired: 'expired',
  Inventory: 'inventory',
} as const;

const historyKinds = { Modern: 'modern', Legacy: 'legacy', Retired: 'retired' } as const;
const uncertaintyKinds = { Lag: 'lag', Checkpoint: 'checkpoint', Lookup: Preparation.Lookup } as const;

const config = testAuthConfig({ expectedOrgId: 'org-test' });
const logger = createLogger('member-routine-presence-test', { level: 'silent' });
let nats: Awaited<ReturnType<typeof natsFixture>>;
let fga: Awaited<ReturnType<typeof openfga>>;
let storage: Awaited<ReturnType<typeof database>>;
let db: Db;
let runner: ProjectionRunner;
let app: ReturnType<typeof buildServer>;
let logs: string[];
let memberReads: GroupOptions;
function write(line: string)
{
  logs.push(line);
}
function memberId(_silo: string, _issuer: string, sub: string)
{
  return Promise.resolve(sub);
}
async function setup()
{
  logs = [];
  storage = await database('pg');
  db = storage.db;
  nats = await natsFixture();
  fga = await openfga();
  const binding = await createStore(fga.apiUrl, 'test');
  const auth = memberAuthorisation(binding, nats.store);
  for (const saved of [joinedMember(administratorId), joinedMember('alice')]) {
    await nats.seed([saved]);
    await auth.handler.handle(saved, db);
  }
  runner = new ProjectionRunner(db, nats.reader, logger);
  for (const projection of [members, conversations, computers, routines]) {
    await runner.initialise(projection);
  }
  await project();
  memberReads = { silo: 'test', store: nats.store, binding, db, feed: { memberId } };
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
beforeEach(setup, 30_000);
afterEach(cleanup);
async function project()
{
  for (const projection of [members, conversations, computers, routines]) {
    await runner.run(projection);
  }
}
function request(actor = administratorId)
{
  const session = { sub: actor, orgId: 'org-test', roles: [], authTime: 1, exp: 2000000000 };
  const headers = { cookie: `${config.cookieName}=${encodeSession(config, session)}` };
  return app.inject({ method: 'GET', url: '/api/members/alice/departure', headers });
}
async function result(status: ReturnType<typeof memberDepartureSchema.parse>['routines']['status'])
{
  const response = await request();
  const statusCode = expect(response.statusCode);
  statusCode.toBe(200);
  const cachePolicy = expect(response.headers['cache-control']);
  cachePolicy.toBe('no-store');
  const review = expect(response.json());
  review.toMatchObject({ routines: { status },
    permissions: { remove: status === HistoryStatus.Absent } });
  const privateData = expect(response.body + logs.join(''));
  privateData.not.toMatch(/orders|ciphertext|private-canary/u);
  return response;
}
function legacy(index = 0): EventEnvelope
{
  const routineId = `legacy-${index}`;
  return { ...event(`paused-${index}`, `routine-${routineId}`, 'routine.paused'),
    data: { routineId, pausedBy: 'admin' } };
}
async function projectVolume()
{
  async function applyBatch(transaction: Query)
  {
    async function inBatch<Result>(work: (db: Query) => Promise<Result>)
    {
      return work(transaction);
    }
    // Commit this fixture together instead of committing every unrelated receipt separately.
    const batchDb = { query: transaction.query.bind(transaction), transaction: inBatch };
    const batchRunner = new ProjectionRunner(batchDb, nats.reader, logger);
    for (const projection of [members, conversations, computers, routines]) {
      await batchRunner.run(projection);
    }
  }
  await db.transaction(applyBatch);
}

async function volume(count: number)
{
  const records: EventEnvelope[] = [];
  for (let index = 0; index < count; index++) records.push(legacy(index));
  await nats.seed(records);
  await projectVolume();
  const originalRead = nats.store.readStream.bind(nats.store);
  async function* boundedRead(subject: string, from?: number, deadline?: number)
  {
    const routineStream = expect(subject.startsWith('routine-'));
    routineStream.toBe(false);
    yield* originalRead(subject, from, deadline);
  }
  const reads = vi.spyOn(nats.store, 'readStream');
  reads.mockImplementation(boundedRead);
  const originalQuery = db.query.bind(db);
  let lookups = 0;
  async function boundedQuery<Row extends ProjectionRow, Values extends QueryArguments[1]>(
    sql: string, values?: Values,
    options?: QueryArguments[2])
  {
    const read = await originalQuery<Row>(sql, values, options);
    if (/FROM routines\b/u.test(sql)) {
      lookups++;
      const lookupTable = expect(sql);
      lookupTable.toMatch(/SELECT position\s+FROM routines/iu);
      const lookupOrder = expect(sql);
      lookupOrder.toMatch(/WHERE silo = \$1\s+ORDER BY position DESC LIMIT 1/iu);
      const rowCount = expect(read.rows);
      rowCount.toHaveLength(1);
      const selectedColumns = expect(Object.keys(read.rows[0]!));
      selectedColumns.toEqual(['position']);
    }
    return read;
  }
  const querySpy = vi.spyOn(db, 'query');
  querySpy.mockImplementation(boundedQuery);
  const response = await result('unsupported_history');
  const blockedSections = expect(response.json());
  blockedSections.toMatchObject({ unavailableSections: ['routine'] });
  const routineLookups = expect(lookups);
  routineLookups.toBe(1);
  const cleanup = await readInventoryReferences(db, 'test', 'alice');
  const cleanupReady = expect(cleanup.complete);
  cleanupReady.toBe(false);
  const reference = expect(cleanup.references[0]?.subject);
  reference.toMatch(/^routine-/u);
  for (const [subject] of reads.mock.calls) {
    const routineRead = expect(subject.startsWith('routine-'));
    routineRead.toBe(false);
  }
}
it.each([101, 2001])('prepares a bounded departure review for %i routine streams', volume, 120_000);

async function emptyAndReplay()
{
  const before = await nats.store.head();
  const append = vi.spyOn(nats.store, 'append');
  await result('absent_on_version');
  await rebuildRoutineProjection(db, nats.reader, logger, { verify: true });
  await result('absent_on_version');
  const writes = expect(append);
  writes.not.toHaveBeenCalled();
  const latestPosition = expect(await nats.store.head());
  latestPosition.toBe(before);
}
it('proves empty history before and after replay without effects', emptyAndReplay);

async function recorded(kind: string)
{
  let saved = routine('routine.created');
  if (kind === historyKinds.Legacy)
    saved = legacy();
  await nats.seed([saved]);
  if (kind === historyKinds.Retired)
    await nats.seed([routine('routine.retired')]);
  await project();
  const before = await nats.store.head();
  const append = vi.spyOn(nats.store, 'append');
  await result('unsupported_history');
  const cleanup = await readInventoryReferences(db, 'test', 'alice');
  const references = expect(cleanup.references);
  references.toContainEqual({ subject: saved.subject, position: String(before) });
  await rebuildRoutineProjection(db, nats.reader, logger, { verify: true });
  await result('unsupported_history');
  const writes = expect(append);
  writes.not.toHaveBeenCalled();
  const latestPosition = expect(await nats.store.head());
  latestPosition.toBe(before);
}
const histories = Object.values(historyKinds);
it.each(histories)(
  'keeps %s history as a blocker for reads and cleanup after replay', recorded);

async function uncertainty(kind: string)
{
  await result('absent_on_version');
  if (kind === uncertaintyKinds.Lag) {
    await nats.seed([legacy()]);
    await runner.run(members);
  } else if (kind === uncertaintyKinds.Checkpoint) {
    await db.query("DELETE FROM projection_checkpoints WHERE name = 'routines'");
  } else {
    const query = db.query.bind(db);
    async function failed<Row extends ProjectionRow, Values extends QueryArguments[1]>(
      sql: string, values?: Values,
      options?: QueryArguments[2])
    {
      if (/FROM routines\b/u.test(sql))
        throw new Error('private-canary ciphertext orders');
      return query<Row>(sql, values, options);
    }
    const querySpy = vi.spyOn(db, 'query');
    querySpy.mockImplementation(failed);
  }
  await result('unavailable');
}
const uncertainties = Object.values(uncertaintyKinds);
it.each(uncertainties)('never proves absence with %s uncertainty', uncertainty);

async function racing(kind: string, failure: string = Preparation.Ready)
{
  if (kind === DuringRead.Chat) {
    const data = { conversationId: 'unrelated', assistantId: 'helper', createdBy: 'someone-else' };
    const created = { ...event('created-chat', 'conversation-unrelated', ConversationEventType.Created),
      data };
    await nats.seed([created]);
    await project();
  }
  await result('absent_on_version');
  const query = db.query.bind(db);
  let changed = false;
  async function race<Row extends ProjectionRow, Values extends QueryArguments[1]>(
    sql: string, values?: Values,
    options?: QueryArguments[2])
  {
    const read = await query<Row>(sql, values, options);
    let preparationQuery = /FROM routines\b/u.test(sql);
    if (failure === Preparation.Inventory)
      preparationQuery = /FROM inventory_inputs\b/u.test(sql);
    if (!changed && preparationQuery) {
      changed = true;
      if (kind === DuringRead.Rebuild) {
        await rebuildRoutineProjection(db, nats.reader, logger, { verify: true });
      } else if (kind === DuringRead.Removed || kind === DuringRead.Demoted) {
        let type: typeof MemberRecord.Removed | typeof MemberRecord.RoleChanged = MemberRecord.Removed;
        let data: EventPayload = { memberId: administratorId, removedBy: administratorId };
        if (kind === DuringRead.Demoted) {
          type = MemberRecord.RoleChanged;
          data = { memberId: administratorId, previousRole: MemberRole.Admin, newRole: MemberRole.Member, changedBy: administratorId };
        }
        const changedAccess = { ...event('access-changed', 'member-admin', type), data };
        await nats.seed([changedAccess]);
      } else if (kind === DuringRead.Chat) {
        const message = { ...event('chat', 'conversation-unrelated', ConversationEventType.MessagePosted),
          data: { conversationId: 'unrelated', authorId: 'someone-else', authorKind: PrincipalKind.Human,
            utterance: 'Saved conversation prose',
            contentType: MessageContentType.Text } };
        await nats.seed([message]);
        await project();
      } else {
        await nats.seed([legacy()]);
        if (kind === DuringRead.Projected)
          await project();
      }
      if (failure === Preparation.Expired) {
        const clock = vi.spyOn(performance, 'now');
        clock.mockReturnValue(options!.deadline + 1);
      }
      if (failure)
        throw new Error('private-canary ciphertext orders');
    }
    return read;
  }
  const querySpy = vi.spyOn(db, 'query');
  querySpy.mockImplementation(race);
  if (kind === DuringRead.Removed || kind === DuringRead.Demoted) {
    const response = await request();
    const statusCode = expect(response.statusCode);
    statusCode.toBe(403);
    const refusal = expect(response.json());
    refusal.toEqual({ status: MemberReply.Refused });
    const privateData = expect(response.body + logs.join(''));
    privateData.not.toMatch(/orders|ciphertext|private-canary/u);
  } else {
    await result(kind === DuringRead.Chat ? HistoryStatus.Absent : HistoryStatus.Unavailable);
  }
  const changedDuringPreparation = expect(changed);
  changedDuringPreparation.toBe(true);
}
async function changedDuringRead(kind: string)
{
  await racing(kind);
}
const changesDuringRead = Object.values(DuringRead);
it.each(changesDuringRead)(
  'checks %s during preparation before revealing metadata', changedDuringRead);
async function refusedFailure(kind: string, failure: string)
{
  await racing(kind, failure);
}
const failures = [
  [DuringRead.Removed, Preparation.Lookup],
  [DuringRead.Demoted, Preparation.Lookup],
  [DuringRead.Removed, Preparation.Expired],
  [DuringRead.Demoted, Preparation.Expired],
  [DuringRead.Removed, Preparation.Inventory],
  [DuringRead.Demoted, Preparation.Inventory],
] as const;
it.each(failures)(
  'refuses a %s caller even with %s preparation failure', refusedFailure);

async function laterChange(kind: string)
{
  const inventory = await memberInventory(memberReads, 'alice', performance.now() + 10_000);
  const prepared = expect(inventory.complete);
  prepared.toBe(true);
  const response = await request();
  const review = memberDepartureSchema.parse(response.json());
  if (kind === DuringRead.Rebuild) {
    await rebuildRoutineProjection(db, nats.reader, logger, { verify: true });
  } else {
    await nats.seed([legacy()]);
    await project();
  }
  const stillCurrent = expect(await inventory.checkCurrent(performance.now() + 2_000, false));
  stillCurrent.toBe(false);
  const after = await memberInventory(memberReads, 'alice', performance.now() + 10_000);
  const reviewRevision = expect(after.reviewRevision);
  reviewRevision.not.toBe(inventory.reviewRevision);
  const input = { commandId: 'remove-alice', expectedSequence: review.memberSequence,
    reviewRevision: review.reviewRevision };
  const before = await nats.store.head();
  const removal = expect(removalCommand(memberReads, administratorId, 'alice', input));
  await removal.rejects.toThrow();
  const latestPosition = expect(await nats.store.head());
  latestPosition.toBe(before);
}
it.each(['routine', DuringRead.Rebuild])('refuses an old review after a later %s change', laterChange);

async function latePreparation(kind: string)
{
  await result('absent_on_version');
  const query = db.query.bind(db);
  let contentChecks = 0;
  async function race<Row extends ProjectionRow, Values extends QueryArguments[1]>(
    sql: string, values?: Values,
    options?: QueryArguments[2])
  {
    const read = await query<Row>(sql, values, options);
    if (sql.includes('COALESCE(max(position), 0) FROM computers')) {
      contentChecks++;
      if (contentChecks === 3) {
        if (kind === DuringRead.Rebuild) {
          await rebuildRoutineProjection(db, nats.reader, logger, { verify: true });
        } else {
          await nats.seed([legacy()]);
          await project();
        }
      }
    }
    return read;
  }
  const querySpy = vi.spyOn(db, 'query');
  querySpy.mockImplementation(race);
  await result('unavailable');
  const contentReadCount = expect(contentChecks);
  contentReadCount.toBe(3);
}
it.each(['routine', DuringRead.Rebuild])(
  'refuses absence after a %s change during the final content check', latePreparation);
