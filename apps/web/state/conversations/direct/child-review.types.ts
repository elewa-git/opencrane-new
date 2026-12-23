import type { ChatConversation, ChatRow, childReviewResponseSchema } from '@opencrane/protocol';
import type { z } from 'zod';
import type { Colleague } from '../recipient-picker.types';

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
