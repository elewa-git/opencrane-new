/** @file Show a member the approval requests in a conversation. */
import { sha256Hex } from '@opencrane/events-digest';
import { approvalPersonalChoice } from '@opencrane/tools-personal-permissions';
import { toolApprovalRequestedDataSchema } from '@opencrane/events-tools-approval-requests';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { ApprovalEventType } from '@opencrane/events-tools-approvals/decision';
import type { ApprovalCard } from '@opencrane/protocol-tools-approvals/types';
import type { ApprovalCardsOptions } from './models/approval-read.model.ts';
import { readApproval } from './approvals.ts';
import { states } from './models/approval-choices.model.ts';
import { readStoredApprovalReview } from './approval-review.logic.ts';

/** Build reviews for this conversation and reject a review whose digest has changed. */
export async function approvalCards(store: EventStore, silo: string, conversationId: string,
  memberId: string, options: ApprovalCardsOptions): Promise<ApprovalCard[]> {
  const now = options.now ?? new Date();
  const deadline = options.deadline ?? Infinity;
  const readOptions = { now, deadline, conversationHistory: options.conversationHistory,
    deferInvalidation: options.readOnly === true };
  const ids: string[] = [];
  for (const { event } of options.approvalRows) {
    if (event.silo !== silo || event.type !== ApprovalEventType.Requested)
      continue;
    const request = toolApprovalRequestedDataSchema.parse(event.data);
    // Withhold other people's reviews when reading a shared child.
    if (options.requesterOnly && request.requesterId !== memberId) continue;
    if (request.conversationId === conversationId) ids.push(request.approvalId);
  }
  const cards: ApprovalCard[] = [];
  for (const id of ids) {
    const current = await readApproval(store, silo, id, readOptions);
    if (options.readOnly && current.invalidation) {
      current.state = current.invalidation.type === ApprovalEventType.Expired ? states.expired : states.cancelled;
      current.canRetry = false;
    }
    const { request } = current;
    const text = request.review;
    if (sha256Hex(text) !== request.reviewDigest) throw new Error('Review digest mismatch');
    const card = approvalCard(current, memberId, text);
    if (card.canDeny) {
      card.personalChoice = await approvalPersonalChoice(store, silo, request);
    }
    cards.push(card);
  }
  return cards;
}

/** Offer actions only to the requester and withhold approval when details are missing. */
function approvalCard(current: Awaited<ReturnType<typeof readApproval>>, memberId: string,
  text: string): ApprovalCard {
  const { request, state, canRetry, requestedAt, decidedAt, usedAt, endedAt,
    cancelReason, uses, toolReplied } = current;
  const canDeny = memberId === request.requesterId && state === states.requested;
  const missingFields = request.missingFields ?? [];
  const canApprove = canDeny && missingFields.length === 0;
  const review = readStoredApprovalReview(text);
  const card = { requestedAt, decidedAt, usedAt, endedAt, cancelReason, uses, canApprove,
    canDeny, canRetry: canRetry && memberId === request.requesterId, toolReplied,
    missingFields, approvalId: request.approvalId, conversationId: request.conversationId,
    turnId: request.turnId,
    requesterId: request.requesterId,
    expiresAt: request.expiresAt, state, stepUp: request.stepUp, canDecide: canApprove, review };
  return card;
}
