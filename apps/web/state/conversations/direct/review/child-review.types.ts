/** @file Describe the selected source message and the assistant request awaiting confirmation. */

import type { ChatConversation } from '@opencrane/protocol-chat-directory/types';
import type { ChatRow } from '@opencrane/protocol-chat-feed/types';
import type { childReviewResponseSchema } from '@opencrane/protocol-conversations-children';
import type { z } from 'zod';
import type { Colleague } from '../recipients/recipient-picker.types';

/** Retain the exact audience and payment terms in the signed review. */
export type ReviewedChild = z.output<typeof childReviewResponseSchema>;

/** Keep only the references a member needs to check an uncertain child request. */
export interface PendingChild
{
  /** Clear the saved request when the signed-in member changes. */
  memberId: Colleague['memberId'];
  /** Check the status under the parent conversation. */
  conversationId: ChatConversation['conversationId'];
  /** Remember which message the member selected. */
  sourceMessageId: ChatRow['id'];
  /** Reuse the original request id after a lost reply. */
  requestId: ReviewedChild['requestId'];
}

/** Tell the composer why a member cannot choose an assistant yet. */
export const ChildAssistantState = {
  /** The group has just opened or the member asked for another check. */
  Loading: 'loading',
  /** The current list may be empty. */
  Ready: 'ready',
  /** Offer a retry without showing an earlier list. */
  Failed: 'failed',
} as const;

/** Use the displayed state of the assistant list independently of a pending child request. */
export type ChildAssistantState = typeof ChildAssistantState[keyof typeof ChildAssistantState];
