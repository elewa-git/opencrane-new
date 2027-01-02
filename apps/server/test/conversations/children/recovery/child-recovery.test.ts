/** @file Check side chat recovery after a lost reply, interrupted write or change of access. */
import { setTimeout as delay } from 'node:timers/promises';
import { assert, afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { z } from 'zod';
import * as authz from '@opencrane/authz/members';
import { objectId, TupleClient } from '@opencrane/authz/client';
import { recoverChildRequest, type ChildRecoveryRow } from '@opencrane/conversations-children-recovery';
import { recordChildStartFailure } from '@opencrane/conversations-children-requests/failure';
import { retryChildRequest } from '@opencrane/conversations-children-requests/retry';
import { chatHistory } from '@opencrane/conversations-writes';
import { createEventStore } from '@opencrane/event-store/jetstream';
import { failingPublishStore } from '@opencrane/nats-broker-fixture';
import { conversationCreatedDataSchema } from '@opencrane/events-conversations-membership';
import { conversationUtteranceSchema } from '@opencrane/events-conversations-prose';
import { eventEnvelopeSchema } from '@opencrane/events-envelope';
import { savedEventFields } from '@opencrane/events-envelope/testing';
import { createLogger } from '@opencrane/observability';
import { childRequests } from '@opencrane/projections-conversations-children';
import { conversations } from '@opencrane/projections-conversations-feed';
import { members } from '@opencrane/projections-people-members';
import type { Db } from '@opencrane/projections/db';
import {
  childRequestStatusSchema,
  childReviewResponseSchema,
} from '@opencrane/protocol-conversations-children';
import { watchChildRequests } from '../../../../src/chat/children/child-recovery.ts';
import { summonFixture } from '../../../support/conversations/sessions/child-summon.ts';
import { shortDuplicateWindowFixture, waitForDuplicateWindow }
  from '../../../support/process/events/duplicate-window.ts';
import { startServer, parseJsonLines } from '../../../support/process/process.ts';
import {
  ChatEvent, Person, Reply, ChildEvent, ChatAccess, MessageField, ChildFailure,
  StartWire,
} from '../wire-examples.ts';
import {
  TeamEvent, RecoveryCase, RecoveryReply, StoppedAt, RecoveryProcess, Reader,
  InterruptedBy, ClosureStream,
} from './recovery-cases.ts';

/** Include the retry fields omitted by a worker that only needs the next request. */
type IndexedChild = ChildRecoveryRow & {
  request_id: string;
  failed_attempt: number | null;
  failure_id: string | null;
};

let context: Awaited<ReturnType<typeof summonFixture>>;
const eventSchema = eventEnvelopeSchema(savedEventFields);
const logger = createLogger('child-recovery-test');
async function setup()
{
  const nats = await shortDuplicateWindowFixture();
  context = await summonFixture(nats);
  await context.runner.initialise(childRequests);
}
async function cleanup()
{
  await context.close();
}
beforeAll(setup, 60_000);
afterAll(cleanup);
async function resetAccess()
{
  vi.restoreAllMocks();
  for (const teamId of [ChatAccess.Owners, ChatAccess.Payer]) {
    await restoreTeamAccess(teamId);
  }
}
async function restoreTeamAccess(teamId: string)
{
  const membershipSchema = z.object({ memberId: z.string() });
  let removed = false;
  for await (const row of context.nats.store.readStream(`team-${teamId}`)) {
    if (row.event.type !== TeamEvent.Added && row.event.type !== TeamEvent.Removed) {
      continue;
    }
    const membership = membershipSchema.parse(row.event.data);
    if (membership.memberId === Person.Alice) {
      removed = row.event.type === TeamEvent.Removed;
    }
  }
  // Restore actual removals without making every later access check read extra receipts.
  if (removed) {
    await context.append(`team-${teamId}`, TeamEvent.Added,
      { teamId, memberId: 'alice', addedBy: 'alice' });
  }
}
afterEach(resetAccess);

async function leavesUnchangedTeamAccessAlone()
{
  const before = await context.nats.store.head();
  await resetAccess();
  await resetAccess();
  expect(await context.nats.store.head()).toBe(before);
}
it('does not grow team history when fixture access is unchanged', leavesUnchangedTeamAccessAlone);

async function recoveryUsesReadOnlyProjectionAccess()
{
  let completedReads = 0;
  async function readOnlyQuery<Field, Row extends Record<string, Field>, Parameter>(
    sql: string, parameters?: Parameter[])
  {
    expect(sql.trimStart()).toMatch(/^SELECT\b/u);
    const result = await context.db.query<Row>(sql, parameters);
    completedReads++;
    return result;
  }
  function refuseTransaction<Result>(): Promise<Result>
  {
    return Promise.reject(new Error('Read-only connection cannot write'));
  }
  const readonlyDb: Db = { query: readOnlyQuery, transaction: refuseTransaction };
  const stop = new AbortController();
  const options = { ...context.options, db: readonlyDb };
  const running = watchChildRequests(options, logger, stop.signal);
  const result = Promise.allSettled([running]);
  await delay(100);
  stop.abort();
  expect(await result).toEqual([{ status: RecoveryProcess.Fulfilled, value: undefined }]);
  expect(completedReads).toBeGreaterThan(0);
}
it('recovers using a read-only projection connection', recoveryUsesReadOnlyProjectionAccess);

async function savedRequest(stage: string)
{
  const input = await context.parent();
  const { conversationId, ...payload } = input;
  const reviewed = await context.request(conversationId, 'child-review', payload);
  expect(reviewed.statusCode).toBe(200);
  const receipt = childReviewResponseSchema.parse(reviewed.json());
  const start = { requestId: input.requestId, sourceMessageId: input.sourceMessageId,
    review: receipt.review };
  const original = context.nats.store.append.bind(context.nats.store);
  async function crash(command: Parameters<typeof original>[0])
  {
    const result = await original(command);
    const event = eventSchema.parse(command.event);
    if (event.type === ChatEvent.Created) {
      await context.auth.handler.handle(event, context.db);
    }
    if (event.type === stage) {
      throw new Error('Crash after save');
    }
    return result;
  }
  const appendSpy = vi.spyOn(context.nats.store, 'append');
  const fault = appendSpy.mockImplementation(crash);
  const response = await context.request(conversationId, 'children', start);
  fault.mockRestore();
  expect(response.statusCode, response.body).toBe(503);
  const intent = await context.intent(conversationId);
  await context.restart();
  await context.runner.run(childRequests);
  return { input, start, intent };
}
function applyCreationPermissions()
{
  const original = context.nats.store.append.bind(context.nats.store);
  async function append(command: Parameters<typeof original>[0])
  {
    const result = await original(command);
    const event = eventSchema.parse(command.event);
    if (event.type === ChatEvent.Created) {
      await context.auth.handler.handle(event, context.db);
    }
    return result;
  }
  const appendSpy = vi.spyOn(context.nats.store, 'append');
  appendSpy.mockImplementation(append);
}
function worker()
{
  const stop = new AbortController();
  const options = { ...context.options, db: context.db };
  const running = watchChildRequests(options, logger, stop.signal);
  async function close()
  {
    stop.abort();
    await running;
  }
  return close;
}
async function waitForActivation(child: string)
{
  for (let attempt = 0; attempt < 100; attempt++) {
    const rows = await chatHistory(context.nats.store, 'test', child);
    if (rows.length === 3) {
      return rows;
    }
    await delay(100);
  }
  throw new Error('Recovery did not save activation');
}
async function recoversWithoutPost(stage: string)
{
  const { input, intent } = await savedRequest(stage);
  applyCreationPermissions();
  const stop = worker();
  try {
    const rows = await waitForActivation(intent.childConversationId);
    expect(rows[1]!.event.id).toBe(intent.firstInputId);
    const creation = conversationCreatedDataSchema.parse(rows[0]!.event.data);
    expect(creation).toMatchObject({ initialJoins: intent.initialJoins });
    assert.strictEqual(conversationUtteranceSchema.parse(rows[1]!.event.data),
      '@Assistant source canary');
    const status = await context.request(input.conversationId, `children/${input.requestId}`);
    expect(childRequestStatusSchema.parse(status.json())).toMatchObject({ state: StartWire.Queued });
    expect(status.body).not.toContain('canary');
  } finally {
    await stop();
  }
}
it.each([ChildEvent.Requested, ChatEvent.Created, ChatEvent.Posted])(
  'recovers after %s without another POST', recoversWithoutPost);

async function retriesUntilWorkerBuildsTable()
{
  const { intent } = await savedRequest(ChildEvent.Requested);
  // Remove the test's earlier projection records to model a fresh installation.
  await context.db.query('DROP TABLE child_requests_v4');
  await context.db.query('DELETE FROM projection_checkpoints WHERE name = $1',
    [childRequests.name]);
  await context.db.query('DELETE FROM projection_events WHERE projection = $1',
    [childRequests.name]);
  await context.db.query('DELETE FROM projection_generations WHERE name = $1',
    [childRequests.name]);
  applyCreationPermissions();
  const warnings = vi.spyOn(logger, 'warn');
  const before = await context.nats.store.head();
  const stop = worker();
  function expectRetries()
  {
    expect(warnings.mock.calls.length).toBeGreaterThanOrEqual(2);
  }
  try {
    await vi.waitFor(expectRetries, { timeout: 5_000, interval: 50 });
    const warningDetails = z.object({ err: z.instanceof(Error) });
    const warning = warningDetails.safeParse(warnings.mock.calls[0]?.[0]);
    expect(warning.success).toBe(true);
    expect(await context.nats.store.head()).toBe(before);
    expect(await chatHistory(context.nats.store,
      'test', intent.childConversationId))
      .toHaveLength(0);
    await context.runner.initialise(childRequests);
    await context.runner.run(childRequests);
    const rows = await waitForActivation(intent.childConversationId);
    expect(rows).toHaveLength(3);
    expect(rows[1]!.event.id).toBe(intent.firstInputId);
  } finally {
    await stop();
  }
}
it('retries without child work until the worker creates and fills the missing table',
  retriesUntilWorkerBuildsTable);

async function racesWithPost()
{
  const { input, start, intent } = await savedRequest(ChildEvent.Requested);
  applyCreationPermissions();
  const first = worker();
  const second = worker();
  try {
    await context.request(input.conversationId, 'children', start);
    await waitForActivation(intent.childConversationId);
  } finally {
    await first();
    await second();
  }
  expect(await chatHistory(context.nats.store,
    'test', intent.childConversationId)).toHaveLength(3);
  const rows = await chatHistory(context.nats.store, 'test', input.conversationId);
  function isIntent(row: typeof rows[number])
  {
    return row.event.type === ChildEvent.Requested;
  }
  expect(rows.filter(isIntent)).toHaveLength(1);
}
it('keeps one child and input when two workers race a retried POST', racesWithPost);

async function findReference(parent: string)
{
  await context.runner.initialise(childRequests);
  await context.runner.run(childRequests);
  const result = await context.db.query<ChildRecoveryRow>(
    `SELECT silo, parent_id, intent_id, intent_position, child_id, first_input_id
    FROM child_requests_v4 WHERE silo = $1 AND parent_id = $2`, ['test', parent]);
  return result.rows.at(0);
}
async function reference(parent: string)
{
  const row = await findReference(parent);
  if (!row)
    throw new Error('Missing the unfinished request in the child index');
  return row;
}
async function refusesChangedReferences()
{
  const { input } = await savedRequest(ChildEvent.Requested);
  const row = await reference(input.conversationId);
  const before = await context.nats.store.head();
  const changes = [{ silo: 'foreign' }, { parent_id: 'foreign' }, { intent_id: 'foreign' },
    { intent_position: Number(row['intent_position']) - 1 }, { child_id: 'foreign' },
    { first_input_id: 'foreign' }, { text: 'private canary' }];
  for (const patch of changes) {
    await expect(recoverChildRequest(context.options,
      { ...row, ...patch })).rejects.toThrow();
  }
  expect(await context.nats.store.head()).toBe(before);
}
it('refuses foreign or changed index records without an append', refusesChangedReferences);

/** PostgreSQL returns BIGINT as text. Never round a position to a neighbouring request. */
async function refusesInvalidPositions()
{
  const { input } = await savedRequest(ChildEvent.Requested);
  const row = await reference(input.conversationId);
  const before = await context.nats.store.head();
  for (const position of ['0', '1.5', 'not a position', '9007199254740993']) {
    const invalid = { ...row, intent_position: position };
    await expect(recoverChildRequest(context.options,
      invalid)).rejects.toBeInstanceOf(z.ZodError);
  }
  expect(await context.nats.store.head()).toBe(before);
}
it('rejects invalid or unsafe queue positions before recovery', refusesInvalidPositions);

async function rebuildsWithoutEffects()
{
  const { input } = await savedRequest(ChildEvent.Requested);
  await reference(input.conversationId);
  const unfinished = await savedRequest(ChatEvent.Posted);
  expect(await reference(unfinished.input.conversationId)).toBeDefined();
  const before = await context.nats.store.head();
  const original = await context.db.query<IndexedChild>(
    'SELECT * FROM child_requests_v4 ORDER BY intent_position');
  expect(JSON.stringify(original.rows)).not.toContain('canary');
  await context.runner.rebuild(childRequests);
  const rebuilt = await context.db.query<IndexedChild>(
    'SELECT * FROM child_requests_v4 ORDER BY intent_position');
  expect(rebuilt.rows).toEqual(original.rows);
  expect(await context.nats.store.head()).toBe(before);
}
it('rebuilds the unfinished index from events without effects or source text',
  rebuildsWithoutEffects);

async function refusesAfterAccessChanges(stage: string, kind: string)
{
  const { input, intent } = await savedRequest(stage);
  const row = await reference(input.conversationId);
  if (kind === RecoveryCase.Closed) {
    await context.append(`conversation-${input.conversationId}`, ChatEvent.Closed,
      { conversationId: input.conversationId, closedBy: 'alice' }, false);
  } else if (kind === RecoveryCase.Requester) {
    await context.append(`participation-${input.conversationId}`, ChatEvent.ParticipantRemoved,
      { conversationId: input.conversationId, participantId: 'alice', removedBy: 'bob' });
  } else if (kind === ChatAccess.Payer || kind === RecoveryCase.Assistant) {
    const teamId = kind === ChatAccess.Payer ? ChatAccess.Payer : ChatAccess.Owners;
    await context.append(`team-${teamId}`, TeamEvent.Removed,
      { teamId, memberId: 'alice', removedBy: 'bob' });
  } else {
    const original = authz.memberAuthorisation;
    function unavailable()
    {
      return Promise.resolve({ allowed: false as const, status: Reply.Unavailable,
        error: new Error('IAM unavailable') });
    }
    function outage(...args: Parameters<typeof original>)
    {
      return { ...original(...args), actsFor: unavailable };
    }
    const memberAuthorisationSpy = vi.spyOn(authz, 'memberAuthorisation');
    memberAuthorisationSpy.mockImplementation(outage);
  }
  const before = await context.nats.store.head();
  if (kind === RecoveryCase.PermissionCheck) {
    await expect(recoverChildRequest(context.options, row)).rejects.toThrow();
    expect(await context.nats.store.head()).toBe(before);
  } else {
    await recoverChildRequest(context.options, row);
    const history = await chatHistory(context.nats.store, 'test', input.conversationId);
    const failure = history.at(-1)!.event;
    const reason = kind === RecoveryCase.Closed ? RecoveryReply.Closed : ChildFailure.AccessRefused;
    let failedStage: string = StoppedAt.Creation;
    if (stage === ChatEvent.Created)
      failedStage = StoppedAt.FirstInput;
    if (stage === ChatEvent.Posted)
      failedStage = StoppedAt.Activation;
    expect(failure).toMatchObject({ type: ChildEvent.StartFailed,
      data: { requestId: input.requestId, attempt: 1, stage: failedStage, reason } });
    await recoverChildRequest(context.options, row);
    expect(await context.nats.store.head()).toBe(before + 1);
  }
  const rows = await chatHistory(context.nats.store, 'test', intent.childConversationId);
  let expectedLength = 0;
  if (stage === ChatEvent.Created)
    expectedLength = 1;
  if (stage === ChatEvent.Posted)
    expectedLength = 2;
  expect(rows).toHaveLength(expectedLength);
}
const refusedCases: [string, string][] = [];
for (const stage of [ChildEvent.Requested, ChatEvent.Created, ChatEvent.Posted]) {
  for (const kind of [RecoveryCase.Closed, RecoveryCase.Requester, ChatAccess.Payer,
    RecoveryCase.Assistant, RecoveryCase.PermissionCheck]) {
    refusedCases.push([stage, kind]);
  }
}
it.each(refusedCases)('holds after %s when %s changes', refusesAfterAccessChanges);

async function keepsOriginalJoins()
{
  const { input, intent } = await savedRequest(ChildEvent.Requested);
  const row = await reference(input.conversationId);
  await context.append(`participation-${input.conversationId}`, ChatEvent.ParticipantRemoved,
    { conversationId: input.conversationId, participantId: 'bob', removedBy: 'alice' });
  applyCreationPermissions();
  await recoverChildRequest(context.options, row);
  const rows = await chatHistory(context.nats.store, 'test', intent.childConversationId);
  expect(rows).toHaveLength(3);
  expect(rows[0]!.event.data).toMatchObject({ initialJoins: intent.initialJoins });
}
it('keeps the original joins when another participant has left', keepsOriginalJoins);

async function savesOneFailureAndStops()
{
  const { input, start, intent } = await savedRequest(ChildEvent.Requested);
  const row = await reference(input.conversationId);
  await context.append('team-payer', TeamEvent.Removed,
    { teamId: ChatAccess.Payer, memberId: 'alice', removedBy: 'bob' });
  await Promise.allSettled([recoverChildRequest(context.options, row),
    recoverChildRequest(context.options, row)]);
  const parent = await chatHistory(context.nats.store, 'test', input.conversationId);
  const failure = parent.at(-1)!.event;
  expect(parent.filter(isFailure)).toHaveLength(1);
  const status = await context.request(input.conversationId, `children/${input.requestId}`);
  expect(childRequestStatusSchema.parse(status.json())).toEqual({ state: RecoveryReply.Failed,
    requestId: input.requestId,
    stage: StoppedAt.Creation, reason: ChildFailure.AccessRefused, attempt: 1,
      failureEventId: failure.id });
  expect(status.body).not.toContain('canary');
  const hidden = await context.request(input.conversationId, `children/${input.requestId}`,
    undefined, 'bob');
  expect(childRequestStatusSchema.parse(hidden.json())).toEqual({ state: RecoveryReply.Unconfirmed });
  const { conversationId, ...reviewInput } = input;
  const refused = await context.request(conversationId, 'child-review', reviewInput, 'bob');
  expect(refused.statusCode).toBe(403);
  await resetAccess();
  await recoverChildRequest(context.options, row);
  const before = await context.nats.store.head(`conversation-${input.conversationId}`);
  expect((await context.request(input.conversationId,
    'children', start)).statusCode).toBe(409);
  await context.runner.run(childRequests);
  const indexed = await context.db.query<IndexedChild>(
    'SELECT * FROM child_requests_v4 ORDER BY intent_position');
  await context.runner.rebuild(childRequests);
  expect((await context.db.query<IndexedChild>(
    'SELECT * FROM child_requests_v4 ORDER BY intent_position')).rows)
    .toEqual(indexed.rows);
  const reads = vi.spyOn(context.nats.store, 'readStream');
  const stop = worker();
  await delay(1200);
  await stop();
  for (const [subject] of reads.mock.calls) {
    expect(subject).not.toBe(`conversation-${input.conversationId}`);
  }
  reads.mockRestore();
  const stream = `conversation-${input.conversationId}`;
  expect(await context.nats.store.head(stream)).toBe(before);
  expect(await chatHistory(context.nats.store,
    'test', intent.childConversationId)).toHaveLength(0);
  await context.runner.run(conversations);
  const feed = await context.request(input.conversationId, 'messages');
  expect(feed.statusCode, feed.body).toBe(200);
  expect(feed.body).not.toContain('child_start_failed');
  expect(feed.body).not.toContain(failure.id);
  await context.append(`participation-${conversationId}`, ChatEvent.ParticipantRemoved,
    { conversationId, participantId: 'alice', removedBy: 'bob' });
  const removed = await context.request(conversationId, 'child-review', reviewInput);
  expect(removed.statusCode).toBe(403);
}
function isFailure(row: Awaited<ReturnType<typeof chatHistory>>[number])
{
  return row.event.type === ChildEvent.StartFailed;
}
it('saves one racing refusal, hides it from other readers and never resumes it',
  savesOneFailureAndStops);

async function processRecoversAndStops(fault: string)
{
  const { intent } = await savedRequest(ChatEvent.Posted);
  await context.runner.run(conversations);
  const binding = context.options.binding;
  const server = await startServer({ ...context.nats.env(), SILO_ID: 'test',
    OIDC_EXPECTED_ORG_ID: 'org-test', DATABASE_URL: context.databaseUrl,
    OPENFGA_API_URL: binding.apiUrl, OPENFGA_STORE_ID: binding.storeId,
    OPENFGA_MODEL_ID: binding.authorizationModelId, CONVERSATION_KEYS_DIR: context.directory,
    KUBECONFIG: '/unused-child-recovery-test', KUBE_NAMESPACE: 'child-recovery-test',
    TEST_PROCESS_FAULTS: '1', TEST_CHILD_RECOVERY: fault, SHUTDOWN_GRACE_MS: '5000' });
  try {
    if (fault === RecoveryProcess.Fail) {
      expect(await server.exited).toMatchObject({ code: 1, signal: null });
      const stopped = z.object({ msg: z.literal(RecoveryProcess.Stopped) });
      const failures = parseJsonLines(server.stdout(), stopped);
      expect(failures).toHaveLength(1);
    } else {
      for (let attempt = 0; attempt < 100; attempt++) {
        const child = await chatHistory(context.nats.store, 'test', intent.childConversationId);
        if (child[0]) {
          await context.auth.handler.handle(child[0].event, context.db);
          break;
        }
        await delay(100);
      }
      await waitForActivation(intent.childConversationId);
      await server.stop();
      const output = server.stdout();
      const stopped = output.indexOf('Child recovery stopped cleanly');
      expect(stopped).toBeGreaterThan(-1);
      expect(output.indexOf('event store connection closed')).toBeGreaterThan(stopped);
    }
  } finally {
    await server.stop();
  }
}
it.each([RecoveryProcess.Recover,
  RecoveryProcess.Fail])('runs configured recovery and handles process %s',
  processRecoversAndStops);

async function withholdCreationReceipt(conversationId: string)
{
  const [creation] = await chatHistory(context.nats.store, 'test', conversationId);
  expect(creation?.event.type).toBe(ChatEvent.Created);
  const receipt = { user: objectId('silo', 'test'), relation: 'applied',
    object: objectId('projection_event', 'test', creation!.event.id) };
  const client = new TupleClient(context.options.binding);
  await client.write([], [receipt]);
  return async function restoreReceipt()
  {
    await client.write([receipt], []);
  };
}

async function keepsUncertainWorkQueued(kind: string, stage: string)
{
  const { input, intent } = await savedRequest(stage);
  const row = await reference(input.conversationId);
  let restoreReceipt: (() => Promise<void>) | undefined;
  if (kind === RecoveryCase.Outage)
    await context.fga.pause();
  if (kind === RecoveryCase.Applying && stage === ChatEvent.Posted) {
    restoreReceipt = await withholdCreationReceipt(intent.childConversationId);
  }
  try {
    await expect(recoverChildRequest(context.options, row)).rejects.toThrow();
    const parent = await chatHistory(context.nats.store, 'test', input.conversationId);
    expect(parent.filter(isFailure)).toHaveLength(0);
    expect((await context.request(input.conversationId,
      `children/${input.requestId}`)).body)
      .not.toContain(RecoveryReply.Failed);
  } finally {
    if (kind === RecoveryCase.Outage)
      await context.fga.resume();
    await restoreReceipt?.();
    vi.restoreAllMocks();
  }
  const child = await chatHistory(context.nats.store, 'test', intent.childConversationId);
  if (child[0])
    await context.auth.handler.handle(child[0].event, context.db);
  applyCreationPermissions();
  await recoverChildRequest(context.options, row);
  expect(await chatHistory(context.nats.store,
    'test', intent.childConversationId)).toHaveLength(3);
}
it.each([[RecoveryCase.Outage, ChildEvent.Requested], [RecoveryCase.Applying, ChildEvent.Requested],
  [RecoveryCase.Outage, ChatEvent.Posted], [RecoveryCase.Applying, ChatEvent.Posted]])(
  'keeps %s queued after %s then completes missing saves', keepsUncertainWorkQueued);

async function losesFailureReply()
{
  const previous = context;
  const nats = await shortDuplicateWindowFixture();
  context = await summonFixture(nats);
  await context.runner.initialise(childRequests);
  try {
    await losesFailureReplyAfterExpiry();
  } finally {
    vi.restoreAllMocks();
    await context.close();
    context = previous;
  }
}
async function losesFailureReplyAfterExpiry()
{
  const { input, intent } = await savedRequest(ChildEvent.Requested);
  const row = await reference(input.conversationId);
  await context.append(`conversation-${input.conversationId}`, ChatEvent.Closed,
    { conversationId: input.conversationId, closedBy: 'alice' }, false);
  const original = context.nats.store.append.bind(context.nats.store);
  async function loseReply(command: Parameters<typeof original>[0]): Promise<never>
  {
    await original(command);
    throw new Error('Reply lost');
  }
  const appendSpy = vi.spyOn(context.nats.store, 'append');
  const fault = appendSpy.mockImplementation(loseReply);
  await expect(recoverChildRequest(context.options, row)).rejects.toThrow('Reply lost');
  fault.mockRestore();
  const before = await chatHistory(context.nats.store, 'test', input.conversationId);
  await waitForDuplicateWindow(context.nats);
  await context.restart();
  await recoverChildRequest(context.options, row);
  await recordChildStartFailure(context.options, String(row['intent_id']), intent,
    'create', RecoveryReply.Closed);
  expect(await chatHistory(context.nats.store, 'test',
    input.conversationId)).toEqual(before);
  expect(before.filter(isFailure)).toHaveLength(1);
}
it('keeps the saved failure after a lost reply beyond the duplicate window',
  losesFailureReply);

async function refusesChangedChild()
{
  const { input, intent } = await savedRequest(ChildEvent.Requested);
  const row = await reference(input.conversationId);
  await context.append(`conversation-${intent.childConversationId}`, ChatEvent.Created,
    { conversationId: intent.childConversationId, mode: ChatAccess.Group, createdBy: 'alice',
      participantIds: ['alice', 'bob'] });
  await recoverChildRequest(context.options, row);
  const parent = await chatHistory(context.nats.store, 'test', input.conversationId);
  expect(parent.at(-1)!.event).toMatchObject({ type: ChildEvent.StartFailed,
    data: { stage: StoppedAt.FirstInput, reason: RecoveryReply.Changed, attempt: 1 } });
  expect(await chatHistory(context.nats.store,
    'test', intent.childConversationId)).toHaveLength(1);
}
it('records a changed child without replacing its saved creation', refusesChangedChild);

async function appliesCreationAfterPermissionRead()
{
  const { input, intent } = await savedRequest(ChildEvent.Requested);
  const row = await reference(input.conversationId);
  const denied = Promise.withResolvers<void>();
  const applied = Promise.withResolvers<void>();
  const original = authz.memberAuthorisation;
  function delayedPermission(...args: Parameters<typeof original>)
  {
    const auth = original(...args);
    async function conversation(...parameters: Parameters<typeof auth.conversation>)
    {
      const permission = await auth.conversation(...parameters);
      if (parameters[1] === intent.childConversationId && !permission.allowed) {
        denied.resolve();
        await applied.promise;
      }
      return permission;
    }
    return { ...auth, conversation };
  }
  const memberAuthorisationSpy = vi.spyOn(authz, 'memberAuthorisation');
  const fault = memberAuthorisationSpy.mockImplementation(delayedPermission);
  const recovery = recoverChildRequest(context.options, row);
  const settled = Promise.allSettled([recovery]);
  await denied.promise;
  try {
    const child = await chatHistory(context.nats.store, 'test', intent.childConversationId);
    await context.auth.handler.handle(child[0]!.event, context.db);
  } finally {
    applied.resolve();
  }
  await settled;
  fault.mockRestore();
  const parent = await chatHistory(context.nats.store, 'test', input.conversationId);
  expect(parent.filter(isFailure)).toHaveLength(0);
  await recoverChildRequest(context.options, row);
  await recoverChildRequest(context.options, row);
  const child = await chatHistory(context.nats.store, 'test', intent.childConversationId);
  expect(child).toHaveLength(3);
  expect(child[1]!.event.id).toBe(intent.firstInputId);
}
it('retries a denial read before the child creation receipt without saving failure',
  appliesCreationAfterPermissionRead);

async function retriesUnavailableSaveOrKey(kind: string)
{
  const { input, intent } = await savedRequest(ChatEvent.Created);
  const row = await reference(input.conversationId);
  const reads = vi.spyOn(context.nats.store, 'readStream');
  let readsBeforeUnavailable = 0;
  function unavailable()
  {
    readsBeforeUnavailable = reads.mock.calls.length;
    const result = { status: Reply.Unavailable, cause: new Error('Append unavailable') };
    return Promise.resolve(result);
  }
  const appendSpy = vi.spyOn(context.nats.store, 'append');
  const fault = appendSpy.mockImplementation(unavailable);
  const message = 'Child request outcome unavailable';
  await expect(recoverChildRequest(context.options, row)).rejects.toThrow(message);
  expect(fault).toHaveBeenCalled();
  if (kind === RecoveryCase.Append) {
    expect(reads.mock.calls).toHaveLength(readsBeforeUnavailable);
  }
  reads.mockRestore();
  fault.mockRestore();
  const parent = await chatHistory(context.nats.store, 'test', input.conversationId);
  expect(parent.filter(isFailure)).toHaveLength(0);
  await recoverChildRequest(context.options, row);
  const child = await chatHistory(context.nats.store, 'test', intent.childConversationId);
  expect(child).toHaveLength(3);
  expect(child[1]!.event.id).toBe(intent.firstInputId);
}
it.each([RecoveryCase.Append])('keeps an unavailable %s retryable without saving failure',
  retriesUnavailableSaveOrKey);

async function hidesFailedStatus(kind: string)
{
  let otherConversationId = '';
  // Use an older chat so source visibility cannot hide a lookup in the wrong chat.
  if (kind === Reader.DifferentChat) {
    const other = await context.parent();
    otherConversationId = other.conversationId;
  }
  const { input, intent } = await savedRequest(ChildEvent.Requested);
  const row = await reference(input.conversationId);
  await recordChildStartFailure(context.options, String(row['intent_id']), intent,
    'create', ChildFailure.AccessRefused);
  let conversationId = input.conversationId;
  let memberId: string = Person.Alice;
  if (kind === Reader.RemovedMember) {
    await context.append('member-alice', 'member.removed',
      { memberId: 'alice', removedBy: 'bob' }, false);
  } else if (kind === Reader.Removed) {
    await context.append(`participation-${conversationId}`, ChatEvent.ParticipantRemoved,
      { conversationId, participantId: 'alice', removedBy: 'bob' });
  } else if (kind === Reader.Outsider) {
    memberId = 'outsider';
    await context.append(`member-${memberId}`, 'member.invited', { memberId,
      invitationId: 'invite-outsider', email: 'outsider@example.test', role: ChatAccess.Member,
      invitedBy: 'alice',
      invitedIdentity: { issuer: context.config.issuerUrl, sub: memberId } }, false);
    await context.append(`member-${memberId}`, 'member.joined', { memberId,
      invitationId: 'invite-outsider', email: 'outsider@example.test',
      displayName: 'Outsider', role: ChatAccess.Member });
    await context.runner.run(members);
  } else if (kind === Reader.DifferentChat) {
    conversationId = otherConversationId;
  } else {
    await context.append(`participation-${conversationId}`, ChatEvent.ParticipantRemoved,
      { conversationId, participantId: 'alice', removedBy: 'bob' });
    await context.append(`participation-${conversationId}`, ChatEvent.ParticipantAdded,
      { conversationId, participantId: 'alice', addedBy: 'bob' });
  }
  const missing = await context.request(conversationId, 'children/unknown', undefined, memberId);
  const failed = await context.request(conversationId, `children/${input.requestId}`,
    undefined, memberId);
  const readable = kind === Reader.DifferentChat || kind === Reader.BeforeJoin;
  expect(missing.statusCode).toBe(readable ? 200 : 403);
  expect(failed.statusCode).toBe(missing.statusCode);
  expect(failed.body).toBe(missing.body);
  expect(failed.body).not.toContain(RecoveryReply.Failed);
  expect(failed.body).not.toContain(intent.childConversationId);
  const retry = { retryId: 'refused-retry', failureEventId: 'failure' };
  const refused = await context.request(conversationId, `children/${input.requestId}/retry`,
    retry, memberId);
  expect(refused.statusCode).toBe(403);
}
it.each([Reader.Removed, Reader.Outsider, Reader.DifferentChat, Reader.BeforeJoin])(
  'hides failed status like an unknown request for %s', hidesFailedStatus);

async function storesExactAttemptAndDeletesCompletedRow()
{
  const failed = await savedRequest(ChildEvent.Requested);
  const failedRow = await reference(failed.input.conversationId);
  const parent = await chatHistory(context.nats.store, 'test', failed.input.conversationId);
  const intentEvent = parent.at(-1)!.event;
  const failure = { ...intentEvent, id: `${intentEvent.id}-failed`,
    commandId: `${intentEvent.id}-failed`,
    type: ChildEvent.StartFailed, source: 'opencrane-server',
    principal: { kind: MessageField.System, id: 'opencrane-server' },
    data: { conversationId: failed.input.conversationId, requestId: failed.input.requestId,
      intentEventId: intentEvent.id, childConversationId: failed.intent.childConversationId,
      attempt: 3, stage: StoppedAt.Creation, reason: ChildFailure.AccessRefused } };
  await childRequests.apply(context.db, failure, 1);
  const indexed = await context.db.query<Pick<IndexedChild, 'failed_attempt'>>(
    'SELECT failed_attempt FROM child_requests_v4 WHERE intent_id = $1',
    [failedRow['intent_id']]);
  expect(indexed.rows).toEqual([{ failed_attempt: 3 }]);
  const completed = await savedRequest(ChatEvent.Created);
  await recoverChildRequest(context.options, await reference(completed.input.conversationId));
  await context.runner.run(childRequests);
  const remaining = await context.db.query<IndexedChild>(
    'SELECT * FROM child_requests_v4 WHERE child_id = $1', [completed.intent.childConversationId]);
  expect(remaining.rows).toEqual([]);
}
it('stores the exact failed attempt and deletes the completed child index row',
  storesExactAttemptAndDeletesCompletedRow);

async function hidesFailureFromRemovedMember()
{
  const previous = context;
  await setup();
  try {
    await hidesFailedStatus(Reader.RemovedMember);
  } finally {
    await context.close();
    context = previous;
  }
}
it('hides failed status like an unknown request for a removed silo member',
  hidesFailureFromRemovedMember);

async function recoversActivationAppend(saved: boolean)
{
  const { input, intent } = await savedRequest(ChatEvent.Posted);
  const row = await reference(input.conversationId);
  expect(row).toBeDefined();
  const append = context.nats.store.append.bind(context.nats.store);
  async function crash(command: Parameters<typeof append>[0])
  {
    const event = eventSchema.parse(command.event);
    if (event.type !== ChildEvent.Activated)
      return append(command);
    if (saved)
      await append(command);
    throw new Error('Activation reply unavailable');
  }
  const appendSpy = vi.spyOn(context.nats.store, 'append');
  const fault = appendSpy.mockImplementation(crash);
  await expect(recoverChildRequest(context.options, row)).rejects.toThrow();
  fault.mockRestore();
  const before = await chatHistory(context.nats.store, 'test', intent.childConversationId);
  expect(before).toHaveLength(saved ? 3 : 2);
  await waitForDuplicateWindow(context.nats);
  await context.restart();
  const connection = await context.nats.client('command');
  const store = await createEventStore(connection);
  const other = { ...context.options, store };
  const outcomes = await Promise.allSettled([recoverChildRequest(context.options, row),
    recoverChildRequest(other, row)]);
  expect(outcomes).toContainEqual({ status: RecoveryProcess.Fulfilled, value: undefined });
  await recoverChildRequest(context.options, row);
  const child = await chatHistory(context.nats.store, 'test', intent.childConversationId);
  expect(child).toHaveLength(3);
  expect(child[2]!.event).toMatchObject({ type: ChildEvent.Activated,
    data: { firstInputId: intent.firstInputId, intentEventId: row['intent_id'], attempt: 1,
      requestedBy: intent.createdBy, payingGroupId: intent.payingGroupId } });
  if (saved) {
    expect(child).toEqual(before);
  }
  const parent = await chatHistory(context.nats.store, 'test', input.conversationId);
  expect(parent.filter(isFailure)).toEqual([]);
  await context.runner.run(childRequests);
  expect(await findReference(input.conversationId)).toBeUndefined();
  await context.runner.rebuild(childRequests);
  expect(await findReference(input.conversationId)).toBeUndefined();
  const reads = vi.spyOn(context.nats.store, 'readStream');
  const stop = worker();
  await delay(1200);
  await stop();
  for (const [subject] of reads.mock.calls) {
    expect(subject).not.toBe(`conversation-${input.conversationId}`);
    expect(subject).not.toBe(`conversation-${intent.childConversationId}`);
  }
}
it.each([false, true])('recovers activation after crash with append saved=%s',
  recoversActivationAppend);

async function uncertainSavedActivation()
{
  const { input, intent } = await savedRequest(ChatEvent.Posted);
  const row = await reference(input.conversationId);
  await recoverChildRequest(context.options, row);
  const child = await chatHistory(context.nats.store, 'test', intent.childConversationId);
  expect(child).toHaveLength(3);
  await context.append(`participation-${input.conversationId}`, ChatEvent.ParticipantRemoved,
    { conversationId: input.conversationId, participantId: 'alice', removedBy: 'bob' });
  const before = await context.nats.store.head();
  // Keep a stale index row from turning a saved activation into a failed attempt.
  await expect(recoverChildRequest(context.options, row)).rejects.toThrow();
  expect(await context.nats.store.head()).toBe(before);
}
it('does not save a refusal over an activation when its index is behind', uncertainSavedActivation);

async function refusesActivationPublishRetry(change: string)
{
  const { input, intent } = await savedRequest(ChatEvent.Posted);
  const row = await reference(input.conversationId);
  const connection = await context.nats.client('command');
  const retry = await failingPublishStore(connection);
  const options = { ...context.options, store: retry.store };
  async function changeBeforeRetry()
  {
    if (change === InterruptedBy.PayerRemoved) {
      await context.append('team-payer', TeamEvent.Removed,
        { teamId: ChatAccess.Payer, memberId: 'alice', removedBy: 'bob' });
    } else if (change === InterruptedBy.NewAttempt) {
      await recordChildStartFailure(context.options, String(row['intent_id']), intent,
        StoppedAt.Activation, ChildFailure.AccessRefused);
      const parent = await chatHistory(context.nats.store, 'test', input.conversationId);
      const request = { retryId: 'publish-retry', failureEventId: parent.at(-1)!.event.id };
      await retryChildRequest(context.options, 'alice', input.conversationId,
        input.requestId, request);
    } else {
      const category = change === InterruptedBy.LegacyClosure ? ClosureStream.History : ClosureStream.Participation;
      await context.append(`${category}-${input.conversationId}`, ChatEvent.Closed,
        { conversationId: input.conversationId, closedBy: 'alice' }, false);
    }
  }
  retry.failNextPublish(changeBeforeRetry);
  await expect(recoverChildRequest(options, row)).rejects.toThrow();
  const child = await chatHistory(context.nats.store, 'test', intent.childConversationId);
  expect(child).toHaveLength(2);
  expect(retry.publishAttempts()).toBe(1);
  const parent = await chatHistory(context.nats.store, 'test', input.conversationId);
  const failures = parent.filter(isFailure);
  expect(failures).toHaveLength(change === InterruptedBy.NewAttempt ? 1 : 0);
}
it.each([InterruptedBy.PayerRemoved, InterruptedBy.ParentClosed, InterruptedBy.LegacyClosure,
  InterruptedBy.NewAttempt])(
  'refuses activation transport retry after %s', refusesActivationPublishRetry);

async function staleFailureLosesToActivation(pause: string)
{
  const { input, intent } = await savedRequest(ChatEvent.Posted);
  const row = await reference(input.conversationId);
  await context.append('team-payer', TeamEvent.Removed,
    { teamId: ChatAccess.Payer, memberId: 'alice', removedBy: 'bob' });
  const connection = await context.nats.client('command');
  const retry = await failingPublishStore(connection);
  const firstWorker = { ...context.options, store: retry.store };
  const append = retry.store.append.bind(retry.store);
  let failuresAttempted = 0;
  async function activateWithSecondWorker()
  {
    await restoreTeamAccess(ChatAccess.Payer);
    await recoverChildRequest(context.options, row);
    const child = await chatHistory(context.nats.store, 'test', intent.childConversationId);
    expect(child).toHaveLength(3);
    expect(child[2]!.event.type).toBe(ChildEvent.Activated);
  }
  async function pausedFailure(command: Parameters<typeof append>[0])
  {
    const event = eventSchema.parse(command.event);
    expect(event.type).toBe(ChildEvent.StartFailed);
    expect(event.data).toMatchObject({ stage: StoppedAt.Activation,
      reason: ChildFailure.AccessRefused });
    failuresAttempted++;
    if (pause === InterruptedBy.BeforeAppend) {
      await activateWithSecondWorker();
    } else {
      retry.failNextPublish(activateWithSecondWorker);
    }
    return append(command);
  }
  const appendSpy = vi.spyOn(retry.store, 'append');
  appendSpy.mockImplementation(pausedFailure);
  await expect(recoverChildRequest(firstWorker, row)).rejects.toThrow();
  expect(failuresAttempted).toBe(1);
  const parent = await chatHistory(context.nats.store, 'test', input.conversationId);
  expect(parent.filter(isFailure)).toEqual([]);
  const status = await context.request(input.conversationId, `children/${input.requestId}`);
  expect(status.statusCode).toBe(200);
  expect(childRequestStatusSchema.parse(status.json())).toMatchObject({ state: StartWire.Queued });
  await context.runner.run(childRequests);
  expect(await findReference(input.conversationId)).toBeUndefined();
  await context.runner.rebuild(childRequests);
  expect(await findReference(input.conversationId)).toBeUndefined();
}
it.each([InterruptedBy.BeforeAppend, InterruptedBy.DuringRetry])(
  'refuses a stale failure when another worker activates %s', staleFailureLosesToActivation);
