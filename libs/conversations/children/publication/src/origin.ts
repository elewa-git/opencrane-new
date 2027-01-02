/**
 * @file Link a side conversation back to the parent message it came from.
 *
 * The chat route shows the link only when the member may also read the parent. Otherwise it says
 * the origin is restricted without naming it.
 */
import { z } from 'zod';
import { conversationCreatedDataSchema } from '@opencrane/events-conversations-membership';
import { readEventAt } from '@opencrane/event-store-reads-positions/at';
import { chatOriginSchema } from '@opencrane/protocol-conversations-children/origin';
import { ChatRefused, isChatRefused } from '@opencrane/conversations-participation/chat-refusals';
import { conversationParticipation } from '@opencrane/conversations-participation/access';
import {
  ParticipationApplying as ChatAccessApplying,
} from '@opencrane/conversations-participation/refusals';
import type { ParticipationOptions as ChatOptions } from '@opencrane/people-groups/options';
import { summary } from '@opencrane/conversations-history-public/list-summary';

const sourceIdentity = z.object({ conversationId: z.string() });

/** Find the original side conversation and reject a mismatched silo or ID. */
async function creation(options: ChatOptions, conversationId: string, deadline: number) {
  const subject = `conversation-${conversationId}`;
  for await (const row of options.store.readStream(subject, 1, deadline)) {
    if (row.event.silo !== options.silo || row.event.type !== 'conversation.created') break;
    const parsed = conversationCreatedDataSchema.safeParse(row.event.data);
    if (!parsed.success || parsed.data.conversationId !== conversationId) break;
    if (!('contextKind' in parsed.data)) break;
    return parsed.data;
  }
  throw new ChatRefused('Conversation refused');
}

/** Check both conversations and the exact saved message before reading its title. */
async function readOrigin(options: ChatOptions, memberId: string, conversationId: string)
{
  // Load saved references before the short access checks. Return no conversation prose here.
  const deadline = performance.now() + 10_000;
  const child = await creation(options, conversationId, deadline);
  const origin = child.origin;
  const subject = `conversation-${origin.parentConversationId}`;
  const source = await readEventAt(options.store, subject, origin.sourcePosition, deadline);
  await conversationParticipation(options, memberId, conversationId);
  let parent;
  try {
    parent = await conversationParticipation(options, memberId, origin.parentConversationId);
  } catch (error) {
    if (error instanceof Error && (isChatRefused(error) || error instanceof ChatAccessApplying)) {
      return { status: 'restricted' as const };
    }
    throw error;
  }
  const identity = sourceIdentity.safeParse(source?.event.data);
  if (!source || source.event.id !== origin.sourceMessageId ||
      source.event.type !== 'message.posted' || source.event.silo !== options.silo ||
      !identity.success || identity.data.conversationId !== origin.parentConversationId ||
      source.sequence < parent.historyPosition) {
    return { status: 'restricted' as const };
  }
  // Read the visible title only after checking both chats and the exact source.
  const display = await summary(options, origin.parentConversationId,
    parent.created.mode, parent.historyPosition);
  return { status: 'linked' as const, parentConversationId: origin.parentConversationId,
    parentTitle: display.title, sourceMessageId: origin.sourceMessageId,
    sourcePosition: origin.sourcePosition };
}

/** Return only a visible parent link and keep hidden details out of errors. */
export async function childOrigin(options: ChatOptions, memberId: string, conversationId: string)
{
  try {
    const result = await readOrigin(options, memberId, conversationId);
    return chatOriginSchema.parse(result);
  } catch (error) {
    if (error instanceof Error && (isChatRefused(error) || error instanceof ChatAccessApplying))
      throw error;
    // Keep store, database and content errors from naming a hidden parent in logs.
    // eslint-disable-next-line preserve-caught-error -- Do not retain hidden parent details.
    throw new Error('Origin unavailable');
  }
}
