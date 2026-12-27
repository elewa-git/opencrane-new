/** @file Check retry receipts, access and recovery for a side conversation that failed to start. */

import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { createEventStore } from '@opencrane/event-store/jetstream';
import * as authz from '@opencrane/authz/members';
import { recoverChildRequest } from '@opencrane/conversations/child-recovery';
import { childRequestHeld } from '@opencrane/conversations/children/hold';
import { childRequests } from '@opencrane/projections-conversations-children';
import { conversations } from '@opencrane/projections/conversations';
import {
  requestChild, createRequestedChild, retryChildRequest, ChildRequestChanged,
} from '@opencrane/conversations/children/requests';
import { recordChildStartFailure } from '@opencrane/conversations/children/failure';
import { chatHistory } from '@opencrane/conversations/commands';
import {
  childRetryRequestedDataSchema,
} from '@opencrane/events-conversations-children/request';
import { childRequestStatusSchema } from '@opencrane/protocol-conversations-children';

import {
  shortDuplicateWindowFixture, waitForDuplicateWindow,
} from '../../../support/process/events/duplicate-window.ts';
import { buildServer } from '../../../../src/server.ts';
import { summonFixture } from '../../../support/conversations/sessions/child-summon.ts';
import { ActorId, HttpMethod } from '../../examples.ts';

const firstInput = 'first_input';
const createChild = 'create';
const childActivated = 'conversation.child_activated';
const noFailure = 'not-failed';
const reusedRequest = 'reuse';
const closedParent = 'closed';
const joinedAgain = 'pre-join';
const lostMembership = 'removed';
const retryRequested = 'conversation.child_retry_requested';
const failedStart = 'failed';
const startFailed = 'conversation.child_start_failed';
const accessUnavailable = 'unavailable';
const outage = 'outage';
const refusal = 'refused';
const waitingForStart = 'queued';
const conflict = 'conflict';
const accessRefused = 'access_refused';
const conversationClosed = 'conversation.closed';
const memberRemoved = 'participant.removed';
const memberAdded = 'participant.added';

const setupTimeoutMs = 60_000;
const expectedRetryId = 'child-retry-9d5d5460a9d3693bcf84713fe3d4a0bc08d74cdaa5b4efaa7fad1aaa66ad7fbe';
const safeRefusal = z.strictObject({ status: z.string() });
let context: Awaited<ReturnType<typeof summonFixture>>;

/** Start a private store and project saved requests for this suite. */
async function setup()
{
  const nats = await shortDuplicateWindowFixture();
  context = await summonFixture(nats);
  await context.runner.initialise(childRequests);
}

/** Release the conversation, database and store after the last retry. */
async function cleanup()
{
  await context.close();
}
beforeAll(setup, setupTimeoutMs);
afterAll(cleanup);
afterEach(vi.restoreAllMocks);

/** Prepare a request that failed during creation or while saving the first input. */
async function failedRequest(created = false, failed = true)
{
  const input = await context.parent();
  const command = { ...input, payingGroupId: 'payer' };
  const saved = await requestChild(context.options, ActorId.Alice, command);
  if (created) {
    const child = await createRequestedChild(context.options, ActorId.Alice, command);
    await context.auth.handler.handle(child.event, context.db);
  }
  const intent = await context.intent(input.conversationId);
  const stage = created ? firstInput : createChild;
  if (failed) {
    await recordChildStartFailure(context.options, saved.event.id, intent, stage, accessRefused);
  }
  const rows = await chatHistory(context.nats.store, 'test', input.conversationId);
  const failureEventId = rows.at(-1)!.event.id;
  const payload = { retryId: `retry-${input.requestId}`, failureEventId };
  const path = `children/${input.requestId}/retry`;
  return { input, intent, saved, payload, path };
}

