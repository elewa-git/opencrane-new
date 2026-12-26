import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { ConversationEventType } from '@opencrane/events-conversations/names';
import { MessageContentType } from '@opencrane/events-conversations-turns/fields';
import { PrincipalKind } from '@opencrane/events-envelope';
import { MemberRole } from '@opencrane/events-people-membership';
import { OwnershipEventType } from '@opencrane/events-people-ownership';
import { encodeSession } from '@opencrane/auth/session';
import { createStore } from '@opencrane/authz/client';
import { memberAuthorisation } from '@opencrane/authz/members';
import { databases, openfga } from '@opencrane/authz/testing';
import type { EventPayload } from '@opencrane/events-definitions/types';
import { appendEvent, natsFixture } from '@opencrane/event-store/testing';
import { createLogger } from '@opencrane/observability';
import { groups } from '@opencrane/projections/groups';
import { members } from '@opencrane/projections/members';
import { pgDb } from '@opencrane/projections/postgres';
import { ProjectionRunner } from '@opencrane/projections/runner';
import { buildServer } from '../../../src/server.ts';
import { MemberRecord, MemberReply } from '../wire/membership.ts';
import { testAuthConfig } from '@opencrane/auth/testing/fixtures';

const config = testAuthConfig({ expectedOrgId: 'org-acme' });
let nats: Awaited<ReturnType<typeof natsFixture>>;
let fga: Awaited<ReturnType<typeof openfga>>;
let dbs: Awaited<ReturnType<typeof databases>>;
let db: ReturnType<typeof pgDb>;
let auth: ReturnType<typeof memberAuthorisation>;
let app: ReturnType<typeof buildServer>;
let count = 0;

interface FixtureAppendOptions {
  subject: string;
  type: string;
  data: EventPayload;
  apply?: boolean;
}

async function appendAndAuthorise(
  { subject, type, data, apply = true }: FixtureAppendOptions,
)
{
  const { event: record } = await appendEvent(nats.store, {
    id: `owning-read-${++count}`, subject, type, silo: 'acme', data,
    principal: { kind: PrincipalKind.Human, id: 'owner' },
  });
  if (apply && auth.handler.eventTypes.includes(type)) {
    await auth.handler.handle(record, db);
  }
  return record;
}

function resolveMemberId()
{
  return Promise.resolve('admin');
}

async function initialise()
{
  nats = await natsFixture();
  fga = await openfga();
  dbs = await databases();
  db = pgDb(dbs.queue);
  const binding = await createStore(fga.apiUrl, 'acme');
  auth = memberAuthorisation(binding);
  const logger = createLogger('owning-reads-test', { level: 'silent' });
  const runner = new ProjectionRunner(db, nats.reader, logger);
  await runner.initialise(members);
  await runner.initialise(groups);
  for (const [memberId, role] of [['owner', 'owner'], ['admin', 'admin']] as const) {
    const joined = { memberId, role, displayName: memberId,
      email: `${memberId}@example.test` };
    await appendAndAuthorise({
      subject: `member-${memberId}`, type: MemberRecord.Joined, data: joined,
    });
  }
  await appendAndAuthorise({
    subject: 'ownership-acme', type: OwnershipEventType.Seeded, data: { ownerIds: ['owner'] },
  });
  await appendAndAuthorise({
    subject: 'ownership-acme', type: OwnershipEventType.Transferred,
    data: {
      memberId: 'owner', transferredBy: 'owner', awaitingConfirmation: true,
    },
  });
  await appendAndAuthorise({
    subject: 'team-sales', type: MemberRecord.GroupCreated,
    data: {
      teamId: 'sales', name: 'Sales', createdBy: 'owner',
    },
  });
  await runner.run(members);
  await runner.run(groups);
  const options = { silo: 'acme', store: nats.store, db, binding,
    feed: { memberId: resolveMemberId } };
  app = buildServer(config, { groups: options, ownership: options });
}
beforeAll(initialise, 120_000);

async function close()
{
  vi.restoreAllMocks();
  await app?.close();
  await dbs?.close();
  await fga?.close();
  await nats?.close();
}
afterAll(close);

interface ReadCase {
  url: string;
  historySubject?: string;
  expected: object;
}
const routes: ReadCase[] = [
  { url: '/api/groups', expected: { rows: [{ groupId: 'sales', name: 'Sales' }] } },
  { url: '/api/groups/sales', expected: { rows: [{ groupId: 'sales', name: 'Sales' }] } },
  { url: '/api/groups/sales/changes/owning-read-5', historySubject: 'team-sales',
    expected: { status: MemberReply.Appended, groupId: 'sales' } },
  { url: '/api/ownership', historySubject: 'member-owner',
    expected: { status: MemberReply.Current, owners: [{ memberId: 'owner', displayName: 'owner' }],
      viewer: { memberId: 'admin', role: MemberRole.Admin } } },
  { url: '/api/ownership/changes/owning-read-4', historySubject: 'ownership-acme',
    expected: { status: MemberReply.Appended, commandId: 'owning-read-4',
      projection: { content: 'applying', iam: 'applying' } } },
];

function request(url: string)
{
  const session = { sub: 'idp-admin', orgId: 'org-acme', roles: [],
    authTime: 1790856000, exp: 2000000000 };
  const cookie = `${config.cookieName}=${encodeSession(config, session)}`;
  return app.inject({ method: 'GET', url, headers: { cookie } });
}

