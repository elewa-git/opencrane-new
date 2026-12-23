import type {
  ChatConversation, ChatRow, childRequestStatusSchema, childReviewResponseSchema,
} from '@opencrane/protocol';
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

/** Distinguish the child states that give the member a definite answer. */
export const ChildRequestState = {
  /** The request is waiting for its assistant. */
  Queued: 'queued',
  /** The server recorded that the request failed. */
  Failed: 'failed',
} as const satisfies Record<string, z.output<typeof childRequestStatusSchema>['state']>;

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
