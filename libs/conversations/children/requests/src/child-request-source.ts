/** @file Find the parent message behind a side conversation request and check who posted it. */
import { z } from 'zod';

import { sha256Hex } from '@opencrane/events-digest';
import { childReviewInputSchema } from '@opencrane/protocol-conversations-children';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { chatIdSchema } from '@opencrane/events-conversations/ids';
import { childRequestedDataSchema } from '@opencrane/events-conversations-children/request';
import { messagePostedDataSchema } from '@opencrane/events-conversations-turns/messages';
import { chatHistory } from '@opencrane/conversations-writes';

import { childStartFailure } from './child-failure.ts';
import type { ChildRequestInput, ChildRequestOptions as Options } from './child-requests.types.ts';
import { ChildRequestChanged, refused } from './child-request-refusals.ts';

const reviewFields = childReviewInputSchema.shape;

const inputSchema = z.strictObject({
  conversationId: chatIdSchema,
  sourceMessageId: reviewFields.sourceMessageId,
  requestId: reviewFields.requestId,
  assistantId: reviewFields.assistantId,
  payingGroupId: chatIdSchema,
  participantIds: reviewFields.participantIds,
  allowanceBoundCents: reviewFields.allowanceBoundCents,
});

type Input = z.infer<typeof inputSchema>;

/** Give each stage a stable identity for the original message in this silo. */
export function stageId(options: Options, input: Input, stage: string) {
  const identity = JSON.stringify([options.silo, input.conversationId, input.sourceMessageId]);
  return `${stage}-${sha256Hex(identity)}`;
}

/** Read the parent history and identify the message before checking access. */
export async function load(options: Options, memberId: string, value: ChildRequestInput)
{
  const parsed = inputSchema.safeParse(value);
  if (!parsed.success)
    refused();
  const input = parsed.data;
  const rows = await chatHistory(options.store, options.silo, input.conversationId);
  const intentId = stageId(options, input, 'child-intent');
  let source: StoredEvent | undefined;
  let intent: StoredEvent | undefined;
  let sequence = 0;
  let closed = false;
  for (const row of rows) {
    if (row.event.type === 'conversation.closed')
      closed = true;
    if (row.event.subject === `conversation-${input.conversationId}`)
      sequence = row.sequence;
    if (row.event.id === input.sourceMessageId)
      source = row;
    if (row.event.id === intentId)
      intent = row;
    if (row.event.type === 'conversation.child_requested') {
      const previous = childRequestedDataSchema.parse(row.event.data);
      if (previous.requestId === input.requestId && previous.sourceMessageId !== input.sourceMessageId) {
        throw new ChildRequestChanged('Child request changed');
      }
    }
  }
  requireOwnSource(source, input, memberId);
  const failed = childStartFailure(rows, intentId) !== undefined;
  return { input, source, intent, sequence, failed, closed, rows };
}

/** Allow only the person who posted the human message to start a side chat. */
function requireOwnSource(source: StoredEvent | undefined, input: Input, memberId: string)
  : asserts source is StoredEvent {
  if (!source || source.event.type !== 'message.posted' ||
      source.event.subject !== `conversation-${input.conversationId}` ||
      source.event.principal?.kind !== 'human' || source.event.principal.id !== memberId) refused();
  const posted = messagePostedDataSchema.safeParse(source.event.data);
  if (!posted.success || posted.data.authorKind !== 'human' ||
      posted.data.authorId !== memberId || posted.data.conversationId !== input.conversationId) {
    refused();
  }
}

/** Hold the parent history, source message and saved request that the later checks share. */
export type Loaded = Awaited<ReturnType<typeof load>>;
