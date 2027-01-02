/**
 * @file Track failed attempts to set up a side conversation and whether a retry has replaced them.
 *
 * The recovery worker leaves a failed request alone until its requester asks again.
 */
import { serverEvent } from '@opencrane/event-store-commands/server-event';
import { sha256HexOfJson } from '@opencrane/events-digest';
import { childStartFailedEventSchema, childRetryRequestedEventSchema }
  from '@opencrane/events-conversations-children/request';
import type { ChildRequest } from '@opencrane/events-conversations-children/request.types';
import type { StoredEvent } from '@opencrane/event-store/contract';
import type { ParticipationOptions as ChatOptions } from '@opencrane/people-groups/options';
import { chatHistory } from '@opencrane/conversations-writes';

/** Follow failures and matching retries for one saved request. */
export function childStartState(rows: StoredEvent[], intentEventId: string) {
  let attempt = 1;
  let failure: ReturnType<typeof childStartFailedEventSchema.parse> | undefined;
  for (const row of rows) {
    if (row.event.type === 'conversation.child_start_failed') {
      const event = childStartFailedEventSchema.parse(row.event);
      if (event.data.intentEventId === intentEventId && event.data.attempt === attempt) {
        failure = event;
      }
    } else if (row.event.type === 'conversation.child_retry_requested' && failure) {
      const event = childRetryRequestedEventSchema.parse(row.event);
      if (event.data.conversationId === failure.data.conversationId &&
          event.data.requestId === failure.data.requestId &&
          event.data.failureEventId === failure.id && event.data.attempt === attempt + 1) {
        attempt = event.data.attempt;
        failure = undefined;
      }
    }
  }
  return { attempt, failure };
}
/** Return the failure only if it still blocks the current attempt. */
export function childStartFailure(rows: StoredEvent[], intentEventId: string) {
  return childStartState(rows, intentEventId).failure;
}
/** Never mark an already active side conversation as failed. */
function requireUnactivated(row: StoredEvent) {
  if (row.event.type === 'conversation.child_activated') {
    throw new Error('Child already activated');
  }
}
/** Check the full history first and then only later events during the append. */
async function prepareActivationCheck(options: Pick<ChatOptions, 'store' | 'silo'>,
  childConversationId: string) {
  const rows = await chatHistory(options.store, options.silo, childConversationId);
  const subject = `conversation-${childConversationId}`;
  let sequence = 0;
  for (const row of rows) {
    requireUnactivated(row);
    if (row.event.subject === subject) sequence = row.sequence;
  }
  const deadline = performance.now() + 10_000;
  /** Refuse a failure record if activation has just been saved. */
  async function checkAccess() {
    // Check only later records; the event store binds this check to each conditional publish.
    for await (const row of options.store.readStream(subject, sequence + 1, deadline)) {
      requireUnactivated(row);
    }
  }
  return { deadline, checkAccess };
}
/** Record a failed attempt once without granting permission to restart. */
export async function recordChildStartFailure(options: Pick<ChatOptions, 'store' | 'silo'>,
  intentEventId: string, intent: ChildRequest, stage: 'create' | 'first_input' | 'activation',
  reason: 'access_refused' | 'conversation_closed' | 'record_changed', attempt = 1) {
  const rows = await chatHistory(options.store, options.silo, intent.conversationId);
  const current = childStartState(rows, intentEventId);
  if (current.failure || current.attempt !== attempt) return;
  const activationCheck = await prepareActivationCheck(options, intent.childConversationId);
  const subject = `conversation-${intent.conversationId}`;
  let sequence = 0;
  for (const row of rows) {
    if (row.event.subject === subject) sequence = row.sequence;
  }
  const id = `child-failure-${sha256HexOfJson([options.silo, intent.conversationId, intent.requestId, attempt])}`;
  const event = serverEvent({ id, commandId: id, subject, type: 'conversation.child_start_failed',
    silo: options.silo,
    principal: { kind: 'system', id: 'opencrane-server' },
    data: { conversationId: intent.conversationId, requestId: intent.requestId,
      childConversationId: intent.childConversationId, intentEventId, attempt, stage, reason } });
  // Save the outcome even after close. This grants no permission to resume the child.
  const command = { event, expectedSequence: sequence, historyChecked: true as const,
    ...activationCheck };
  const result = await options.store.append(command);
  if (result.status !== 'appended') throw new Error('Child failure outcome unavailable');
}