/** Repeat the request with the same failure and require the original receipt. */
async function acceptsSavedFailure()
{
  const request = await failedRequest();
  const response = await context.request(request.input.conversationId, request.path, request.payload);
  assert.equal(response.statusCode, 202, response.body);
  const receipt = childRetryRequestedDataSchema.parse(response.json());
  const jsonCheck = expect(receipt);
  jsonCheck.toMatchObject({ requestId: request.input.requestId,
    retryId: request.payload.retryId, failureEventId: request.payload.failureEventId, attempt: 2 });
  const rows = await chatHistory(context.nats.store, 'test', request.input.conversationId);
  // Pin the saved id for the known silo, parent, request and retry references in this fixture.
  assert.equal(rows.at(-1)!.event.id, expectedRetryId);
  const repeated = await context.request(request.input.conversationId, request.path, request.payload);
  assert.equal(repeated.body, response.body);
  const before = await context.nats.store.head();
  await recordChildStartFailure(context.options, request.saved.event.id, request.intent,
    createChild, accessRefused);
  assert.equal(await context.nats.store.head(), before);
  const bodyCheck = expect(response.body);
  bodyCheck.not.toContain(request.intent.childConversationId);
  bodyCheck.not.toContain('canary');
}
it('saves a requester retry and returns the same receipt', acceptsSavedFailure);

/** Recover the first input and keep it queued until a Gateway is connected. */
async function resumesMissingInput(created: boolean)
{
  const request = await failedRequest(created);
  const response = await context.request(request.input.conversationId, request.path, request.payload);
  assert.equal(response.statusCode, 202);
  await context.runner.run(childRequests);
  const indexed = await context.db.query(
    'SELECT failed_attempt FROM child_requests_v4 WHERE parent_id = $1',
    [request.input.conversationId]);
  const rowsCheck = expect(indexed.rows);
  rowsCheck.toEqual([{ failed_attempt: null }]);
  const savedReference = reference(request);
  if (!created) {
    await assert.rejects(recoverChildRequest(context.options, savedReference), Error);
    const child = await chatHistory(context.nats.store, 'test', request.intent.childConversationId);
    await context.auth.handler.handle(child[0]!.event, context.db);
  }
  await recoverChildRequest(context.options, savedReference);
  await recoverChildRequest(context.options, savedReference);
  const rows = await chatHistory(context.nats.store, 'test', request.intent.childConversationId);
  assert.equal(rows.length, 3);
  assert.equal(rows[1]!.event.id, request.intent.firstInputId);
  const eventCheck = expect(rows[2]!.event);
  eventCheck.toMatchObject({ type: childActivated,
    data: { attempt: 2, payingGroupId: request.intent.payingGroupId,
      assistantId: request.intent.assistantId, requestedBy: request.intent.createdBy } });
  const dataCheck = expect(rows[0]!.event.data);
  dataCheck.toMatchObject({ initialJoins: request.intent.initialJoins });
  const intentCheck = expect(await context.intent(request.input.conversationId));
  intentCheck.toEqual(request.intent);
  const creation = rows[0]!.event.data;
  const withoutGateway = await childRequestHeld(context.options, creation);
  const queued = expect(withoutGateway);
  queued.toBe(true);
  const connected = { ...context.options, gatewayCommandUrl: 'http://127.0.0.1:1' };
  const withGateway = await childRequestHeld(connected, creation);
  const released = expect(withGateway);
  released.toBe(false);
  await context.runner.run(childRequests);
  const live = await context.db.query('SELECT * FROM child_requests_v4 ORDER BY intent_position');
  await context.runner.rebuild(childRequests);
  const rebuilt = await context.db.query('SELECT * FROM child_requests_v4 ORDER BY intent_position');
  const responseCheck = expect(rebuilt.rows);
  responseCheck.toEqual(live.rows);
  await context.runner.run(conversations);
  const feed = await context.request(request.input.conversationId, 'messages');
  assert.equal(feed.statusCode, 200);
  assert.doesNotMatch(feed.body, /child_start_failed|child_retry_requested/u);
}
it.each([false, true])('resumes once with created=%s and rebuilds while held', resumesMissingInput);

/** Reject a retry that refers to a different request or a missing failure. */
async function conflicts(kind: string)
{
  const request = await failedRequest(false, kind !== noFailure);
  if (kind === reusedRequest) {
    assert.equal((await context.request(request.input.conversationId, request.path,
      request.payload)).statusCode, 202);
  }
  const payload = { ...request.payload, failureEventId: 'different-failure' };
  const before = await context.nats.store.head();
  const response = await context.request(request.input.conversationId, request.path, payload);
  assert.equal(response.statusCode, 409, response.body);
  assert.equal(await context.nats.store.head(), before);
}
it.each([noFailure, 'stale', reusedRequest])('conflicts without writing for %s', conflicts);

