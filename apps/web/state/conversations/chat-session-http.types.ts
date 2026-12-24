/** @file Describe the checked requests and replies for chats with an assistant. */

import type { PendingChatMessage } from './pending-message.types';

/** Keep the command id and turn together when a member stops an answer. */
export interface StopChatCommand
{
  /** Reuse this id to look up a lost reply. */
  id: string;
  /** Stop only the turn that was visible at the time of the click. */
  stopTurnId: string;
}

/** Distinguish conversations with an assistant from those between colleagues. */
export const assistantSessionMode = 'agent_session';

/** Start a chat for the selected assistant or the member's default. */
interface StartChatCommand
{
  id: string;
  conversationId: string;
  assistantId: string | null;
  mode: typeof assistantSessionMode;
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
