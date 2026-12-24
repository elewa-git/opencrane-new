/** @file Check chat commands, guard retries and append the authorised change to the conversation. */
import { createLogger } from '@opencrane/observability';
import { logCauseSchema } from '@opencrane/observability/sanitize';
import { storageSafeTextSchema } from '@opencrane/events-fields/storage-safe-text';
import { chatGptPlanOfferIdSchema } from '@opencrane/protocol/chat';
import { messageJsonSchema } from '@opencrane/protocol-json';
import { isDeepStrictEqual } from 'node:util';
import { serverEvent } from '@opencrane/event-store';
import { AppendStatus } from '@opencrane/event-store-receipts';
import { z } from 'zod';
import { readEventAt,
  type AppendResult, type EventStore, type StoredEvent } from '@opencrane/event-store';
import { chatIdSchema, conversationId } from '@opencrane/events-conversations/ids';
import { ConversationMode } from '@opencrane/events-conversations/modes';
import {
  groupConversationCommandSchema,
  maximumInitialParticipants,
  minimumGroupSize,
} from '@opencrane/events-conversations/groups';
import { conversationCreatedDataSchema } from '@opencrane/events';
import { ConversationEventType } from '@opencrane/events/chat-event-type';
import { PrincipalKind } from '@opencrane/events-envelope';
import { data as eventFields } from '@opencrane/events-envelope/fields';
import { MessageContentType } from '@opencrane/events-conversations-turns/fields';
import {
  maximumMessageAttachments,
  messagePostedDataSchema,
} from '@opencrane/events-conversations-turns/messages';
import { getEventDefinition } from '@opencrane/events/event-lookup';
import { FileEventType, fileUploadedDataSchema } from '@opencrane/events/file-events';
import { participationClosed } from '../../participation/participation.ts';
import { chatWrite } from './write-priority.ts';
import { readChatCommandFacts } from '../history/chat-summary.ts';

const logger = createLogger('chat');
const appendOperation = 'chat.command_append';
const id = chatIdSchema;

/** Allow an attachment to carry the message when its text is empty. */
function hasMessageContent(input: { text: string; attachmentIds?: string[] | undefined }): boolean {
  return Boolean(input.text || input.attachmentIds?.length);
}

const maximumMessageLength = 32_000;
const trimmedMessage = storageSafeTextSchema.trim();
const messageText = trimmedMessage.max(maximumMessageLength);
const attachmentIds = z.array(id);
const nonEmptyAttachments = attachmentIds.min(1);
const messageAttachments = nonEmptyAttachments.max(maximumMessageAttachments);
const messageRequest = z.strictObject({
  id,
  conversationId,
  text: messageText,
  attachmentIds: messageAttachments.optional(),
  executionMode: messagePostedDataSchema.shape.executionMode,
});
const messageWithContent = messageRequest.refine(hasMessageContent);

const assistantMode = z.literal(ConversationMode.Assistant);
const assistantRequest = z.strictObject({
  id,
  conversationId,
  assistantId: id,
  mode: assistantMode.default(ConversationMode.Assistant),
  payingGroupId: id.optional(),
});
const directRequest = z.strictObject({
  id,
  conversationId,
  mode: z.literal(ConversationMode.Colleague),
  colleagueId: id,
});
const participants = z.array(id);
const groupMembers = participants.min(minimumGroupSize);
const groupRequest = z.strictObject({
  id,
  conversationId,
  mode: groupConversationCommandSchema.shape.mode,
  participantIds: groupMembers.max(maximumInitialParticipants),
  groupId: groupConversationCommandSchema.shape.groupId,
  groupSnapshotPosition: groupConversationCommandSchema.shape.groupSnapshotPosition,
});
const stopRequest = z.strictObject({ id, conversationId, stopTurnId: id });

/** Check a request to create a conversation, post a message or stop an assistant turn. */
export const chatInput = z.union([
  assistantRequest,
  directRequest,
  groupRequest,
  messageWithContent,
  stopRequest,
]);
/** Read only the fields that belong to one of the supported requests. */
type ProposedCommand = z.input<typeof chatInput>;

/** Select an assistant request before filling in the default session mode. */
type AssistantStart = Extract<ProposedCommand, { assistantId: string }>;

/** Select a post before the member's requested execution mode has been checked. */
type IncomingPost = Extract<ProposedCommand, { text: string }>;

/** Check a proposed session mode before accepting an assistant choice. */
type AssistantSubmission = Omit<AssistantStart, 'mode'> & {
  mode?: string | undefined;
};

