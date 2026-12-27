/** @file Record exactly which conversation close to check after a lost reply. */

import type { ChatConversation } from '@opencrane/protocol-chat-directory/types';
import type { CloseConversation } from '../direct/requests/chat-api.types';

/** Check the original close after a reload without asking the server to repeat it. */
export interface PendingClose
{
  /** Look up the result in the conversation the member reviewed. */
  conversationId: ChatConversation['conversationId'];
  /** Keep the original command id until the server confirms the outcome. */
  body: CloseConversation;
}
