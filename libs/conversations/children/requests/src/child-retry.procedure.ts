/** @file Let the requester try again after a side conversation failed to start. */
import { sha256HexOfJson } from '@opencrane/events-digest';
import { childRetryInputSchema } from '@opencrane/protocol-conversations-children';
import type { StoredEvent } from '@opencrane/event-store/contract';
import {
  childRequestedEventSchema,
  childRetryRequestedEventSchema,
  childRetryRequestedDataSchema,
} from '@opencrane/events-conversations-children/request';
import type { ChildRequest } from '@opencrane/events-conversations-children/request.types';
import { chatHistory } from '@opencrane/conversations-writes';

import { childStartState } from './child-failure.ts';
import type { ChildRequestOptions as Options, ChildWrite } from './child-requests.types.ts';
import { ChildRequestChanged, ChildRequestRace, refused } from './child-request-refusals.logic.ts';
import { load } from './child-request-source.procedure-step.ts';
import { check } from './child-request-access.procedure-step.ts';
import { savedIntent, verifySaved } from './saved-child-request.logic.ts';
import { save } from './child-requests.ts';

/** Read the saved outcome again if another process saved the retry first. */
export async function retryChildRequest<Body>(options: Options, memberId: string,
  conversationId: string, requestId: string, value: Body) {
  try {
    return await saveRetry(options, memberId, conversationId, requestId, value);
  } catch (error) {
    if (!(error instanceof ChildRequestRace)) throw error;
    return saveRetry(options, memberId, conversationId, requestId, value);
  }
}

/** Allow one new attempt per saved failure, up to three attempts in total. */
async function saveRetry<Body>(options: Options, memberId: string,
  conversationId: string, requestId: string, value: Body) {
  const retry = childRetryInputSchema.parse(value);
  const intent = await retryIntent(options, memberId, conversationId, requestId);
  /** Identify the person named in the original join. */
  function participantId(join: ChildRequest['initialJoins'][number]) {
    return join.participantId;
  }
  const participantIds = intent.initialJoins.map(participantId);
  const input = { conversationId, requestId, participantIds,
    sourceMessageId: intent.sourceMessageId, assistantId: intent.assistantId,
    payingGroupId: intent.payingGroupId, allowanceBoundCents: intent.allowanceBoundCents };
  const loaded = await load(options, memberId, input);
  const saved = savedIntent(options, memberId, loaded);
  const retrying = { ...loaded, failed: false };
  const checked = await check(options, memberId, retrying, [memberId]);
  const id = `child-retry-${sha256HexOfJson([options.silo, conversationId, requestId, retry.retryId])}`;
  const subject = `conversation-${conversationId}`;
  let previous: StoredEvent | undefined;
  for (const row of loaded.rows) {
    if (row.event.type !== 'conversation.child_retry_requested') continue;
    const event = childRetryRequestedEventSchema.parse(row.event);
    if (event.data.requestId !== requestId) continue;
    if (event.data.retryId === retry.retryId) {
      const data = { ...event.data, ...retry, conversationId, requestId };
      const expected = { ...event, id, commandId: id, data, subject, silo: options.silo,
        principal: { kind: 'human' as const, id: memberId } };
      verifySaved(row, expected);
      return data;
    }
    if (event.data.failureEventId === retry.failureEventId) previous = row;
  }
  const current = childStartState(loaded.rows, saved.row.event.id);
  const failed = current.failure;
  if (previous && !failed) {
    const receipt = childRetryRequestedDataSchema.parse(previous.event.data);
    if (receipt.attempt === current.attempt) return receipt;
  }
  if (!failed || failed.id !== retry.failureEventId || failed.data.attempt >= 3) {
    throw new ChildRequestChanged('Child retry unavailable');
  }
  const data = { conversationId, requestId, ...retry, attempt: failed.data.attempt + 1 };
  const write: ChildWrite = {
    id, subject, type: 'conversation.child_retry_requested', data,
    sequence: loaded.sequence, fresh: checked.fresh,
  };
  const receipt = await save(options, memberId, write);
  return childRetryRequestedDataSchema.parse(receipt.event.data);
}

/** Find the original request without exposing another member’s choices. */
async function retryIntent(options: Options, memberId: string,
  conversationId: string, requestId: string) {
  const rows = await chatHistory(options.store, options.silo, conversationId);
  let intent: ChildRequest | undefined;
  for (const row of rows) {
    if (row.event.type !== 'conversation.child_requested') continue;
    const event = childRequestedEventSchema.parse(row.event);
    if (event.data.requestId === requestId) intent = event.data;
  }
  if (!intent || intent.createdBy !== memberId) refused();
  return intent;
}