/** Check the requested execution mode before the message can reach a Computer. */
type MessageSubmission = Omit<IncomingPost, 'executionMode'> & {
  executionMode?: string | undefined;
};

/** Accept a proposed mode from a caller before checking the whole command. */
type ChatSubmission = ProposedCommand | AssistantSubmission | MessageSubmission;

/** Keep the exact validated choices for access checks, retries and writes. */
type ChatCommand = z.infer<typeof chatInput>;
type Context = { silo: string; memberId: string; chatGptPlanRef?: string | undefined };
export class ChatConflict extends Error {}
export class InvalidChatRequest extends Error {}

/** Read the submitted fields before checking the plan choice and the command separately. */
export const chatCommandFields = z.record(z.string(), messageJsonSchema.optional());

const optionalOffer = chatGptPlanOfferIdSchema.optional();

/** Accept an explicit plan choice only on messages. Private references never come from the client. */
export function readChatCommand(
  value: z.output<typeof chatCommandFields>,
  memberId: string,
  conversationId?: string,
)
{
  const { useChatGptPlan, chatGptPlanOfferId, ...body } = value;
  if (conversationId && 'conversationId' in body) {
    throw new InvalidChatRequest('Conversation id belongs in the path');
  }
  let command = body;
  if (conversationId) {
    command = { ...body, conversationId };
  }
  const input = chatInput.parse(command);
  if ('mode' in input && conversationId) {
    throw new InvalidChatRequest('Creation belongs on the conversation route');
  }
  if ('colleagueId' in input && input.colleagueId === memberId) {
    throw new InvalidChatRequest('A direct chat needs another person');
  }
  if (!('mode' in input) && !conversationId) {
    throw new InvalidChatRequest('Conversation required');
  }
  if (useChatGptPlan !== undefined && (useChatGptPlan !== true || !('text' in input))) {
    throw new InvalidChatRequest('Invalid personal plan choice');
  }
  if (chatGptPlanOfferId !== undefined && !useChatGptPlan) {
    throw new InvalidChatRequest('Personal plan offer requires an explicit choice');
  }
  const offerId = optionalOffer.parse(chatGptPlanOfferId);
  return { input, useChatGptPlan, offerId };
}

type Store = Pick<EventStore, 'readStream' | 'append' | 'clock'>;

/** Select the event type that must match when the same command is sent again. */
function commandType(input: ChatCommand)
{
  if ('mode' in input)
    return ConversationEventType.Created;
  if ('stopTurnId' in input)
    return ConversationEventType.TurnStopRequested;
  return ConversationEventType.MessagePosted;
}

/** Reject a reused command id unless the sender and requested change match the saved event. */
function verifyRetry(
  previous: StoredEvent, input: ChatCommand, context: Context,
) {
  verifyCommandIdentity(previous, input, context);
  const data = eventFields(previous.event);
  let matches: boolean;
  if ('assistantId' in input) {
    matches = data['assistantId'] === input.assistantId &&
      (data['mode'] ?? ConversationMode.Assistant) === input.mode &&
      data['payingGroupId'] === input.payingGroupId;
  } else if ('colleagueId' in input) {
    const created = conversationCreatedDataSchema.parse(data);
    matches = created.mode === ConversationMode.Colleague && created.createdBy === context.memberId &&
      input.colleagueId !== context.memberId && created.participantIds.includes(input.colleagueId);
  } else if ('participantIds' in input) {
    matches = sameGroupCreation(data, input, context.memberId);
  } else if ('stopTurnId' in input) {
    matches = data['turnId'] === input.stopTurnId;
  } else {
    matches = sameMessageRetry(data, input, context);
  }
  if (!matches) throw new ChatConflict('Id reused');
}

/** Check that a repeated send keeps the original content, execution mode and payer. */
function sameMessageRetry(
  data: StoredEvent['event']['data'],
  input: Extract<ChatCommand, { text: string }>,
  context: Context,
): boolean {
  const saved = messagePostedDataSchema.parse(data);
  const savedIds = saved.attachmentIds ?? [];
  const requestedIds = input.attachmentIds ?? [];
  return saved.chatGptPlanRef === context.chatGptPlanRef
    && saved.utterance === input.text && saved.executionMode === input.executionMode
    && isDeepStrictEqual(savedIds, requestedIds);
}

/** Refuse to reuse an ID for a different kind of change or a different sender. */
function verifyCommandIdentity(previous: StoredEvent, input: ChatCommand, context: Context) {
  const event = previous.event;
  if (event.type !== commandType(input) ||
      !matchesHumanChatCommand(event, input.id, input.conversationId, context)) {
    throw new ChatConflict('Id reused');
  }
}

