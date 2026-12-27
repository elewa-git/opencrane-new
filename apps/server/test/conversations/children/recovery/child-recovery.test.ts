/** @file Check side chat recovery after a lost reply, interrupted write or change of access. */
import { setTimeout as delay } from 'node:timers/promises';
import { assert, afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { z } from 'zod';
import * as authz from '@opencrane/authz/members';
import { objectId, TupleClient } from '@opencrane/authz/client';
import { recoverChildRequest, type ChildRecoveryRow } from '@opencrane/conversations/child-recovery';
import { recordChildStartFailure } from '@opencrane/conversations/children/failure';
import { retryChildRequest } from '@opencrane/conversations/children/requests';
import { chatHistory } from '@opencrane/conversations/commands';
import { createEventStore } from '@opencrane/event-store/jetstream';
import { failingPublishStore } from '@opencrane/event-store/testing';
import { conversationCreatedDataSchema } from '@opencrane/events-conversations-membership';
import { conversationUtteranceSchema } from '@opencrane/events-conversations-prose';
import { eventEnvelopeSchema } from '@opencrane/events-envelope';
import { savedEventFields } from '@opencrane/events-envelope/testing';
import { createLogger } from '@opencrane/observability';
import { childRequests } from '@opencrane/projections-conversations-children';
import { conversations } from '@opencrane/projections/conversations';
import { members } from '@opencrane/projections/members';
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
  const logPositionCheck = expect(await context.nats.store.head());
  logPositionCheck.toBe(before);
}
it('does not grow team history when fixture access is unchanged', leavesUnchangedTeamAccessAlone);

async function recoveryUsesReadOnlyProjectionAccess()
{
  let completedReads = 0;
  async function readOnlyQuery<Field, Row extends Record<string, Field>, Parameter>(
    sql: string, parameters?: Parameter[])
  {
    const sqlTrimStartCheck = expect(sql.trimStart());
    sqlTrimStartCheck.toMatch(/^SELECT\b/u);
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
  const resultCheck = expect(await result);
  resultCheck.toEqual([{ status: RecoveryProcess.Fulfilled, value: undefined }]);
  const completedReadsCheck = expect(completedReads);
  completedReadsCheck.toBeGreaterThan(0);
}
it('recovers using a read-only projection connection', recoveryUsesReadOnlyProjectionAccess);

async function savedRequest(stage: string)
{
  const input = await context.parent();
  const { conversationId, ...payload } = input;
  const reviewed = await context.request(conversationId, 'child-review', payload);
  const reviewedStatusCheck = expect(reviewed.statusCode);
  reviewedStatusCheck.toBe(200);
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
  const responseStatusCheck = expect(response.statusCode, response.body);
  responseStatusCheck.toBe(503);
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
    const rowsEntryEventIdCheck = expect(rows[1]!.event.id);
    rowsEntryEventIdCheck.toBe(intent.firstInputId);
    const creation = conversationCreatedDataSchema.parse(rows[0]!.event.data);
    const creationCheck = expect(creation);
    creationCheck.toMatchObject({ initialJoins: intent.initialJoins });
    assert.strictEqual(conversationUtteranceSchema.parse(rows[1]!.event.data),
      '@Assistant source canary');
    const status = await context.request(input.conversationId, `children/${input.requestId}`);
    const requestStatusCheck = expect(childRequestStatusSchema.parse(status.json()));
    requestStatusCheck.toMatchObject({ state: StartWire.Queued });
    const statusCheck = expect(status.body);
    statusCheck.not.toContain('canary');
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
    const warningsMockCountCheck = expect(warnings.mock.calls.length);
    warningsMockCountCheck.toBeGreaterThanOrEqual(2);
  }
  try {
    await vi.waitFor(expectRetries, { timeout: 5_000, interval: 50 });
    const warningDetails = z.object({ err: z.instanceof(Error) });
    const warning = warningDetails.safeParse(warnings.mock.calls[0]?.[0]);
    const causeRecorded = expect(warning.success);
    causeRecorded.toBe(true);
    const logPositionCheck = expect(await context.nats.store.head());
    logPositionCheck.toBe(before);
    const childHistoryCheck = expect(await chatHistory(context.nats.store,
      'test', intent.childConversationId));
    childHistoryCheck
      .toHaveLength(0);
    await context.runner.initialise(childRequests);
    await context.runner.run(childRequests);
    const rows = await waitForActivation(intent.childConversationId);
    const rowsCheck = expect(rows);
    rowsCheck.toHaveLength(3);
    const rowsEntryEventIdCheck = expect(rows[1]!.event.id);
    rowsEntryEventIdCheck.toBe(intent.firstInputId);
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
  const childHistoryCheck = expect(await chatHistory(context.nats.store,
    'test', intent.childConversationId));
  childHistoryCheck.toHaveLength(3);
  const rows = await chatHistory(context.nats.store, 'test', input.conversationId);
  function isIntent(row: typeof rows[number])
  {
    return row.event.type === ChildEvent.Requested;
  }
  const savedRequestsCheck = expect(rows.filter(isIntent));
  savedRequestsCheck.toHaveLength(1);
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
    const alteredRequestCheck = expect(recoverChildRequest(context.options,
      { ...row, ...patch }));
    await alteredRequestCheck.rejects.toThrow();
  }
  const logPositionCheck = expect(await context.nats.store.head());
  logPositionCheck.toBe(before);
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
    const invalidRecoveryCheck = expect(recoverChildRequest(context.options,
      invalid));
    await invalidRecoveryCheck.rejects.toBeInstanceOf(z.ZodError);
  }
  const logPositionCheck = expect(await context.nats.store.head());
  logPositionCheck.toBe(before);
}
it('rejects invalid or unsafe queue positions before recovery', refusesInvalidPositions);

