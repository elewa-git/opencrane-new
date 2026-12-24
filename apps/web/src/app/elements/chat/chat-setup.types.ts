/** @file Name the checked chat details that Welcome and the workspace can display. */

import type { ChatContext } from '@opencrane/protocol';

/** Explain only an obstacle reported for personal chat. */
export type Issue = NonNullable<ChatContext['personalChatIssue']>;

/** Offer the appropriate next step even if no organisation role was supplied. */
export type ChatRole = ChatContext['role'];
