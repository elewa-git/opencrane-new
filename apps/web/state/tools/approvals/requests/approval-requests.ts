/** @file Ask Server for approval cards and verify receipts for submitted decisions. */

import {
  approvalDecisionReceiptSchema, approvalDecisionSchema,
} from '@opencrane/protocol-tools-approvals';
import type { ApprovalDecision } from '@opencrane/protocol-tools-approvals/types';
import { approvalReadSignal, approvalTimeoutMs } from './approval-read-signal';
import type { ApprovalRead } from '../approval-cards.types';

/** Only explicit refusals let the browser offer another decision after a refresh. */
export const approvalResponse = {
  /** Server rejected the submitted fields. */
  BadRequest: 400,
  /** The session has ended. */
  Unauthorized: 401,
  /** The viewer no longer has permission. */
  Forbidden: 403,
  /** The approval changed while the person was deciding. */
  Conflict: 409,
  /** A fresh sign-in is needed before approving. */
  PreconditionRequired: 428,
} as const;

/** Keep reads and decisions on the conversation that issued the token. */
function approvalsUrl(conversationId: string): string
{
  return `/api/conversations/${conversationId}/approvals`;
}

/** Keep the response unread until the store checks access and the current visit. */
export async function requestApprovalPage(read: ApprovalRead): Promise<Response>
{
  const signal = approvalReadSignal(read.abortSignal, read.purpose);
  const options = { signal };
  return fetch(approvalsUrl(read.conversationId), options);
}

/** Send once. Only a checked receipt confirms that Server saved the decision. */
export async function submitApprovalDecision(
  conversationId: string,
  csrf: string,
  command: ApprovalDecision,
): Promise<Response>
{
  const checked = approvalDecisionSchema.parse(command);
  const headers = { 'content-type': 'application/json', 'x-csrf-token': csrf };
  const request = {
    method: 'POST',
    signal: AbortSignal.timeout(approvalTimeoutMs),
    headers,
    body: JSON.stringify(checked),
  };

  const response = await fetch(approvalsUrl(conversationId), request);
  if (response.ok)
    approvalDecisionReceiptSchema.parse(await response.json());

  return response;
}
