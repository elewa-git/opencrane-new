/** @file Keep workspace destinations consistent when opening a page or returning from welcome. */

import { ConversationSection } from '../../conversations/list/conversation-section.types';

const conversations = '/workspace/conversations';

/** Use these browser addresses when displaying or opening a workspace screen. */
export const WorkspaceAddress = {
  /** Open the current member’s personal assistant. */
  Assistant: '/workspace',
  /** Open a conversation with a colleague or a group. */
  Direct: '/workspace/direct',
  /** Browse current conversations. */
  Conversations: conversations,
  /** Browse archived conversations and completed welcomes. */
  Archived: conversations + '?section=' + ConversationSection.Archived,
  /** Choose a shared assistant the member can use. */
  Shared: '/workspace/shared',
} as const;