/** Keep a different requester from discovering that this request exists. */
async function hidesOtherRequester()
{
  const request = await failedRequest();
  const before = await context.nats.store.head();
  const response = await context.request(request.input.conversationId, request.path,
    request.payload, ActorId.Bob);
  const missingRequest = await context.request(request.input.conversationId, 'children/unknown/retry',
    request.payload, ActorId.Bob);
  assert.equal(response.statusCode, 403);
  assert.equal(response.body, missingRequest.body);
  assert.equal(response.body, '{"status":"refused"}');
  assert.equal(await context.nats.store.head(), before);
}
it('refuses another requester exactly like an unknown request', hidesOtherRequester);

/** Revoke access while loading the original request and reject the retry. */
async function changesDuringHistory(kind: string)
{
  const request = await failedRequest();
  const conversationId = request.input.conversationId;
  const original = context.nats.store.readStream.bind(context.nats.store);
  const paused = Promise.withResolvers<void>();
  const released = Promise.withResolvers<void>();
  let held = false;

  /** Observe when Server reads the parent history before deciding on access. */
  async function* read(...args: Parameters<typeof original>)
  {
    yield* original(...args);
    if (args[0] === `conversation-${conversationId}` && !held) {
      held = true;
      paused.resolve();
      await released.promise;
    }
  }
  const readSpy = vi.spyOn(context.nats.store, 'readStream');
  readSpy.mockImplementation(read);
  const pending = context.request(conversationId, request.path, request.payload);
  const response = Promise.resolve(pending);
  await paused.promise;
  try {
    if (kind === closedParent) {
      await context.append(`participation-${conversationId}`, conversationClosed,
        { conversationId, closedBy: ActorId.Alice }, false);
    } else {
      await context.append(`participation-${conversationId}`, memberRemoved,
        { conversationId, participantId: ActorId.Alice, removedBy: ActorId.Bob });
      if (kind === joinedAgain) {
        await context.append(`participation-${conversationId}`, memberAdded,
          { conversationId, participantId: ActorId.Alice, addedBy: ActorId.Bob });
      }
    }
  } finally {
    released.resolve();
  }
  const result = await response;
  assert.equal(result.statusCode, kind === closedParent ? 409 : 403);
  const rows = await chatHistory(context.nats.store, 'test', conversationId);
  assert.equal(rows.filter(isRetry).length, 0);
}

/** Count only the recorded retry commands for this request. */
function isRetry(row: Awaited<ReturnType<typeof chatHistory>>[number])
{
  return row.event.type === retryRequested;
}
it.each([closedParent, lostMembership, joinedAgain])(
  'refuses %s during history loading without saving a retry', changesDuringHistory);

/** Submit two retry identifiers for the same failure at the same time. */
async function racesRetryIds()
{
  const request = await failedRequest();
  const connection = await context.nats.client('command');
  const store = await createEventStore(connection);
  const otherOptions = { ...context.options, store };
  const other = buildServer(context.config, { chat: otherOptions });
  const ready = Promise.withResolvers<void>();
  let waiting = 0;

  /** Wait for the second writer before letting either retry reach the store. */
  function pausedAppend(original: typeof store.append)
  {
    /** Let both commands reach the same failure before writing either retry. */
    return async function append(command: Parameters<typeof original>[0])
    {
      waiting++;
      if (waiting === 2)
        ready.resolve();
      await ready.promise;
      return original(command);
    };
  }
  const firstAppend = pausedAppend(context.nats.store.append.bind(context.nats.store));
  const secondAppend = pausedAppend(store.append.bind(store));
  const firstAppendSpy = vi.spyOn(context.nats.store, 'append');
  firstAppendSpy.mockImplementation(firstAppend);
  const secondAppendSpy = vi.spyOn(store, 'append');
  secondAppendSpy.mockImplementation(secondAppend);
  try {
    const second = { ...request.payload, retryId: 'another-retry' };
    const firstResponse = context.request(request.input.conversationId, request.path, request.payload);
    const secondResponse = other.inject({ method: HttpMethod.Write,
      url: `/api/conversations/${request.input.conversationId}/${request.path}`,
      headers: context.headers(), payload: second });
    const responses = await Promise.all([firstResponse, secondResponse]);
    assert.equal(responses[0].statusCode, 202);
    assert.equal(responses[1].statusCode, 202);
    assert.equal(responses[1].body, responses[0].body);
    const rows = await chatHistory(context.nats.store, 'test', request.input.conversationId);
    assert.equal(rows.filter(isRetry).length, 1);
  } finally {
    await other.close();
  }
}
it('returns one receipt when two replicas race different retry ids', racesRetryIds);

