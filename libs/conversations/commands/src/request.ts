/** @file Check a chat request before Server checks access and saves a change. */
import { z } from 'zod';

import {
  groupConversationCommandSchema,
  maximumInitialParticipants,
  minimumGroupSize,
} from '@opencrane/events-conversations-membership/groups';
import { chatIdSchema, conversationId } from '@opencrane/events-conversations/ids';
import { ConversationMode } from '@opencrane/events-conversations/modes';
import {
  maximumMessageAttachments,
  messagePostedDataSchema,
} from '@opencrane/events-conversations-turns/messages';
import { storageSafeTextSchema } from '@opencrane/events-fields/storage-safe-text';
import { chatGptPlanOfferIdSchema } from '@opencrane/protocol-models-chatgpt/plan';
import { messageJsonSchema } from '@opencrane/protocol-json';

const id = chatIdSchema;

/** Use the text and file references checked by the message request. */
type MessageContent = Pick<z.infer<typeof messageRequest>, 'text' | 'attachmentIds'>;

/** Allow an attachment to carry the message when its text is empty. */
function hasMessageContent(input: MessageContent): boolean
{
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

/** Tell the route that a valid set of fields cannot be used for this request. */
export class InvalidChatRequest extends Error
{
}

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
