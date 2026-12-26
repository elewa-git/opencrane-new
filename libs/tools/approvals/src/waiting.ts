/** @file Track changes to a waiting approval and check the evidence for a retry. */
import { z } from 'zod';

import type { EventStore } from '@opencrane/event-store/jetstream';
import { toolApprovalRequestedDataSchema } from '@opencrane/events-tools-approval-requests';
import { EventSource } from '@opencrane/events-envelope';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { ApprovalEventType } from '@opencrane/events-tools-approvals/decision';
import { approvalCardsSchema } from '@opencrane/protocol-tools-approvals';
import type { ApprovalCard } from '@opencrane/protocol-tools-approvals/types';

import type { ApprovalPositions, CheckedApprovalPositions, Waiting } from './requests.types.ts';
import { provedUnsent, readOriginalCallStatus } from './original-call-status.ts';

/** Check whose call is waiting before a read can expire or cancel the approval. */
function matchesRequest(request: z.infer<typeof toolApprovalRequestedDataSchema>,
  entry: Waiting, assistantId: string)
{
  return request.approvalId === entry.approvalId && request.assistantId === assistantId &&
    request.conversationId === entry.conversationId && request.turnId === entry.turnId;
}

/** Require a retry request saved by Server and an approved call. */
function isSavedRetry(last: Pick<EventEnvelope, 'type' | 'source'> | undefined,
  state: ApprovalCard['state'])
{
  const states = approvalCardsSchema.element.shape.state.enum;
  return last?.type === ApprovalEventType.RetryRequested &&
    last.source === EventSource.Server && state === states.approved;
}

/** Check again if a saved position changed or the wait has expired. */
function shouldRead(entry: Waiting, positions: ApprovalPositions)
{
  const expired = entry.expiresAt !== undefined && Date.now() >= entry.expiresAt;
  return entry.approvalHead !== positions.approvalHead ||
    entry.computerHead !== positions.computerHead ||
    entry.conversationHead !== positions.conversationHead ||
    entry.participationHead !== positions.participationHead ||
    entry.policyHead !== positions.policyHead || expired;
}

/** Remember the earlier positions to catch changes during the read. */
function rememberPositions(entry: Waiting, positions: CheckedApprovalPositions, expiresAt: string)
{
  entry.approvalHead = positions.approvalHead;
  entry.computerHead = positions.computerHead;
  entry.conversationHead = positions.conversationHead;
  entry.participationHead = positions.participationHead;
  entry.policyHead = positions.policyHead;
  entry.expiresAt = Date.parse(expiresAt);
}

/** Require a single refusal before dispatch for this same live turn. */
async function hasSavedNonDispatch(store: EventStore, silo: string,
  entry: Waiting, deadline: number)
{
  const source = { store, silo };
  const original = await readOriginalCallStatus(source, entry.approvalId, undefined, deadline);
  const attempt = original.status.attempts[0];
  return original.conversationId === entry.conversationId &&
    original.status.turnId === entry.turnId &&
    Date.parse(original.status.expiresAt) > Date.now() &&
    original.status.attempts.length === 1 &&
    provedUnsent(attempt);
}

export { matchesRequest, isSavedRetry, shouldRead,
  rememberPositions, hasSavedNonDispatch };