function interceptLoading(route: ReadCase, afterLoading: () => Promise<void>)
{
  const originalRead = nats.store.readStream.bind(nats.store);
  const originalQuery = db.query.bind(db);
  const originalCheck = auth.check.bind(auth);
  let loaded = false;
  let accessReadBeforeLoading = false;
  async function finishLoading()
  {
    if (loaded)
      return;
    loaded = true;
    await afterLoading();
  }
  async function* read(...args: Parameters<typeof originalRead>)
  {
    const subject = args[0];
    yield* originalRead(...args);
    if (subject === route.historySubject)
      await finishLoading();
  }
  type GroupRow = Awaited<ReturnType<typeof originalQuery>>['rows'][number];
  type GroupParameters = Parameters<typeof originalQuery>[1];
  async function query<Row extends GroupRow, Values extends GroupParameters>(
    sql: string, parameters?: Values,
  )
  {
    const result = await originalQuery<Row>(sql, parameters);
    if (!route.historySubject && sql.includes('FROM groups WHERE'))
      await finishLoading();
    return result;
  }
  function check(...args: Parameters<typeof originalCheck>)
  {
    if (!loaded)
      accessReadBeforeLoading = true;
    return originalCheck(...args);
  }
  const reads = vi.spyOn(nats.store, 'readStream');
  reads.mockImplementation(read);
  const queries = vi.spyOn(db, 'query');
  queries.mockImplementation(query);
  const checks = vi.spyOn(auth, 'check');
  checks.mockImplementation(check);
  function verify()
  {
    const historyLoaded = expect(loaded);
    historyLoaded.toBe(true);
    const permissionCheckedEarly = expect(accessReadBeforeLoading);
    permissionCheckedEarly.toBe(false);
    for (const [subject, , deadline] of reads.mock.calls) {
      const exactStream = expect(subject);
      exactStream.not.toMatch(/[* >]/u);
      const finiteDeadline = expect(Number.isFinite(deadline));
      finiteDeadline.toBe(true);
    }
  }
  function restore()
  {
    reads.mockRestore();
    queries.mockRestore();
    checks.mockRestore();
  }
  return { verify, restore };
}

async function slowRead(route: ReadCase)
{
  const realNow = performance.now.bind(performance);
  let elapsed = 0;
  function now()
  {
    return realNow() + elapsed;
  }
  function delayHistory()
  {
    elapsed = 2100;
    return Promise.resolve();
  }
  const clock = vi.spyOn(performance, 'now');
  clock.mockImplementation(now);
  const loading = interceptLoading(route, delayHistory);
  const heads = vi.spyOn(nats.store, 'head');
  try {
    const response = await request(route.url);
    const statusCode = expect(response.statusCode);
    statusCode.toBe(200);
    const reply = expect(response.json());
    reply.toMatchObject(route.expected);
    const cachePolicy = expect(response.headers['cache-control']);
    cachePolicy.toBe('no-store');
    loading.verify();
    const streamReads = expect(heads);
    streamReads.not.toHaveBeenCalled();
  } finally {
    heads.mockRestore();
    loading.restore();
    clock.mockRestore();
  }
}
it.each(routes)('returns $url after history takes more than two seconds', slowRead);

async function revokeDuringRead(route: ReadCase)
{
  let removal: Awaited<ReturnType<typeof appendAndAuthorise>> | undefined;
  async function revoke()
  {
    removal = await appendAndAuthorise({
      subject: 'member-admin', type: MemberRecord.Removed,
      data: {
        memberId: 'admin', removedBy: 'owner',
      },
      apply: false,
    });
  }
  const loading = interceptLoading(route, revoke);
  try {
    const response = await request(route.url);
    const savedRemoval = expect(removal);
    savedRemoval.toBeDefined();
    const stillAdmin = expect((await auth.check('admin', 'admin')).allowed);
    stillAdmin.toBe(true);
    const statusCode = expect(response.statusCode);
    statusCode.toBe(403);
    const refusal = expect(response.json());
    refusal.toMatchObject({ status: MemberReply.Refused });
    const exposedGroup = expect(response.body);
    exposedGroup.not.toContain('Sales');
    const exposedDisplayName = expect(response.body);
    exposedDisplayName.not.toContain('displayName');
    const cachePolicy = expect(response.headers['cache-control']);
    cachePolicy.toBe('no-store');
    loading.verify();
  } finally {
    loading.restore();
    if (removal) {
      await auth.handler.handle(removal, db);
      await appendAndAuthorise({
        subject: 'member-admin', type: MemberRecord.Joined,
        data: { memberId: 'admin', role: MemberRole.Admin,
          displayName: 'admin', email: 'admin@example.test' },
      });
    }
  }
}
it.each(routes)('denies $url when removal lands during loading, before IAM catches up',
  revokeDuringRead);

async function chatDuringRead(route: ReadCase)
{
  async function postMessage()
  {
    await appendAndAuthorise({
      subject: 'conversation-unrelated', type: ConversationEventType.MessagePosted,
      data: {
        conversationId: 'unrelated', authorId: 'owner', authorKind: PrincipalKind.Human,
        utterance: 'Saved conversation prose', contentType: MessageContentType.Text,
      },
      apply: false,
    });
  }
  const loading = interceptLoading(route, postMessage);
  try {
    const response = await request(route.url);
    const statusCode = expect(response.statusCode);
    statusCode.toBe(200);
    const reply = expect(response.json());
    reply.toMatchObject(route.expected);
    loading.verify();
  } finally {
    loading.restore();
  }
}
it.each(routes)('returns $url while an unrelated chat changes', chatDuringRead);
