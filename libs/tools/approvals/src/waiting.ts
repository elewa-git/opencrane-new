/** @file Track changes to a waiting approval and check the evidence for a retry. */
import { z } from 'zod';

import type { EventStore } from '@opencrane/event-store';
import { toolApprovalRequestedDataSchema } from '@opencrane/events';
import { originalCallStatusSchema } from '@opencrane/protocol-tools-call-status';

import type { ApprovalPositions, CheckedApprovalPositions, Waiting } from './requests.types.ts';
import { provedUnsent, readOriginalCallStatus } from './original-call-status.ts';

const maximumIdLength = 200;
const request = toolApprovalRequestedDataSchema.shape;
const approvalId = originalCallStatusSchema.shape.approvalId;

/** Admit only the original approval, chat and turn sent by the computer. */
const waitingSchema = z.strictObject({
  type: z.literal('approval_waiting'),
  approvalId,
  conversationId: request.conversationId.max(maximumIdLength),
  turnId: request.turnId.max(maximumIdLength),
});

/** Check whose call is waiting before a read can expire or cancel the approval. */
function matchesRequest(request: z.infer<typeof toolApprovalRequestedDataSchema>,
  entry: Waiting, assistantId: string)
{
  return request.approvalId === entry.approvalId && request.assistantId === assistantId &&
    request.conversationId === entry.conversationId && request.turnId === entry.turnId;
}

/** Require a retry request saved by Server and an approved call. */
function isSavedRetry(last: { type: string; source: string } | undefined,
  state: string)
{
  return last?.type === 'approval.retry_requested' &&
    last.source === 'opencrane-server' && state === 'approved';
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

export { waitingSchema, matchesRequest, isSavedRetry, shouldRead,
  rememberPositions, hasSavedNonDispatch };
