/**
 * @file Add someone to a group or shared side conversation, remove them, or let them leave.
 *
 * The server's participant route calls this. Every change is based on a list the member reviewed,
 * so a change made meanwhile by someone else sends them back to look again.
 */
import { z } from 'zod';
import { readStreamSummary } from '@opencrane/event-store-reads-summary';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { conversationAccessFence } from '@opencrane/authz-checks/authority';
import { isAuthorityChanged } from '@opencrane/authz-checks/access-changes';
import { activeChatMember } from '@opencrane/conversations-participation/active-member';
import { conversationParticipation } from '@opencrane/conversations-participation/access';
import { ChatRefused } from '@opencrane/conversations-participation/chat-refusals';
import type { ParticipationOptions as ChatOptions } from '@opencrane/people-groups/options';
import { inheritedChildSubjects } from '@opencrane/conversations-participation/children';
import { conversationClosed } from '@opencrane/conversations-participation';
import { ChatConflict } from '@opencrane/conversations-writes';
import { readChatCommandFacts } from '@opencrane/conversations-history-summary';
import { chatParticipantCommandSchema } from '@opencrane/protocol-chat-participants';
import type { Input, Commands } from './models/participant-command.model.ts';
import { commandsKind } from './saved-participant-commands.logic.ts';
import {
  requireParticipantConversation,
  requireHistoryReview,
  requireParticipantAction,
  validateEdit,
} from './participant-rules.procedure-step.ts';
import { verifyRetry, participantEvent } from './participant-event.logic.ts';

/** Ask for another review when membership changes during the write check. */
async function confirmParticipantAccess(fresh: Awaited<ReturnType<typeof conversationAccessFence>>)
{
  try {
    await fresh();
  } catch (error) {
    if (error instanceof Error && isAuthorityChanged(error)) {
      throw new ChatConflict('Participants or membership changed; reload before editing');
    }
    throw error;
  }
}

/** Recover the result of leaving a side chat without reopening it. */
async function recoverChildSelfRemoval(options: ChatOptions, memberId: string,
  conversationId: string, input: Input, previous: StoredEvent) {
  if (previous.event.type !== 'participant.removed') return;
  const fields = z.record(z.string(), z.unknown()).parse(previous.event.data);
  if (fields['contextKind'] !== 'shared_child') return;
  if (fields['participantId'] !== fields['removedBy']) return;
  if (fields['removedBy'] !== memberId) throw new ChatRefused('Conversation refused');
  await activeChatMember(options, memberId);
  const event = participantEvent(options, memberId, conversationId, input, true);
  verifyRetry(previous, event);
  // Return only the caller's saved result. Do not grant access or append another event.
  return { status: 'appended' as const, sequence: previous.sequence };
}

/** Load earlier closures before the short check for a new invitation. */
async function loadClosureForAddition(options: ChatOptions, input: Input,
  conversationId: string, deadline: number) {
  if (input.action !== 'add') return;
  await conversationClosed(options.store, options.db, options.silo, conversationId, deadline);
}

/** Check both places a close may have been saved before adding someone. */
async function requireOpenForAddition(options: ChatOptions, input: Input,
  conversationId: string, closeFacts: Awaited<ReturnType<typeof readChatCommandFacts>>,
  fresh: Awaited<ReturnType<typeof conversationAccessFence>>) {
  if (input.action !== 'add') return;
  const oldClose = await conversationClosed(options.store, options.db, options.silo,
    conversationId, fresh.deadline);
  const newClose = await contentClosedAfter(options, conversationId, closeFacts.sequence,
    fresh.deadline);
  if (closeFacts.closed || oldClose || newClose) {
    throw new ChatConflict('Conversation is closed');
  }
}

/** Apply one reviewed change or recover its saved result after a lost reply. */
export async function participantCommand(options: ChatOptions, memberId: string,
  conversationId: string, value: unknown) {
  const input = chatParticipantCommandSchema.parse(value);
  const subject = `participation-${conversationId}`;
  const deadline = performance.now() + 10_000;
  /** Find the earlier request and the position for a conditional append. */
  function commandPosition(commands: Commands, sequence: number) {
    return { previous: commands.get(input.id), sequence };
  }
  const facts = await readStreamSummary(options.store, options.silo, subject,
    commandsKind, deadline, commandPosition);
  let previous: StoredEvent | undefined;
  if (facts.previous !== undefined) {
    previous = await options.store.readEvent(facts.previous, deadline);
    const recovered = await recoverChildSelfRemoval(options, memberId, conversationId,
      input, previous);
    if (recovered) return recovered;
  }
  const access = await conversationParticipation(options, memberId, conversationId, deadline);
  requireParticipantConversation(access);
  requireHistoryReview(input, access);
  const event = participantEvent(options, memberId, conversationId, input,
    'contextKind' in access.created);
  if (previous) verifyRetry(previous, event);
  await requireParticipantAction(options, memberId, conversationId, input, access);
  // Load chat history before the short check. Only later content needs checking inside it.
  const closeFacts = await readChatCommandFacts(options.store, options.silo,
    conversationId, input.id);
  await loadClosureForAddition(options, input, conversationId, deadline);
  if (!previous) validateEdit(access, input, memberId);
  if (!previous && input.action === 'add') {
    await activeChatMember(options, input.participantId);
  }
  const subjects = [`member-${memberId}`, subject];
  subjects.push(...inheritedChildSubjects(access));
  if (!previous && input.action === 'add') subjects.push(`member-${input.participantId}`);
  const fresh = await conversationAccessFence(options.store, performance.now(), subjects);
  const current = await conversationParticipation(options, memberId, conversationId,
    fresh.deadline);
  await requireParticipantAction(options, memberId, conversationId, input, current);
  if (previous) {
    await confirmParticipantAccess(fresh);
    return { status: 'appended' as const, sequence: previous.sequence };
  }
  validateEdit(current, input, memberId);
  await requireOpenForAddition(options, input, conversationId, closeFacts, fresh);
  if (input.action === 'add') await activeChatMember(options, input.participantId, fresh);
  await confirmParticipantAccess(fresh);
  const command = { event, expectedSequence: facts.sequence, historyChecked: true as const,
    deadline: fresh.deadline };
  const result = await options.store.append(command);
  if (result.status === 'appended') {
    const saved = await options.store.readEvent(result.sequence);
    verifyRetry(saved, event);
  }
  return result;
}

/** Look for closures saved after the earlier history check. */
async function contentClosedAfter(options: ChatOptions, conversationId: string,
  position: number, deadline: number) {
  const subject = `conversation-${conversationId}`;
  for await (const row of options.store.readStream(subject, position + 1, deadline)) {
    if (row.event.silo !== options.silo || row.event.subject !== subject) {
      throw new Error('Conversation history changed');
    }
    if (row.event.type === 'conversation.closed') return true;
  }
  return false;
}
