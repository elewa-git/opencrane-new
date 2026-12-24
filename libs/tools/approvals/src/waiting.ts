/** @file Track changes to a waiting approval and check the evidence for a retry. */
import { z } from 'zod';

import type { EventStore } from '@opencrane/event-store';
import { toolApprovalRequestedDataSchema } from '@opencrane/events';

import { provedUnsent, readOriginalCallStatus } from './original-call-status.ts';

/** Admit only the original approval, chat and turn sent by the computer. */
const waitingSchema = z.object({
  type: z.literal('approval_waiting'),
  approvalId: z.string().regex(/^[a-f0-9]{64}$/u),
  conversationId: z.string().min(1).max(200),
  turnId: z.string().min(1).max(200),
}).strict();
/** Track saved event positions and pending checks for one waiting call. */
type Waiting = z.infer<typeof waitingSchema> & {
  /** Remember which approval event the bridge has checked. */
  approvalHead?: number;
  /** Detect a stop or a replacement of the original computer. */
  computerHead?: number;
  /** Notice a later change in the turn or conversation. */
  conversationHead?: number;
  /** Notice when the original participant loses access. */
  participationHead?: number;
  /** Detect a change in the tool permissions. */
  policyHead?: number;
  /** Select the service whose policy the bridge should watch. */
  serverId?: string;
  /** Avoid reading individual streams until some event has arrived. */
  overallHead?: number;
  /** Wait until this time in milliseconds before another read. */
  retryAt?: number;
  /** Space failed reads apart by this many milliseconds. */
  retryDelay?: number;
  /** Check expiry at this time even if no event has arrived. */
  expiresAt?: number;
  /** Keep at most one active check for each waiting call. */
  pending?: Promise<void> | undefined;
  /** Avoid sending the same outcome twice on this connection. */
  outcomeSent?: boolean;
};

/** Check whose call is waiting before a read can expire or cancel the approval. */
function matchesRequest(request: z.infer<typeof toolApprovalRequestedDataSchema>,
  entry: Waiting, assistantId: string) {
  return request.approvalId === entry.approvalId && request.assistantId === assistantId &&
    request.conversationId === entry.conversationId && request.turnId === entry.turnId;
}

/** Require a retry request saved by Server and an approved call. */
function isSavedRetry(last: { type: string; source: string } | undefined,
  state: string) {
  return last?.type === 'approval.retry_requested' &&
    last.source === 'opencrane-server' && state === 'approved';
}

/** Check again if a saved position changed or the wait has expired. */
function shouldRead(entry: Waiting, positions: {
  approvalHead: number; computerHead: number; conversationHead: number;
  participationHead: number; policyHead: number | undefined;
}) {
  const expired = entry.expiresAt !== undefined && Date.now() >= entry.expiresAt;
  return entry.approvalHead !== positions.approvalHead ||
    entry.computerHead !== positions.computerHead ||
    entry.conversationHead !== positions.conversationHead ||
    entry.participationHead !== positions.participationHead ||
    entry.policyHead !== positions.policyHead || expired;
}

/** Remember the earlier positions to catch changes during the read. */
function rememberPositions(entry: Waiting, positions: {
  approvalHead: number; computerHead: number; conversationHead: number;
  participationHead: number; policyHead: number;
}, expiresAt: string) {
  entry.approvalHead = positions.approvalHead;
  entry.computerHead = positions.computerHead;
  entry.conversationHead = positions.conversationHead;
  entry.participationHead = positions.participationHead;
  entry.policyHead = positions.policyHead;
  entry.expiresAt = Date.parse(expiresAt);
}

/** Require a single refusal before dispatch for this same live turn. */
async function hasSavedNonDispatch(store: EventStore, silo: string,
  entry: Waiting, deadline: number) {
  const original = await readOriginalCallStatus(store, silo, entry.approvalId,
    undefined, deadline);
  const attempt = original.status.attempts[0];
  return original.conversationId === entry.conversationId &&
    original.status.turnId === entry.turnId &&
    Date.parse(original.status.expiresAt) > Date.now() &&
    original.status.attempts.length === 1 &&
    provedUnsent(attempt);
}

export { waitingSchema, type Waiting, matchesRequest, isSavedRetry, shouldRead,
  rememberPositions, hasSavedNonDispatch };