/** Match the signed-in sender, silo and conversation before returning a saved command. */
export function matchesHumanChatCommand(event: StoredEvent['event'], commandId: string,
  conversationId: string, context: Context): boolean {
  // Stop callers from treating another person's saved command as their own.
  return event.id === commandId && event.silo === context.silo &&
    event.subject === `conversation-${conversationId}` &&
    event.principal?.kind === PrincipalKind.Human && event.principal.id === context.memberId;
}

/** Compare the same group snapshot and participants regardless of their order. */
function sameGroupCreation(data: StoredEvent['event']['data'],
  input: Extract<ChatCommand, { participantIds: string[] }>, memberId: string) {
  const created = conversationCreatedDataSchema.parse(data);
  if (created.mode !== ConversationMode.Group)
    return false;
  const ids = [...input.participantIds].sort();
  const savedIds = [...created.participantIds].sort();
  return created.createdBy === memberId && created.groupId === input.groupId &&
    created.groupSnapshotPosition === input.groupSnapshotPosition &&
    isDeepStrictEqual(savedIds, ids);
}

/** Combine saved messages and separate close events in the order they occurred. */
export async function chatHistory(
  store: Pick<EventStore, 'readStream'>, silo: string, conversation: string,
  deadline = performance.now() + 10_000,
) {
  const rows: StoredEvent[] = [];
  for await (const row of store.readStream(`conversation-${conversation}`, 1, deadline)) {
    if (row.event.silo !== silo) throw new Error('Conversation silo mismatch');
    rows.push(row);
  }
  for await (const row of store.readStream(`participation-${conversation}`, 1, deadline)) {
    if (row.event.silo !== silo) throw new Error('Conversation silo mismatch');
    if (row.event.type === ConversationEventType.Closed)
      rows.push(row);
  }
  rows.sort(comparePosition);
  return rows;
}

/** Keep the order of events across the conversation and participation streams. */
function comparePosition(first: StoredEvent, second: StoredEvent) {
  return first.sequence - second.sequence;
}

/** Load command facts before the short access check, then append one event. */
export async function chatCommand(
  store: Store, context: Context,
  value: ChatSubmission, fresh?: (operation: 'retry' | 'append') => Promise<number>,
) {
  const input = chatInput.parse(value);
  const save = saveChatCommand.bind(null, store, context, input, fresh);
  if ('stopTurnId' in input) {
    return chatWrite(store, `conversation-${input.conversationId}`, 'stop', save);
  }
  return save();
}

/** Look up the original request only when the caller wants to stop a turn. */
function stoppedTurnId(input: ChatCommand) {
  if ('stopTurnId' in input) return input.stopTurnId;
  return undefined;
}

/** Check access before saving and verify the result in case another request saved the id first. */
async function saveChatCommand(
  store: Store, context: Context,
  input: ChatCommand, fresh?: (operation: 'retry' | 'append') => Promise<number>,
): Promise<AppendResult>
{
  const subject = `conversation-${input.conversationId}`;
  const requestedTurn = stoppedTurnId(input);
  const facts = await readChatCommandFacts(store, context.silo, input.conversationId,
    input.id, requestedTurn);
  if (facts.position !== undefined) {
    const previous = await readEventAt(store, subject, facts.position, performance.now() + 10_000);
    if (!previous) throw new Error('Saved command unavailable');
    verifyRetry(previous, input, context);
    await fresh?.('retry');
    return { status: AppendStatus.Appended, sequence: previous.sequence };
  }
  const closed = await participationClosed(store, context.silo, input.conversationId);
  if (closed) throw new ChatConflict('Conversation state conflict');
  validateConversation(facts, input, context);
  await verifyInputAttachments(store, context, input);
  if ('stopTurnId' in input) {
    const turn = await readEventAt(store, subject, facts.turnPosition ?? 0,
      performance.now() + 10_000);
    if (!turn || turn.event.type !== ConversationEventType.MessagePosted ||
        turn.event.principal?.id !== context.memberId)
      throw new ChatConflict('Unrequested turn');
  }
  const type = commandType(input);
  const data = commandData(input, context);
  getEventDefinition(type)!.dataSchema.parse(data);
  const event = serverEvent({
    id: input.id, commandId: input.id, type, subject,
    silo: context.silo,
    principal: { kind: PrincipalKind.Human, id: context.memberId }, data,
  });
  const deadline = await fresh?.('append');
  const command = { expectedSequence: facts.sequence, historyChecked: true as const,
    event, ...(deadline === undefined ? {} : { deadline }) };
  const result = await store.append(command);
  reportUnavailableAppend(result);
  if (result.status !== AppendStatus.Appended)
    return result;
  // Verify the saved payload because the adapter may have found a concurrent retry.
  const saved = await readEventAt(store, subject, result.sequence, performance.now() + 10_000);
  if (!saved) throw new Error('Append outcome unavailable');
  verifyRetry(saved, input, context);
  return { status: AppendStatus.Appended, sequence: saved.sequence };
}

