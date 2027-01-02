/** @file List visible requests and check a live retry against the original requester and chat. */
import type { StoredEvent } from '@opencrane/event-store/contract';
import { toolApprovalRequestedDataSchema } from '@opencrane/events-tools-approval-requests';
import { ApprovalEventType } from '@opencrane/events-tools-approvals/decision';
import { readEvents } from '@opencrane/projections/event-range';
import { CallRetry } from '@opencrane/protocol-tools-call-status/retry';

import { readOriginalCallStatus } from './original-call-status.ts';
import type { ApprovalReadOptions, ApprovalRequestOptions, RetainedCall } from './requests.types.ts';

/** Check that the computer still holds the call and that neither record has expired. */
async function updateLiveStatus(result: Awaited<ReturnType<typeof readOriginalCallStatus>>,
  options: ApprovalRequestOptions, logicalRequestId: string)
{
  let retained: RetainedCall | undefined;
  if (result.status.retry === CallRetry.Unknown && result.retainedComputerId) {
    try {
      retained = await options.retainedCall?.(logicalRequestId, result.assistantId,
        result.retainedComputerId);
    } catch {
      // A missing live reply cannot prove that the original call still waits.
    }
    result.status.retry = result.retryWithRetained(retained, new Date());
  }
  if (result.status.retry === CallRetry.Eligible &&
      Date.parse(result.status.expiresAt) <= Date.now()) {
    result.status.retry = CallRetry.Ended;
  }
  if (result.status.retry === CallRetry.Eligible &&
      (!retained || Date.parse(retained.expiresAt) <= Date.now())) {
    result.status.retry = CallRetry.Unknown;
  }
}

/** Find requests from the member’s first visible position up to the current end of the log. */
async function approvalRequestEvents(options: ApprovalRequestOptions, conversationId: string,
  historyPosition: number, deadline: number)
{
  const head = await options.store.head(undefined, deadline);
  const checkpoint = await options.db.query<{ sequence: string }>(
    `SELECT sequence FROM projection_checkpoints WHERE name = 'audit'`);
  const projectedSequence = Number(checkpoint.rows[0]?.sequence);
  if (!Number.isSafeInteger(projectedSequence) || projectedSequence < 0) {
    throw new Error('Audit projection position is unavailable');
  }
  const indexedEvents = await indexedApprovalEvents(options, conversationId,
    historyPosition, Math.min(projectedSequence, head), deadline);
  const tailStart = Math.max(historyPosition, projectedSequence + 1);
  const unprojectedEvents = await unprojectedApprovalEvents(options, conversationId,
    tailStart, head, deadline);
  return [...indexedEvents, ...unprojectedEvents];
}

/** Use the audit index to find requests and verify each one against its saved event. */
async function indexedApprovalEvents(options: ApprovalRequestOptions, conversationId: string,
  historyPosition: number, projectedHead: number, deadline: number)
{
  const indexed = await options.db.query<{ position: string; event_id: string }>(
    `SELECT position, event_id FROM audit_entries
      WHERE silo = $1 AND conversation_id = $2 AND metadata->>'type' = $3
        AND position >= $4 AND position <= $5 ORDER BY position`,
    [options.silo, conversationId, ApprovalEventType.Requested, historyPosition,
      projectedHead]);
  const events: StoredEvent[] = [];
  for (const reference of indexed.rows) {
    const event = await options.store.readEvent(Number(reference.position), deadline);
    requireApprovalRequestEvent(event, options.silo, conversationId, reference.event_id);
    events.push(event);
  }
  return events;
}

/** Include recent requests even when the audit index has fallen behind. */
async function unprojectedApprovalEvents(options: ApprovalRequestOptions, conversationId: string,
  tailStart: number, head: number, deadline: number)
{
  const remaining = Math.max(0, Math.ceil(deadline - performance.now()));
  const signal = AbortSignal.timeout(remaining);
  const events: StoredEvent[] = [];
  for await (const event of readEvents(options.store, tailStart, head, signal)) {
    if (!isApprovalRequestFor(event, options.silo, conversationId)) {
      continue;
    }
    events.push(event);
  }
  return events;
}

/** Keep only requests for this silo and conversation with a matching approval id. */
function isApprovalRequestFor(event: StoredEvent, silo: string, conversationId: string)
{
  if (event.event.silo !== silo || event.event.type !== ApprovalEventType.Requested) {
    return false;
  }
  const request = toolApprovalRequestedDataSchema.parse(event.event.data);
  return request.conversationId === conversationId &&
    event.event.subject === `approval-${request.approvalId}`;
}

/** Stop the listing if an index entry points to a different request. */
function requireApprovalRequestEvent(event: StoredEvent, silo: string,
  conversationId: string, eventId: string)
{
  const request = toolApprovalRequestedDataSchema.parse(event.event.data);
  if (event.event.id !== eventId || event.event.silo !== silo ||
      event.event.subject !== `approval-${request.approvalId}` ||
      event.event.type !== ApprovalEventType.Requested ||
      request.conversationId !== conversationId) {
    throw new Error('Approval history changed');
  }
}

/** Check the original requester and conversation before asking about a waiting call. */
async function approvalRetryStatus(options: ApprovalRequestOptions, approvalId: string,
  memberId: string, conversationId: string,
  readOptions: ApprovalReadOptions)
{
  const original = await readOriginalCallStatus(options, approvalId, undefined, readOptions);
  if (original.conversationId !== conversationId ||
      original.status.requesterId !== memberId) {
    return 'refused';
  }
  await updateLiveStatus(original, options, approvalId);
  if (original.status.retry !== CallRetry.Eligible) {
    return 'conflict';
  }
  return CallRetry.Eligible;
}

export { updateLiveStatus, approvalRequestEvents, approvalRetryStatus };
