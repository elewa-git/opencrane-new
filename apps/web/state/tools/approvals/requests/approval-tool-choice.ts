/** @file Save a reviewed personal tool rule only when this request permits it. */

import { personalToolChoiceSchema } from '@opencrane/protocol-tools-permissions';
import type { ApprovalCard } from '@opencrane/protocol-tools-approvals/types';
import { appendReceiptSchema } from '@opencrane/protocol-record-receipts';
import { approvalTimeoutMs } from './approval-read-signal';
import { LastingChoice } from '../approval-cards.types';

/** Require an eligible personal connection for a lasting tool choice. */
export function canSaveApprovalToolChoice(card: ApprovalCard, mode: LastingChoice)
{
  const choice = card.personalChoice;
  return choice !== undefined && (mode === LastingChoice.Block || choice.canAllowAlways);
}

/** Save the reviewed choice against its original sequence and check the receipt. */
export async function saveApprovalToolChoice(card: ApprovalCard, mode: LastingChoice)
{
  const choice = card.personalChoice;
  if (!choice || !canSaveApprovalToolChoice(card, mode)) {
    throw new Error('Tool choice unavailable');
  }
  const command = { toolName: card.review.tool, mode, expectedSequence: choice.sequence,
    commandId: crypto.randomUUID() };
  const headers = { 'content-type': 'application/json' };
  const checked = personalToolChoiceSchema.parse(command);
  const request = { method: 'POST', headers, body: JSON.stringify(checked),
    signal: AbortSignal.timeout(approvalTimeoutMs) };
  const url = `/api/my/tools/${encodeURIComponent(choice.serverId)}/permissions`;
  const response = await fetch(url, request);
  if (response.ok) {
    appendReceiptSchema.parse(await response.json());
  }
  return response;
}
