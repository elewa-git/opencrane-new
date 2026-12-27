/** @file Check failed attempts, retry order and activation against a disposable database. */
import assert from 'node:assert/strict';

import { afterAll, beforeAll, it } from 'vitest';

import { childActivatedDataSchema } from '@opencrane/events-conversations-children/activation';
import type { childRetryRequestedDataSchema } from '@opencrane/events-conversations-children/request';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { database } from '@opencrane/projections-database/testing';

import { childRequests } from '../src/child-requests.ts';

type SavedRequest = {
  silo: string;
  parent_id: string;
  intent_id: string;
  intent_position: string;
  child_id: string;
  first_input_id: string;
  failed_attempt: number | null;
  request_id: string;
  failure_id: string | null;
};

type SavedFailure = Pick<SavedRequest, 'failed_attempt' | 'failure_id'>;

type RetryChanges = Partial<ReturnType<typeof childRetryRequestedDataSchema.parse>>;
type ActivationChanges = Partial<ReturnType<typeof childActivatedDataSchema.parse>>;

// Keep the saved examples independent of the event declarations used for replay.
const Recorded = {
  Server: 'opencrane-server',
  Computer: 'computer',
  Request: 'conversation.child_requested',
  Failure: 'conversation.child_start_failed',
  Retry: 'conversation.child_retry_requested',
  Activation: 'conversation.child_activated',
  Posted: 'message.posted',
  Human: 'human',
  System: 'system',
  Create: 'create',
  AccessRefused: 'access_refused',
  Text: 'text',
} as const;

const testSilo = 'test';
const another = 'other';
const failed = { failed_attempt: 1, failure_id: 'failure' };
const cleared = { failed_attempt: null, failure_id: null };
const invalidRecord = { name: 'ZodError' };

let storage: Awaited<ReturnType<typeof database>>;

async function setup()
{
  storage = await database('pg');
  await childRequests.create(storage.db);
}

async function cleanup()
{
  await storage.close();
}

beforeAll(setup);
afterAll(cleanup);

const intent: EventEnvelope = {
  id: 'intent', commandId: 'intent', correlation: {}, silo: testSilo,
  source: Recorded.Server, subject: 'conversation-parent',
  type: Recorded.Request, time: '2026-10-19T00:00:00Z',
  principal: { kind: Recorded.Human, id: 'alice' },
  data: {
    conversationId: 'parent', requestId: 'request', sourceMessageId: 'source',
    sourcePosition: 2, childConversationId: 'child', firstInputId: 'input',
    createdBy: 'alice', assistantId: 'helper', payingGroupId: 'payer', allowanceBoundCents: 1000,
    initialJoins: [{ participantId: 'alice', parentJoinEventId: 'join', parentJoinPosition: 1 }],
  },
};

const failure: EventEnvelope = {
  ...intent, id: 'failure', commandId: 'failure', correlation: {},
  type: Recorded.Failure, principal: { kind: Recorded.System, id: Recorded.Server },
  data: {
    conversationId: 'parent', requestId: 'request', childConversationId: 'child',
    intentEventId: 'intent', attempt: 1, stage: Recorded.Create, reason: Recorded.AccessRefused,
  },
};

function retry(patch: RetryChanges = {}, silo = testSilo): EventEnvelope
{
  const data = {
    conversationId: 'parent', requestId: 'request', retryId: 'retry',
    failureEventId: 'failure', attempt: 2, ...patch,
  };
  return {
    ...intent, id: 'retry', commandId: 'retry', correlation: {}, silo,
    type: Recorded.Retry, subject: `conversation-${data.conversationId}`, data,
  };
}

async function seedFailure()
{
  await childRequests.apply(storage.db, intent, 3);
  await childRequests.apply(storage.db, failure, 4);
}

async function savedFailure(silo = testSilo)
{
  const result = await storage.db.query<SavedFailure>(
    'SELECT failed_attempt, failure_id FROM child_requests_v4 WHERE silo = $1 AND intent_id = $2',
    [silo, 'intent']);
  return result.rows;
}

async function keepsUnrelatedFailure(patch: RetryChanges, silo: string)
{
  await seedFailure();
  if (silo === another)
  {
    const otherIntent = { ...intent, silo };
    const otherFailure = { ...failure, silo, id: 'other-failure', commandId: 'other-failure' };
    await childRequests.apply(storage.db, otherIntent, 3);
    await childRequests.apply(storage.db, otherFailure, 4);
  }
  const request = retry(patch, silo);
  await childRequests.apply(storage.db, request, 5);
  if (silo === another)
  {
    const previous = { failed_attempt: 1, failure_id: 'other-failure' };
    assert.deepEqual(await savedFailure(silo), [previous]);
  }
  assert.deepEqual(await savedFailure(), [failed]);
}

const mismatchedRetries: [RetryChanges, string][] = [
  [{}, another],
  [{ conversationId: another }, testSilo],
  [{ requestId: another }, testSilo],
  [{ failureEventId: another }, testSilo],
  [{ attempt: 3 }, testSilo],
];