/** Keep each retry tied to the current failed attempt. */
async function laterFailures()
{
  const request = await failedRequest(true);
  let failureEventId = request.payload.failureEventId;
  for (const attempt of [2, 3]) {
    const payload = { retryId: `attempt-${attempt}`, failureEventId };
    assert.equal((await context.request(request.input.conversationId, request.path,
      payload)).statusCode, 202);
    if (attempt === 3) {
      const stale = { ...request.payload, retryId: 'old-failure' };
      assert.equal((await context.request(request.input.conversationId, request.path, stale)).statusCode, 409);
    }
    await context.append('team-payer', 'team.member_removed',
      { teamId: 'payer', memberId: ActorId.Alice, removedBy: ActorId.Bob });
    try {
      await recoverChildRequest(context.options, reference(request));
      await recoverChildRequest(context.options, reference(request));
    } finally {
      await context.append('team-payer', 'team.member_added',
        { teamId: 'payer', memberId: ActorId.Alice, addedBy: ActorId.Alice });
    }
    const status = await context.request(request.input.conversationId,
      `children/${request.input.requestId}`);
    const failure = childRequestStatusSchema.parse(status.json());
    assert.equal(failure.state, failedStart);
    assert.equal(failure.attempt, attempt);
    failureEventId = failure.failureEventId;
    const stale = { retryId: 'stale', failureEventId: request.payload.failureEventId };
    assert.equal((await context.request(request.input.conversationId, request.path, stale)).statusCode, 409);
  }
  const exhausted = { retryId: 'fourth', failureEventId };
  assert.equal((await context.request(request.input.conversationId, request.path, exhausted)).statusCode, 409);
  const rows = await chatHistory(context.nats.store, 'test', request.input.conversationId);

  /** Count the recorded failures separately from the retries. */
  function isFailure(row: typeof rows[number])
  {
    return row.event.type === startFailed;
  }
  assert.equal(rows.filter(isFailure).length, 3);
}
it('advances each later failure once and refuses retry after attempt three', laterFailures);

/** Use the saved parent and input positions to recover this request. */
function reference(request: Awaited<ReturnType<typeof failedRequest>>)
{
  return { silo: 'test', parent_id: request.input.conversationId,
    intent_id: request.saved.event.id, intent_position: request.saved.sequence,
    child_id: request.intent.childConversationId, first_input_id: request.intent.firstInputId };
}

/** Recover the saved receipt after a restart and an expired duplicate window. */
async function lostReply()
{
  const request = await failedRequest();
  const original = context.nats.store.append.bind(context.nats.store);

  /** Lose the response after committing the retry to the store. */
  async function lose(command: Parameters<typeof original>[0]): Promise<never>
  {
    await original(command);
    throw new Error('Lost reply');
  }
  const fault = vi.spyOn(context.nats.store, 'append');
  fault.mockImplementation(lose);
  assert.equal((await context.request(request.input.conversationId, request.path,
    request.payload)).statusCode, 503);
  fault.mockRestore();
  const before = await chatHistory(context.nats.store, 'test', request.input.conversationId);
  await waitForDuplicateWindow(context.nats);
  await context.restart();
  const response = await context.request(request.input.conversationId, request.path, request.payload);
  assert.equal(response.statusCode, 202);
  const receipt = childRetryRequestedDataSchema.parse(response.json());
  const jsonCheck = expect(receipt);
  jsonCheck.toEqual(before.at(-1)!.event.data);
  const chatHistoryCheck = expect(await chatHistory(context.nats.store, 'test', request.input.conversationId));
  chatHistoryCheck.toEqual(before);
}
it('reuses a lost reply after deduplication expires and restart', lostReply);

/** Simulate an unavailable or incomplete access check. */
async function uncertainAccess(kind: string)
{
  const request = await failedRequest();
  const original = authz.memberAuthorisation;

  /** Refuse access when the authorisation service cannot answer. */
  function unavailable()
  {
    const error = new Error('Unavailable');
    const denied = { allowed: false, status: accessUnavailable, error } as const;
    return Promise.resolve(denied);
  }

  /** Report that the access change has yet to reach the projection. */
  function unapplied()
  {
    return Promise.resolve(false);
  }

  /** Override the fixture dependency for this failure case. */
  function changed(...args: Parameters<typeof original>)
  {
    const auth = original(...args);
    if (kind === outage)
      return { ...auth, actsFor: unavailable };
    return { ...auth, applied: unapplied };
  }
  const fault = vi.spyOn(authz, 'memberAuthorisation');
  fault.mockImplementation(changed);
  const before = await context.nats.store.head();
  const response = await context.request(request.input.conversationId, request.path, request.payload);
  assert.equal(response.statusCode, kind === outage ? 503 : 425);
  assert.equal(await context.nats.store.head(), before);
  fault.mockRestore();
  assert.equal((await context.request(request.input.conversationId, request.path,
    request.payload)).statusCode, 202);
}
it.each([outage, 'applying'])('keeps %s retryable without saving a refusal', uncertainAccess);

