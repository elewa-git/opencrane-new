import { z } from 'zod';
import { conversationEventId } from '@opencrane/events-conversations/identity';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { readStreamSummary, type SummaryKind } from '@opencrane/event-store/stream-summary';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { memberAuthorisation } from '@opencrane/authz/members';
import { isAuthorityChanged, conversationAccessFence } from '@opencrane/authz/checks/authority';
import { envelope } from '@opencrane/event-store/model-event';
import { activeChatMember, conversationParticipation, ChatRefused } from '@opencrane/conversations-participation/access';
import type { ParticipationOptions as ChatOptions } from '@opencrane/people/group-options';
import { inheritedChildSubjects } from '@opencrane/conversations-participation/children';
import { conversationClosed } from '@opencrane/conversations-participation';
import { ChatConflict } from '@opencrane/conversations-writes';
import { readChatCommandFacts } from '@opencrane/conversations-history-summary';
import { chatParticipantCommandSchema } from '@opencrane/protocol-chat-participants';

type Input = z.infer<typeof chatParticipantCommandSchema>;
type Access = Awaited<ReturnType<typeof conversationParticipation>>;
type Commands = Map<string, number>;

/** Start a new index of participant requests for this chat. */
function emptyCommands(): Commands {
  return new Map<string, number>();
}
/** Keep the saved position so a retry can check the original change. */
function addCommand(commands: Commands, row: StoredEvent) {
  const conversationId = conversationEventId(row.event);
  if (row.event.subject !== `participation-${conversationId}`) {
    throw new Error('Participant command subject changed');
  }
  commands.set(row.event.id, row.sequence);
}
/** Count saved request IDs against the cache limit. */
function commandCount(commands: Commands) {
  return commands.size;
}
const commandsKind: SummaryKind<Commands> = {
  name: 'participant-commands', keep: 64, empty: emptyCommands, add: addCommand,
  budget: { limit: 8192, size: commandCount },
};

/** Allow invitations only in group and shared side conversations. */
function requireParticipantConversation(access: Access) {
  if (access.created.mode === 'group' || 'contextKind' in access.created) return;
  throw new ChatRefused('Group or shared child conversation required');
}

/** Require agreement to share earlier messages when inviting someone to a side chat. */
function requireHistoryReview(input: Input, access: Access) {
  if ('contextKind' in access.created) {
    if (input.action === 'add') {
      let acknowledged: unknown;
      if ('historyReleaseAcknowledged' in input) acknowledged = input.historyReleaseAcknowledged;
      z.literal(true).parse(acknowledged);
    }
  } else if ('historyReleaseAcknowledged' in input) {
    z.never().parse(input.historyReleaseAcknowledged);
  }
}

/** Show the people on the current list and the position used to review it. */
export async function participantList(options: ChatOptions, memberId: string,
  conversationId: string) {
  const access = await conversationParticipation(options, memberId, conversationId);
  requireParticipantConversation(access);
  const result = await options.db.query<{ member_id: string; display_name: string | null }>(
    'SELECT member_id, display_name FROM members WHERE silo = $1 AND member_id = ANY($2)',
    [options.silo, access.participantIds]);
  const names = new Map<string, string | null>();
  for (const row of result.rows) names.set(row.member_id, row.display_name);
  /** Keep the member visible even when their display name is missing. */
  function person(participantId: string) {
    return { memberId: participantId, displayName: names.get(participantId) ?? null };
  }
  const rows = access.participantIds.map(person);
  const creator = access.created.createdBy === memberId;
  return { rows, joinPosition: access.joinPosition, accessPosition: access.accessPosition,
    canManage: creator, canLeave: !creator };
}

/** Record who made the change and which side conversation they reviewed. */
function participantData(input: Input, memberId: string, conversationId: string,
  sharedChild: boolean) {
  let childFields;
  if (sharedChild) {
    childFields = { contextKind: 'shared_child', reviewPosition: input.expectedAccessPosition };
  }
  if (input.action === 'add') {
    const data = { conversationId, participantId: input.participantId, addedBy: memberId };
    if (childFields) return { ...data, ...childFields, joinKind: 'explicit_child' };
    return data;
  }
  let participantId = memberId;
  if (input.action === 'remove') participantId = input.participantId;
  return { conversationId, participantId, removedBy: memberId, ...childFields };
}

/** Reject an ID reused for a different chat, person or change. */
function verifyRetry(row: StoredEvent, event: EventEnvelope) {
  const previous = row.event;
  const fields = z.record(z.string(), z.unknown()).parse(previous.data);
  const wanted = z.record(z.string(), z.unknown()).parse(event.data);
  if (previous.id !== event.id || previous.silo !== event.silo ||
      previous.subject !== event.subject || previous.type !== event.type ||
      previous.principal?.kind !== 'human' || previous.principal.id !== event.principal?.id) {
    throw new ChatConflict('Participant command id reused');
  }
  for (const key of Object.keys(wanted)) {
    if (fields[key] !== wanted[key]) throw new ChatConflict('Participant command id reused');
  }
}

/** Let a member leave and reserve changes to other people for the creator. */
async function requireParticipantAction(options: ChatOptions, memberId: string,
  conversationId: string, input: Input, access: Access) {
  requireParticipantConversation(access);
  const targetId = input.action === 'leave' ? memberId : input.participantId;
  const selfRemoval = input.action !== 'add' && targetId === memberId;
  if (targetId === access.created.createdBy && input.action !== 'add') {
    throw new ChatRefused('The creator must remain in the conversation');
  }
  if (selfRemoval) return;
  if (access.created.createdBy !== memberId) throw new ChatRefused('Creator required');
  const auth = memberAuthorisation(options.binding);
  const permission = await auth.conversation(memberId, conversationId, 'manage_participants');
  if (permission.status === 'unavailable') throw new Error('IAM unavailable');
  if (!permission.allowed) throw new ChatRefused('Participant management refused');
}

/** Refuse a stale list or a change that would exceed the participant limit. */
function validateEdit(access: Access, input: Input, memberId: string) {
  if (access.accessPosition !== input.expectedAccessPosition) {
    throw new ChatConflict('Participants changed; reload before editing');
  }
  const targetId = input.action === 'leave' ? memberId : input.participantId;
  const present = access.participantIds.includes(targetId);
  if (input.action === 'add') {
    if (present || access.participantIds.length >= 97) {
      throw new ChatConflict('Participant cannot be added');
    }
  } else if (!present) {
    throw new ChatConflict('Participant is already absent');
  }
}

/** Ask for another review when membership changes during the write check. */
async function confirmParticipantAccess(fresh: Awaited<ReturnType<typeof conversationAccessFence>>) {
  try {
    await fresh();
  } catch (error) {
    if (isAuthorityChanged(error)) {
      throw new ChatConflict('Participants or membership changed; reload before editing');
    }
    throw error;
  }
}

/** Bind the participant change to the member who submitted it. */
function participantEvent(options: ChatOptions, memberId: string, conversationId: string,
  input: Input, sharedChild: boolean) {
  const subject = `participation-${conversationId}`;
  const data = participantData(input, memberId, conversationId, sharedChild);
  const type = input.action === 'add' ? 'participant.added' : 'participant.removed';
  const event = envelope(options.silo, subject, type, data, input.id);
  event.commandId = input.id;
  event.source = 'opencrane-server';
  event.principal = { kind: 'human', id: memberId };
  return event;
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