it.each(mismatchedRetries)(
  'keeps failures when a retry differs in %j or silo %s', keepsUnrelatedFailure,
);

async function clearsMatchingFailure()
{
  await seedFailure();
  const request = retry();
  await childRequests.apply(storage.db, request, 5);
  assert.deepEqual(await savedFailure(), [cleared]);
}

it('clears only the matching failure for the next attempt', clearsMatchingFailure);

async function rejectsInvalidRetry()
{
  await seedFailure();
  const event = { ...retry(), source: Recorded.Computer };
  await assert.rejects(childRequests.apply(storage.db, event, 5), invalidRecord);
  assert.deepEqual(await savedFailure(), [failed]);
}

it('revalidates retry records before clearing a failure', rejectsInvalidRetry);

const activation: EventEnvelope = {
  ...intent, id: 'activation', commandId: 'activation',
  subject: 'conversation-child', type: Recorded.Activation,
  data: {
    conversationId: 'child', parentConversationId: 'parent', requestId: 'request',
    intentEventId: 'intent', intentPosition: 3, creationEventId: 'creation', creationPosition: 4,
    firstInputId: 'input', firstInputPosition: 5, requestedBy: 'alice',
    assistantId: 'helper', payingGroupId: 'payer', attempt: 1,
  },
};

async function retiresOnlyActivation()
{
  await childRequests.drop(storage.db);
  await childRequests.create(storage.db);
  await childRequests.apply(storage.db, intent, 3);
  const input = {
    ...intent, id: 'input', commandId: 'input', subject: 'conversation-child',
    type: Recorded.Posted,
    data: {
      conversationId: 'child', authorKind: Recorded.Human, authorId: 'alice',
      contentType: Recorded.Text, utterance: 'Saved conversation prose',
    },
  };
  await childRequests.apply(storage.db, input, 5);
  const waiting = await savedFailure();
  assert.equal(waiting.length, 1);
  await childRequests.apply(storage.db, activation, 6);
  assert.deepEqual(await savedFailure(), []);
}

it('keeps saved first inputs queued until matching activation', retiresOnlyActivation);

async function keepsWrongActivation(patch: ActivationChanges, silo: string)
{
  await childRequests.apply(storage.db, intent, 3);
  const saved = childActivatedDataSchema.parse(activation.data);
  const data = { ...saved, ...patch };
  const event = { ...activation, silo, data, subject: `conversation-${data.conversationId}` };
  await childRequests.apply(storage.db, event, 6);
  const waiting = await savedFailure();
  assert.equal(waiting.length, 1);
}

const mismatchedActivations: [ActivationChanges, string][] = [
  [{ conversationId: another }, testSilo],
  [{ firstInputId: another }, testSilo],
  [{ intentEventId: another }, testSilo],
  [{ parentConversationId: another }, testSilo],
  [{ requestId: another }, testSilo],
  [{ intentPosition: 2 }, testSilo],
  [{}, another],
];

it.each(mismatchedActivations)(
  'keeps candidates for mismatched activation %j in silo %s', keepsWrongActivation,
);

async function refusesWrongActivationWriter()
{
  const event = { ...activation, subject: 'conversation-other' };
  await assert.rejects(childRequests.apply(storage.db, event, 6), invalidRecord);
  const waiting = await savedFailure();
  assert.equal(waiting.length, 1);
}

it('refuses activation on the wrong child stream', refusesWrongActivationWriter);

const queued: SavedRequest = {
  silo: testSilo,
  parent_id: 'parent',
  intent_id: 'intent',
  intent_position: '3',
  child_id: 'child',
  first_input_id: 'input',
  failed_attempt: null,
  request_id: 'request',
  failure_id: null,
};

async function candidates()
{
  const result = await storage.db.query<SavedRequest>('SELECT * FROM child_requests_v4');
  return result.rows;
}

async function restartsBeforeRetry()
{
  await childRequests.drop(storage.db);
  await childRequests.create(storage.db);
  await seedFailure();
  await storage.reopen();
  const stopped = { ...queued, failed_attempt: 1, failure_id: 'failure' };
  assert.deepEqual(await candidates(), [stopped]);

  const matchingRetry = retry();
  await childRequests.apply(storage.db, matchingRetry, 5);
  await childRequests.apply(storage.db, intent, 6);
  assert.deepEqual(await candidates(), [queued]);
}

async function refusesUnorderedActivation()
{
  await childRequests.drop(storage.db);
  await childRequests.create(storage.db);
  await childRequests.apply(storage.db, intent, 3);
  const saved = childActivatedDataSchema.parse(activation.data);
  const data = { ...saved, firstInputPosition: saved.creationPosition };
  const outOfOrder = { ...activation, data };
  const result = childRequests.apply(storage.db, outOfOrder, 6);
  await assert.rejects(result, invalidRecord);
  assert.deepEqual(await candidates(), [queued]);
}

it('keeps the first position on retry after reopening the database', restartsBeforeRetry);
it('retains a request when creation and first input share a position', refusesUnorderedActivation);
