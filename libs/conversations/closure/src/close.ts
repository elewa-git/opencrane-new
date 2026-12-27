/**
 * @file Close a conversation for everyone in it.
 *
 * The chat route calls this. Who may close depends on the kind of conversation, and repeating the
 * request returns the first result.
 */
import { conversationParticipation } from '@opencrane/people-access/initial-joins';
import { adminGroupCloseAccess } from './group-close-access.ts';
import { serverEvent } from '@opencrane/event-store-commands/server-event';
import { z } from 'zod';
import { memberAuthorisation } from '@opencrane/authz/members';
import { readEventAt } from '@opencrane/event-store-reads-positions/at';
import { getEventDefinition } from '@opencrane/events/event-lookup';
import { ChatRefused } from '@opencrane/conversations-participation/chat-refusals';
import { writeChatAccess } from '@opencrane/conversations-participation/access';
import type { ParticipationOptions as ChatOptions } from '@opencrane/people-groups/options';
import { ChatConflict, matchesHumanChatCommand } from '@opencrane/conversations-writes';
import { readChatCommandFacts } from '@opencrane/conversations-history-summary';
import { privateSessionCreation, requirePrivateReader } from '@opencrane/conversations-sessions-access/private';

const closeInput = z.object({ id: z.string().min(1) }).strict();
const closeData = z.object({ conversationId: z.string(), closedBy: z.string() }).strict();

/** Check that a repeated close belongs to the original member and conversation. */
export function savedCloseMatches(row: NonNullable<Awaited<ReturnType<typeof readEventAt>>>,
  commandId: string, options: ChatOptions, memberId: string, conversationId: string) {
  const event = row.event;
  const data = closeData.safeParse(event.data);
  const context = { silo: options.silo, memberId };
  return event.commandId === commandId && event.type === 'conversation.closed' &&
    matchesHumanChatCommand(event, commandId, conversationId, context) &&
    data.success && data.data.conversationId === conversationId &&
    data.data.closedBy === memberId;
}
/** Check who may close this conversation before saving or returning its result. */
async function closeAccess(options: ChatOptions, memberId: string, conversationId: string,
  creation: Awaited<ReturnType<typeof readChatCommandFacts>>['created']) {
  if (!creation) {
    throw new ChatRefused('Conversation refused');
  }
  const { created } = conversationParticipation(creation);
  // Allow this close without granting permission to read the group's content.
  if (created.mode === 'group' && created.createdBy !== memberId) {
    return adminGroupCloseAccess(options, memberId, created.createdBy);
  }
  const fresh = await writeChatAccess(options, { memberId, conversationId });
  if (fresh.mode === 'group' || fresh.contextKind === 'shared_child') {
    if (fresh.createdBy !== memberId) throw new ChatRefused('Creator required');
    const auth = memberAuthorisation(options.binding);
    const permission = await auth.conversation(memberId, conversationId, 'manage_participants');
    if (permission.status === 'unavailable') throw new Error('IAM unavailable');
    if (!permission.allowed) throw new ChatRefused('Creator required');
  } else if (fresh.mode === 'agent_session') {
    if (fresh.createdBy !== memberId) throw new ChatRefused('Requester required');
    const session = await privateSessionCreation(options, conversationId);
    fresh.include(`assistant-${session.created.assistantId}`);
    if (session.assistant.kind === 'team') {
      fresh.include(`team-${session.assistant.ownerId}`);
      await requirePrivateReader(options, memberId, session);
    }
  } else if (fresh.mode === 'direct') {
    if (!fresh.participantIds.includes(memberId)) throw new ChatRefused('Participant required');
  } else {
    throw new ChatRefused('Conversation refused');
  }
  await fresh();
  return fresh.deadline;
}

/** Save the first close and recover its position when the caller retries. */
export async function closeCommand(options: ChatOptions, memberId: string,
  conversationId: string, value: unknown) {
  const input = closeInput.parse(value);
  const subject = `conversation-${conversationId}`;
  for (let attempt = 0; attempt < 3; attempt++) {
    // Load content before the short check of streams that grant access.
    const facts = await readChatCommandFacts(options.store, options.silo, conversationId, input.id);
    let saved;
    if (facts.position !== undefined) {
      saved = await readEventAt(options.store, subject, facts.position,
        performance.now() + 10_000);
      if (!saved || !savedCloseMatches(saved, input.id, options, memberId, conversationId)) {
        throw new ChatConflict('Close id reused');
      }
    }
    const deadline = await closeAccess(options, memberId, conversationId, facts.created);
    if (saved) return { status: 'appended' as const, sequence: saved.sequence };
    if (facts.firstClose) {
      return { status: 'appended' as const, sequence: facts.firstClose.sequence };
    }
    if (facts.closed) throw new ChatConflict('Conversation already closed');
    if (!facts.created) throw new ChatRefused('Conversation refused');
    const data = { conversationId, closedBy: memberId };
    getEventDefinition('conversation.closed')!.dataSchema.parse(data);
    const event = serverEvent({ id: input.id, commandId: input.id, type: 'conversation.closed',
      subject, silo: options.silo,
      principal: { kind: 'human' as const, id: memberId },
      data });
    const command = { expectedSequence: facts.sequence, historyChecked: true as const,
      deadline, event };
    const result = await options.store.append(command);
    if (result.status === 'conflict') continue;
    if (result.status !== 'appended') return result;
    const previous = await readEventAt(options.store, subject, result.sequence,
      performance.now() + 10_000);
    if (!previous || !savedCloseMatches(previous, input.id, options, memberId, conversationId)) {
      throw new ChatConflict('Close id reused');
    }
    return { status: 'appended' as const, sequence: previous.sequence };
  }
  throw new ChatConflict('Conversation changed; retry close');
}