/** Log the reason the store could not confirm a save. */
function reportUnavailableAppend(result: AppendResult)
{
  if (result.status !== AppendStatus.Unavailable)
    return;
  const err = logCauseSchema.parse(result.cause);
  const details = { err, operation: appendOperation };
  logger.error(details, 'Chat append unavailable');
}

/** Build the event with the sender and any confirmed plan supplied by the server. */
function commandData(input: ChatCommand, context: Context) {
  const conversationId = input.conversationId;
  if ('assistantId' in input) {
    const data = {
      conversationId, assistantId: input.assistantId, createdBy: context.memberId, mode: input.mode,
    };
    if (input.payingGroupId) return { ...data, payingGroupId: input.payingGroupId };
    return data;
  }
  if ('colleagueId' in input) {
    return {
      conversationId, createdBy: context.memberId, mode: input.mode,
      participantIds: [context.memberId, input.colleagueId],
    };
  }
  if ('participantIds' in input) {
    const data = { ...input, createdBy: context.memberId };
    const { id: _id, ...created } = data;
    return groupConversationCommandSchema.parse(created);
  }
  if ('stopTurnId' in input) {
    return { conversationId, turnId: input.stopTurnId, requestedBy: context.memberId };
  }
  const data = {
    conversationId,
    authorId: context.memberId,
    authorKind: PrincipalKind.Human,
    contentType: MessageContentType.Text,
    utterance: input.text,
    attachmentIds: input.attachmentIds ?? [],
    ...(context.chatGptPlanRef === undefined ? {} : { chatGptPlanRef: context.chatGptPlanRef }),
  };
  if (input.executionMode) return { ...data, executionMode: input.executionMode };
  return data;
}

/** Require distinct uploads by the sender in the same conversation. */
async function verifyAttachments(
  store: Store, context: Context, conversationId: string, attachmentIds: string[],
): Promise<void> {
  const requested = new Set(attachmentIds);
  if (requested.size !== attachmentIds.length) throw new ChatConflict('Duplicate attachment');
  const rows = await chatHistory(store, context.silo, conversationId);
  for (const row of rows) {
    if (row.event.type !== FileEventType.Uploaded)
      continue;
    const upload = fileUploadedDataSchema.parse(row.event.data);
    if (upload.conversationId !== conversationId || upload.uploadedBy !== context.memberId
      || upload.turnId || upload.screenshot) continue;
    requested.delete(upload.fileId);
  }
  if (requested.size) throw new ChatConflict('Attachment unavailable');
}

/** Read attachment history only for messages that name uploads. */
async function verifyInputAttachments(store: Store, context: Context, input: ChatCommand): Promise<void> {
  if (!('text' in input) || !input.attachmentIds) return;
  await verifyAttachments(store, context, input.conversationId, input.attachmentIds);
}

/** Refuse incompatible commands and keep personal plans in the creator's private chat. */
function validateConversation(facts: { created: StoredEvent | undefined; closed: boolean;
  position: number | undefined; sequence: number }, input: ChatCommand, context: Context) {
  if ('mode' in input) {
    if (facts.sequence) throw new ChatConflict('Conversation state conflict');
    return;
  }
  if (!facts.created || facts.closed) throw new ChatConflict('Conversation state conflict');
  const created = conversationCreatedDataSchema.parse(facts.created.event.data);
  const { memberId, chatGptPlanRef } = context;
  if (chatGptPlanRef !== undefined && (created.mode !== ConversationMode.Assistant ||
      created.createdBy !== memberId || created.payingGroupId || 'routinePreparation' in created)) {
    throw new ChatConflict('Personal plan requires your own assistant chat');
  }
  if (created.mode !== ConversationMode.Assistant) {
    if ('stopTurnId' in input || input.executionMode !== undefined) {
      throw new ChatConflict('Human conversation refused');
    }
    if (created.mode === ConversationMode.Colleague && !created.participantIds.includes(memberId)) {
      throw new ChatConflict('Direct conversation refused');
    }
  }
}