/** Conceal a closed parent from a former participant. */
async function hidesClosedParentFromRemovedRequester()
{
  const request = await failedRequest();
  const conversationId = request.input.conversationId;
  await context.append(`participation-${conversationId}`, memberRemoved,
    { conversationId, participantId: ActorId.Alice, removedBy: ActorId.Bob });
  await context.append(`conversation-${conversationId}`, conversationClosed,
    { conversationId, closedBy: ActorId.Bob }, false);
  const before = await context.nats.store.head();
  const response = await context.request(conversationId, request.path, request.payload);
  const missingRequest = await context.request(conversationId, 'children/unknown/retry', request.payload);
  assert.equal(missingRequest.statusCode, 403);
  assert.equal(response.statusCode, missingRequest.statusCode);
  assert.equal(response.body, missingRequest.body);
  const jsonCheck = expect(safeRefusal.parse(response.json()));
  jsonCheck.toEqual({ status: refusal });
  assert.equal(await context.nats.store.head(), before);
}
it('hides a closed parent from its removed requester', hidesClosedParentFromRemovedRequester);

/** Keep a late failure from replacing an accepted retry. */
async function ignoresOldWorkerAfterExpiry()
{
  const request = await failedRequest();
  const response = await context.request(request.input.conversationId, request.path, request.payload);
  assert.equal(response.statusCode, 202);
  await waitForDuplicateWindow(context.nats);
  const before = await context.nats.store.head();
  await recordChildStartFailure(context.options, request.saved.event.id, request.intent,
    createChild, accessRefused, 1);
  assert.equal(await context.nats.store.head(), before);
  const status = await context.request(request.input.conversationId,
    `children/${request.input.requestId}`);
  const progress = childRequestStatusSchema.parse(status.json());
  const jsonCheck = expect(progress);
  jsonCheck.toEqual({ requestId: request.input.requestId, state: waitingForStart });
}
it('ignores an old worker after NATS deduplication expires', ignoresOldWorkerAfterExpiry);

/** Let a long history load before starting the access deadline. */
async function keepsHistoryOutsideDeadline()
{
  const request = await failedRequest();
  const original = context.nats.store.readStream.bind(context.nats.store);
  let completed = 0;

  /** Delay history reads beyond the time allowed for checking access. */
  async function* slow(...args: Parameters<typeof original>)
  {
    yield* original(...args);
    if (args[0] === `conversation-${request.input.conversationId}` && completed < 2) {
      completed++;
      await delay(2100);
    }
  }
  const readSpy = vi.spyOn(context.nats.store, 'readStream');
  readSpy.mockImplementation(slow);
  const receipt = await retryChildRequest(context.options, ActorId.Alice, request.input.conversationId,
    request.input.requestId, request.payload);
  assert.equal(completed, 2);
  const receiptCheck = expect(receipt);
  receiptCheck.toMatchObject({ attempt: 2, retryId: request.payload.retryId });
}
it('loads both slow histories before starting the authority deadline', keepsHistoryOutsideDeadline);

/** Refuse an unrelated conflict after the first write. */
async function doesNotRetryOtherConflicts()
{
  const request = await failedRequest();
  const before = await context.nats.store.head();

  /** Override the fixture dependency for this failure case. */
  function changed(): Promise<never>
  {
    const error = new ChildRequestChanged('Saved record differs');
    return Promise.reject(error);
  }
  const append = vi.spyOn(context.nats.store, 'append');
  append.mockImplementation(changed);
  const response = await context.request(request.input.conversationId, request.path, request.payload);
  assert.equal(response.statusCode, 409);
  assert.equal(append.mock.calls.length, 1);
  assert.equal(await context.nats.store.head(), before);
}
it('does not repeat a write after a conflict other than an append race', doesNotRetryOtherConflicts);