async function rebuildsWithoutEffects()
{
  const { input } = await savedRequest(ChildEvent.Requested);
  await reference(input.conversationId);
  const unfinished = await savedRequest(ChatEvent.Posted);
  const pendingRequestCheck = expect(await reference(unfinished.input.conversationId));
  pendingRequestCheck.toBeDefined();
  const before = await context.nats.store.head();
  const original = await context.db.query<IndexedChild>(
    'SELECT * FROM child_requests_v4 ORDER BY intent_position');
  const storedFieldsCheck = expect(JSON.stringify(original.rows));
  storedFieldsCheck.not.toContain('canary');
  await context.runner.rebuild(childRequests);
  const rebuilt = await context.db.query<IndexedChild>(
    'SELECT * FROM child_requests_v4 ORDER BY intent_position');
  const rebuiltRowsCheck = expect(rebuilt.rows);
  rebuiltRowsCheck.toEqual(original.rows);
  const logPositionCheck = expect(await context.nats.store.head());
  logPositionCheck.toBe(before);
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
    const recoveryCheck = expect(recoverChildRequest(context.options, row));
    await recoveryCheck.rejects.toThrow();
    const logPositionCheck = expect(await context.nats.store.head());
    logPositionCheck.toBe(before);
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
    const failureCheck = expect(failure);
    failureCheck.toMatchObject({ type: ChildEvent.StartFailed,
      data: { requestId: input.requestId, attempt: 1, stage: failedStage, reason } });
    await recoverChildRequest(context.options, row);
    const logPositionCheck = expect(await context.nats.store.head());
    logPositionCheck.toBe(before + 1);
  }
  const rows = await chatHistory(context.nats.store, 'test', intent.childConversationId);
  let expectedLength = 0;
  if (stage === ChatEvent.Created)
    expectedLength = 1;
  if (stage === ChatEvent.Posted)
    expectedLength = 2;
  const rowsCheck = expect(rows);
  rowsCheck.toHaveLength(expectedLength);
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
  const rowsCheck = expect(rows);
  rowsCheck.toHaveLength(3);
  const savedDataCheck = expect(rows[0]!.event.data);
  savedDataCheck.toMatchObject({ initialJoins: intent.initialJoins });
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
  const parentFailuresCheck = expect(parent.filter(isFailure));
  parentFailuresCheck.toHaveLength(1);
  const status = await context.request(input.conversationId, `children/${input.requestId}`);
  const requestStatusCheck = expect(childRequestStatusSchema.parse(status.json()));
  requestStatusCheck.toEqual({ state: RecoveryReply.Failed,
    requestId: input.requestId,
    stage: StoppedAt.Creation, reason: ChildFailure.AccessRefused, attempt: 1,
      failureEventId: failure.id });
  const statusCheck = expect(status.body);
  statusCheck.not.toContain('canary');
  const hidden = await context.request(input.conversationId, `children/${input.requestId}`,
    undefined, 'bob');
  const hiddenStatusCheck = expect(childRequestStatusSchema.parse(hidden.json()));
  hiddenStatusCheck.toEqual({ state: RecoveryReply.Unconfirmed });
  const { conversationId, ...reviewInput } = input;
  const refused = await context.request(conversationId, 'child-review', reviewInput, 'bob');
  const refusedStatusCheck = expect(refused.statusCode);
  refusedStatusCheck.toBe(403);
  await resetAccess();
  await recoverChildRequest(context.options, row);
  const before = await context.nats.store.head(`conversation-${input.conversationId}`);
  const replyStatusCheck = expect((await context.request(input.conversationId,
    'children', start)).statusCode);
  replyStatusCheck.toBe(409);
  await context.runner.run(childRequests);
  const indexed = await context.db.query<IndexedChild>(
    'SELECT * FROM child_requests_v4 ORDER BY intent_position');
  await context.runner.rebuild(childRequests);
  const dbQueryRowsCheck = expect((await context.db.query<IndexedChild>(
    'SELECT * FROM child_requests_v4 ORDER BY intent_position')).rows);
  dbQueryRowsCheck
    .toEqual(indexed.rows);
  const reads = vi.spyOn(context.nats.store, 'readStream');
  const stop = worker();
  await delay(1200);
  await stop();
  for (const [subject] of reads.mock.calls) {
    const subjectCheck = expect(subject);
    subjectCheck.not.toBe(`conversation-${input.conversationId}`);
  }
  reads.mockRestore();
  const stream = `conversation-${input.conversationId}`;
  const parentPositionCheck = expect(await context.nats.store.head(stream));
  parentPositionCheck.toBe(before);
  const childHistoryCheck = expect(await chatHistory(context.nats.store,
    'test', intent.childConversationId));
  childHistoryCheck.toHaveLength(0);
  await context.runner.run(conversations);
  const feed = await context.request(input.conversationId, 'messages');
  const feedStatusCheck = expect(feed.statusCode, feed.body);
  feedStatusCheck.toBe(200);
  const feedCheck = expect(feed.body);
  feedCheck.not.toContain('child_start_failed');
  const hiddenFailureId = expect(feed.body);
  hiddenFailureId.not.toContain(failure.id);
  await context.append(`participation-${conversationId}`, ChatEvent.ParticipantRemoved,
    { conversationId, participantId: 'alice', removedBy: 'bob' });
  const removed = await context.request(conversationId, 'child-review', reviewInput);
  const removedStatusCheck = expect(removed.statusCode);
  removedStatusCheck.toBe(403);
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
      const serverExitedCheck = expect(await server.exited);
      serverExitedCheck.toMatchObject({ code: 1, signal: null });
      const stopped = z.object({ msg: z.literal(RecoveryProcess.Stopped) });
      const failures = parseJsonLines(server.stdout(), stopped);
      const failuresCheck = expect(failures);
      failuresCheck.toHaveLength(1);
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
      const stoppedCheck = expect(stopped);
      stoppedCheck.toBeGreaterThan(-1);
      const shutdownOrderCheck = expect(output.indexOf('event store connection closed'));
      shutdownOrderCheck.toBeGreaterThan(stopped);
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
  const creationEventTypeCheck = expect(creation?.event.type);
  creationEventTypeCheck.toBe(ChatEvent.Created);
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
    const recoveryCheck = expect(recoverChildRequest(context.options, row));
    await recoveryCheck.rejects.toThrow();
    const parent = await chatHistory(context.nats.store, 'test', input.conversationId);
    const parentFailuresCheck = expect(parent.filter(isFailure));
    parentFailuresCheck.toHaveLength(0);
    const receiptCheck = expect((await context.request(input.conversationId,
      `children/${input.requestId}`)).body);
    receiptCheck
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
  const childHistoryCheck = expect(await chatHistory(context.nats.store,
    'test', intent.childConversationId));
  childHistoryCheck.toHaveLength(3);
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
  const recoveryCheck = expect(recoverChildRequest(context.options, row));
  await recoveryCheck.rejects.toThrow('Reply lost');
  fault.mockRestore();
  const before = await chatHistory(context.nats.store, 'test', input.conversationId);
  await waitForDuplicateWindow(context.nats);
  await context.restart();
  await recoverChildRequest(context.options, row);
  await recordChildStartFailure(context.options, String(row['intent_id']), intent,
    'create', RecoveryReply.Closed);
  const parentHistoryCheck = expect(await chatHistory(context.nats.store, 'test',
    input.conversationId));
  parentHistoryCheck.toEqual(before);
  const previousFailuresCheck = expect(before.filter(isFailure));
  previousFailuresCheck.toHaveLength(1);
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
  const parentLastEventCheck = expect(parent.at(-1)!.event);
  parentLastEventCheck.toMatchObject({ type: ChildEvent.StartFailed,
    data: { stage: StoppedAt.FirstInput, reason: RecoveryReply.Changed, attempt: 1 } });
  const childHistoryCheck = expect(await chatHistory(context.nats.store,
    'test', intent.childConversationId));
  childHistoryCheck.toHaveLength(1);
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
  const parentFailuresCheck = expect(parent.filter(isFailure));
  parentFailuresCheck.toHaveLength(0);
  await recoverChildRequest(context.options, row);
  await recoverChildRequest(context.options, row);
  const child = await chatHistory(context.nats.store, 'test', intent.childConversationId);
  const childCheck = expect(child);
  childCheck.toHaveLength(3);
  const childEntryEventIdCheck = expect(child[1]!.event.id);
  childEntryEventIdCheck.toBe(intent.firstInputId);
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
  const recoveryCheck = expect(recoverChildRequest(context.options, row));
  await recoveryCheck.rejects.toThrow(message);
  const faultCheck = expect(fault);
  faultCheck.toHaveBeenCalled();
  if (kind === RecoveryCase.Append) {
    const readsMockCallsCheck = expect(reads.mock.calls);
    readsMockCallsCheck.toHaveLength(readsBeforeUnavailable);
  }
  reads.mockRestore();
  fault.mockRestore();
  const parent = await chatHistory(context.nats.store, 'test', input.conversationId);
  const parentFailuresCheck = expect(parent.filter(isFailure));
  parentFailuresCheck.toHaveLength(0);
  await recoverChildRequest(context.options, row);
  const child = await chatHistory(context.nats.store, 'test', intent.childConversationId);
  const childCheck = expect(child);
  childCheck.toHaveLength(3);
  const childEntryEventIdCheck = expect(child[1]!.event.id);
  childEntryEventIdCheck.toBe(intent.firstInputId);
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
  const missingStatusCheck = expect(missing.statusCode);
  missingStatusCheck.toBe(readable ? 200 : 403);
  const failedStatusCheck = expect(failed.statusCode);
  failedStatusCheck.toBe(missing.statusCode);
  const failedCheck = expect(failed.body);
  failedCheck.toBe(missing.body);
  const hiddenFailure = expect(failed.body);
  hiddenFailure.not.toContain(RecoveryReply.Failed);
  const hiddenChild = expect(failed.body);
  hiddenChild.not.toContain(intent.childConversationId);
  const retry = { retryId: 'refused-retry', failureEventId: 'failure' };
  const refused = await context.request(conversationId, `children/${input.requestId}/retry`,
    retry, memberId);
  const refusedStatusCheck = expect(refused.statusCode);
  refusedStatusCheck.toBe(403);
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
  const indexedRowsCheck = expect(indexed.rows);
  indexedRowsCheck.toEqual([{ failed_attempt: 3 }]);
  const completed = await savedRequest(ChatEvent.Created);
  await recoverChildRequest(context.options, await reference(completed.input.conversationId));
  await context.runner.run(childRequests);
  const remaining = await context.db.query<IndexedChild>(
    'SELECT * FROM child_requests_v4 WHERE child_id = $1', [completed.intent.childConversationId]);
  const remainingRowsCheck = expect(remaining.rows);
  remainingRowsCheck.toEqual([]);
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
  const rowCheck = expect(row);
  rowCheck.toBeDefined();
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
  const recoveryCheck = expect(recoverChildRequest(context.options, row));
  await recoveryCheck.rejects.toThrow();
  fault.mockRestore();
  const before = await chatHistory(context.nats.store, 'test', intent.childConversationId);
  const beforeCheck = expect(before);
  beforeCheck.toHaveLength(saved ? 3 : 2);
  await waitForDuplicateWindow(context.nats);
  await context.restart();
  const connection = await context.nats.client('command');
  const store = await createEventStore(connection);
  const other = { ...context.options, store };
  const outcomes = await Promise.allSettled([recoverChildRequest(context.options, row),
    recoverChildRequest(other, row)]);
  const outcomesCheck = expect(outcomes);
  outcomesCheck.toContainEqual({ status: RecoveryProcess.Fulfilled, value: undefined });
  await recoverChildRequest(context.options, row);
  const child = await chatHistory(context.nats.store, 'test', intent.childConversationId);
  const childCheck = expect(child);
  childCheck.toHaveLength(3);
  const childEntryEventCheck = expect(child[2]!.event);
  childEntryEventCheck.toMatchObject({ type: ChildEvent.Activated,
    data: { firstInputId: intent.firstInputId, intentEventId: row['intent_id'], attempt: 1,
      requestedBy: intent.createdBy, payingGroupId: intent.payingGroupId } });
  if (saved) {
    const childCheck = expect(child);
    childCheck.toEqual(before);
  }
  const parent = await chatHistory(context.nats.store, 'test', input.conversationId);
  const parentFailuresCheck = expect(parent.filter(isFailure));
  parentFailuresCheck.toEqual([]);
  await context.runner.run(childRequests);
  const currentReferenceCheck = expect(await findReference(input.conversationId));
  currentReferenceCheck.toBeUndefined();
  await context.runner.rebuild(childRequests);
  const replayedReferenceCheck = expect(await findReference(input.conversationId));
  replayedReferenceCheck.toBeUndefined();
  const reads = vi.spyOn(context.nats.store, 'readStream');
  const stop = worker();
  await delay(1200);
  await stop();
  for (const [subject] of reads.mock.calls) {
    const subjectCheck = expect(subject);
    subjectCheck.not.toBe(`conversation-${input.conversationId}`);
    const childStreamCheck = expect(subject);
    childStreamCheck.not.toBe(`conversation-${intent.childConversationId}`);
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
  const childCheck = expect(child);
  childCheck.toHaveLength(3);
  await context.append(`participation-${input.conversationId}`, ChatEvent.ParticipantRemoved,
    { conversationId: input.conversationId, participantId: 'alice', removedBy: 'bob' });
  const before = await context.nats.store.head();
  // Keep a stale index row from turning a saved activation into a failed attempt.
  const recoveryCheck = expect(recoverChildRequest(context.options, row));
  await recoveryCheck.rejects.toThrow();
  const logPositionCheck = expect(await context.nats.store.head());
  logPositionCheck.toBe(before);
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
  const recoveryCheck = expect(recoverChildRequest(options, row));
  await recoveryCheck.rejects.toThrow();
  const child = await chatHistory(context.nats.store, 'test', intent.childConversationId);
  const childCheck = expect(child);
  childCheck.toHaveLength(2);
  const publishAttemptsCheck = expect(retry.publishAttempts());
  publishAttemptsCheck.toBe(1);
  const parent = await chatHistory(context.nats.store, 'test', input.conversationId);
  const failures = parent.filter(isFailure);
  const failuresCheck = expect(failures);
  failuresCheck.toHaveLength(change === InterruptedBy.NewAttempt ? 1 : 0);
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
    const childCheck = expect(child);
    childCheck.toHaveLength(3);
    const childEventCheck = expect(child[2]!.event.type);
    childEventCheck.toBe(ChildEvent.Activated);
  }
  async function pausedFailure(command: Parameters<typeof append>[0])
  {
    const event = eventSchema.parse(command.event);
    const eventTypeCheck = expect(event.type);
    eventTypeCheck.toBe(ChildEvent.StartFailed);
    const eventDataCheck = expect(event.data);
    eventDataCheck.toMatchObject({ stage: StoppedAt.Activation,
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
  const firstWorkerCheck = expect(recoverChildRequest(firstWorker, row));
  await firstWorkerCheck.rejects.toThrow();
  const failuresAttemptedCheck = expect(failuresAttempted);
  failuresAttemptedCheck.toBe(1);
  const parent = await chatHistory(context.nats.store, 'test', input.conversationId);
  const parentFailuresCheck = expect(parent.filter(isFailure));
  parentFailuresCheck.toEqual([]);
  const status = await context.request(input.conversationId, `children/${input.requestId}`);
  const statusStatusCheck = expect(status.statusCode);
  statusStatusCheck.toBe(200);
  const requestStatusCheck = expect(childRequestStatusSchema.parse(status.json()));
  requestStatusCheck.toMatchObject({ state: StartWire.Queued });
  await context.runner.run(childRequests);
  const currentReferenceCheck = expect(await findReference(input.conversationId));
  currentReferenceCheck.toBeUndefined();
  await context.runner.rebuild(childRequests);
  const replayedReferenceCheck = expect(await findReference(input.conversationId));
  replayedReferenceCheck.toBeUndefined();
}
it.each([InterruptedBy.BeforeAppend, InterruptedBy.DuringRetry])(
  'refuses a stale failure when another worker activates %s', staleFailureLosesToActivation);
