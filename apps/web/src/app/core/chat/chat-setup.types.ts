/** @file Name the checked chat details that Welcome and the workspace can display. */

import { chatContextSchema } from '@opencrane/protocol-chat-context';
import type { ChatContext } from '@opencrane/protocol-chat-context/types';

/** Use the checked personal chat choices for both headings and guidance. */
export const issues = chatContextSchema.shape.personalChatIssue.unwrap().enum;

/** Explain only an obstacle reported for personal chat. */
export type Issue = NonNullable<ChatContext['personalChatIssue']>;

/** Offer the appropriate next step even if no organisation role was supplied. */
export type ChatRole = ChatContext['role'];