/** Check who requested the conversation before reading its source. */
async function rejectsOtherRequesterBeforeLoadingSource()
{
  const request = await failedRequest();
  const original = context.nats.store.readStream.bind(context.nats.store);
  let histories = 0;

  /** Observe when Server reads the parent history before deciding on access. */
  async function* read(...args: Parameters<typeof original>)
  {
    if (args[0] === `conversation-${request.input.conversationId}`) {
      histories++;
      if (histories > 1)
        throw new Error('Source history must stay unread');
    }
    yield* original(...args);
  }
  const readSpy = vi.spyOn(context.nats.store, 'readStream');
  readSpy.mockImplementation(read);
  await assert.rejects(retryChildRequest(context.options, ActorId.Bob, request.input.conversationId,
    request.input.requestId, request.payload), /Child request unavailable/u);
  assert.equal(histories, 1);
}
it('checks request ownership before loading source history', rejectsOtherRequesterBeforeLoadingSource);

/** Tie a repeated retry identifier to the original request. */
async function ignoresOtherRequestReceipt()
{
  const request = await failedRequest();
  const data = { ...request.payload, conversationId: request.input.conversationId,
    requestId: 'another-request', attempt: 2 };
  const event = { ...request.saved.event, id: 'other-request-retry',
    commandId: 'other-request-retry', type: retryRequested, data };
  await context.nats.seed([event]);
  const response = await context.request(request.input.conversationId, request.path, request.payload);
  assert.equal(response.statusCode, 202);
  const receipt = childRetryRequestedDataSchema.parse(response.json());
  const jsonCheck = expect(receipt);
  jsonCheck.toMatchObject({ requestId: request.input.requestId, attempt: 2 });
}
it('ignores another request receipt with the same retry id', ignoresOtherRequestReceipt);

/** Reject the previous failure after a later attempt fails. */
async function doesNotReuseOtherFailureReceipt()
{
  const request = await failedRequest();
  assert.equal((await context.request(request.input.conversationId, request.path,
    request.payload)).statusCode, 202);
  const payload = { retryId: 'another-retry', failureEventId: 'another-failure' };
  const before = await context.nats.store.head();
  const response = await context.request(request.input.conversationId, request.path, payload);
  assert.equal(response.statusCode, 409);
  assert.equal(await context.nats.store.head(), before);
}
it('does not reuse a receipt for another failure', doesNotReuseOtherFailureReceipt);

/** Return the original retry receipt once a later attempt fails. */
async function recoversReceiptAfterLaterFailure()
{
  const request = await failedRequest();
  const first = await context.request(request.input.conversationId, request.path, request.payload);
  assert.equal(first.statusCode, 202);
  await recordChildStartFailure(context.options, request.saved.event.id, request.intent,
    createChild, accessRefused, 2);
  const before = await context.nats.store.head();
  const repeated = await context.request(request.input.conversationId, request.path, request.payload);
  assert.equal(repeated.statusCode, 202);
  assert.equal(repeated.body, first.body);
  assert.equal(await context.nats.store.head(), before);
}
it('recovers the same retry receipt after a later failure', recoversReceiptAfterLaterFailure);

/** Reject a requester who still belongs to a closed parent. */
async function refusesClosedParentForCurrentRequester()
{
  const request = await failedRequest();
  const conversationId = request.input.conversationId;
  await context.append(`conversation-${conversationId}`, conversationClosed,
    { conversationId, closedBy: ActorId.Alice }, false);
  const before = await context.nats.store.head();
  const response = await context.request(conversationId, request.path, request.payload);
  assert.equal(response.statusCode, 409);
  const jsonCheck = expect(safeRefusal.parse(response.json()));
  jsonCheck.toEqual({ status: conflict });
  assert.equal(await context.nats.store.head(), before);
}
it('still refuses a legacy closed parent for its current requester',
  refusesClosedParentForCurrentRequester);

/** Keep one failure after broker deduplication expires. */
async function keepsSavedFailureAfterExpiry()
{
  const request = await failedRequest();
  await waitForDuplicateWindow(context.nats);
  const before = await context.nats.store.head();
  await recordChildStartFailure(context.options, request.saved.event.id, request.intent,
    createChild, accessRefused, 1);
  assert.equal(await context.nats.store.head(), before);
}
it('keeps one saved failure after NATS deduplication expires', keepsSavedFailureAfterExpiry);
