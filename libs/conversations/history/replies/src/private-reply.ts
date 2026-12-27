/**
 * @file Check that a private reply can be shown once to the connection that saw its turn start.
 *
 * The live output route calls this before a member reads the text. A changed computer, thread or
 * conversation refuses the reply.
 */
import { z } from 'zod';
import { readRecordedContext } from '@opencrane/events-memory-context';
import { recordIdSchema as identifier } from '@opencrane/events-fields/ids';
import { approvalActivity } from '@opencrane/models-decisions-activity';

import type { TurnHistoryOptions } from '@opencrane/conversations-admission/types';
import { readChatFacts } from '@opencrane/conversations-history-summary';
import type { ReplyIdentity } from './private-reply.types.ts';

/** Require the original admitted turn and its one recorded reply before checking the reader. */
async function savedBinding(options: TurnHistoryOptions, computer: { computerId: string; assistantId: string },
  reply: ReplyIdentity, openedPosition: number) {
  const deadline = performance.now() + 10_000;
  const activity = await approvalActivity(options.store, options.silo, computer.assistantId,
    reply.conversationId, reply.turnId, deadline);
  const start = activity.computer.firstStart;
  const saved = requireAdmission(activity, computer, reply, openedPosition);
  const chat = await readChatFacts(options.store, options.silo, reply.conversationId, reply.turnId);
  if (chat.turnEnded || chat.conversationClosed || chat.memoryContext?.status !== 'loaded' ||
      chat.created?.['createdBy'] !== saved.requesterId || chat.created['contextKind']) {
    throw new Error('Reply refused');
  }
  const events = chat.memoryContext.events.values();
  const first = events.next().value;
  const binding = readRecordedContext(first ?? 'null').data;
  const expected = { ...reply, ...computer, requesterId: saved.requesterId };
  const fields = ['inputGeneration', 'generation', 'threadId', 'requesterId',
    'computerId', 'assistantId', 'conversationId', 'turnId'] as const;
  for (const field of fields) {
    if (binding[field] !== expected[field]) throw new Error('Reply refused');
  }
  let losses = 0;
  for await (const row of options.store.readStream(`conversation-${reply.conversationId}`,
    start!.sequence, deadline)) {
    if (row.event.type !== 'agent.output_lost') continue;
    const data = z.object({ turnId: z.string() }).parse(row.event.data);
    if (data.turnId === reply.turnId) losses++;
  }
  if (losses !== 1) throw new Error('Reply consumed');
  return binding;
}

/** Verify that this connection saw the private turn start on the same computer generation. */
function requireAdmission(activity: Awaited<ReturnType<typeof approvalActivity>>,
  computer: { computerId: string; assistantId: string },
  reply: Pick<ReplyIdentity, 'conversationId' | 'turnId' | 'threadId' | 'generation'>, openedPosition: number) {
  const start = activity.computer.firstStart;
  const admission = z.object({ requesterId: identifier, conversationId: z.literal(reply.conversationId),
    turnId: z.literal(reply.turnId), threadId: z.literal(reply.threadId),
    computerId: z.literal(computer.computerId), assistantId: z.literal(computer.assistantId),
    executionMode: z.literal('restricted'), sharingClass: z.never().optional() });
  const saved = admission.parse(start?.event.data);
  if (!start || start.sequence <= openedPosition || start.event.source !== 'opencrane-server' ||
      activity.computer.firstClose || activity.computer.control ||
      activity.computer.lifecycle?.event.type !== 'computer.ready') throw new Error('Reply refused');
  z.object({ computerId: z.literal(computer.computerId), generation: z.literal(reply.generation) })
    .parse(activity.computer.lifecycle?.event.data);
  return saved;
}

export { requireAdmission, savedBinding };
