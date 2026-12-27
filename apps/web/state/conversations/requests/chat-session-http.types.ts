/** @file Describe the checked requests and replies for chats with an assistant. */

import { chatMessageRefusalSchema } from '@opencrane/protocol-chat-changes';
import type { ChatContext } from '@opencrane/protocol-chat-context/types';
import { ConversationMode } from '../list/conversation-list.types';
import type { PendingChatMessage } from './pending-message.types';

/** Distinguish an unfinished welcome from a refused personal plan when sending a message. */
export const ChatMessageRefusal = chatMessageRefusalSchema.shape.reason.enum;

/** Show a signed-in display name without changing the checked chat context. */
export type ChatIdentity = {
  /** Use Server’s membership and assignment for the current session. */
  context: ChatContext;
  /** Show the member’s name or the fallback for their own messages. */
  displayName: string;
};

/** Find an earlier command in the conversation where it was submitted. */
export type SavedChatCommand = {
  /** Reuse the original id when checking a missing acknowledgement. */
  id: string;
  /** Restrict the lookup to the selected conversation. */
  conversationId: string;
};

/** Keep the command id and turn together when a member stops an answer. */
export interface StopChatCommand
{
  /** Reuse this id to look up a lost reply. */
  id: string;
  /** Stop only the turn that was visible at the time of the click. */
  stopTurnId: string;
}

/** Start a chat for the selected assistant or the member's default. */
interface StartChatCommand
{
  id: string;
  conversationId: string;
  assistantId: string | null;
  mode: typeof ConversationMode.Assistant;
}

/** The conversation id for a message belongs in the request path. */
export type ChatCommand =
  | StartChatCommand
  | StopChatCommand
  | Omit<PendingChatMessage, 'conversationId'>;

/** Tell a queued failure apart from a send whose receipt may still arrive. */
export const ChatSendFailure = {
  /** No saved send has been confirmed. Keep the draft ready to retry. */
  Unsent: 'unsent',
  /** The write may have succeeded. Look up the same command before sending again. */
  Unconfirmed: 'unknown',
} as const;

/** Use only the failure states that the chat screen knows how to recover. */
export type SendFailure = typeof ChatSendFailure[keyof typeof ChatSendFailure] | undefined;
