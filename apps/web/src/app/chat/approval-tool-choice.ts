import { personalToolChoiceReceiptSchema, type ApprovalCard } from '@opencrane/protocol';

export function canSaveApprovalToolChoice(card: ApprovalCard, mode: 'allow' | 'block') {
  const choice = card.personalChoice;
  return choice !== undefined && (mode === 'block' || choice.canAllowAlways);
}

export async function saveApprovalToolChoice(card: ApprovalCard, mode: 'allow' | 'block') {
  const choice = card.personalChoice;
  if (!choice || !canSaveApprovalToolChoice(card, mode)) {
    throw new Error('Tool choice unavailable');
  }
  const command = { toolName: card.review.tool, mode, expectedSequence: choice.sequence,
    commandId: crypto.randomUUID() };
  const headers = { 'content-type': 'application/json' };
  const request = { method: 'POST', headers, body: JSON.stringify(command),
    signal: AbortSignal.timeout(15000) };
  const url = `/api/my/tools/${encodeURIComponent(choice.serverId)}/permissions`;
  const response = await fetch(url, request);
  if (response.ok) {
    const body: unknown = await response.json();
    personalToolChoiceReceiptSchema.parse(body);
  }
  return response;
}
