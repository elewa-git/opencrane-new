import type { ApprovalCard } from '@opencrane/protocol';

export type Decision = 'approved' | 'rejected';

export type LocalState =
  | { kind: 'submitting'; decision: Decision }
  | { kind: 'recorded'; decision: Decision }
  | { kind: 'step_up'; decision: Decision }
  | { kind: 'unknown'; decision: Decision }
  | { kind: 'not_recorded'; decision: Decision }
  | { kind: 'not_decidable'; decision: Decision }
  | { kind: 'conflict'; decision: Decision }
  | { kind: 'still_open'; decision: Decision }
  | { kind: 'conflict_still_open'; decision: Decision };

/** Separate cards that no longer request a decision. */
function isTerminal(card: { state: string }): boolean {
  return card.state !== 'requested';
}

/** Identify the cards that still need a decision. */
function isRequested(card: { state: string }): boolean {
  return card.state === 'requested';
}

/** Keep open requests closest to the composer without reordering either group. */
export function orderedApprovalCards(cards: ApprovalCard[]): ApprovalCard[] {
  const terminal = cards.filter(isTerminal);
  const pending = cards.filter(isRequested);
  return [...terminal, ...pending];
}

/** Match a pending choice to the latest card with the same id. */
export function findApprovalCard(cards: ApprovalCard[], approvalId: string): ApprovalCard | undefined {
  for (const card of cards) {
    if (card.approvalId === approvalId) return card;
  }
  return undefined;
}

/** Tell the requester which missing details prevent approval. */
export function missingFieldReason(card: ApprovalCard): string {
  const names = card.missingFields ?? [];
  return `Approve is unavailable. Missing reviewed fields: ${names.join(', ')}. `
    + 'Ask the assistant again with these details.';
}

/** Require the requester and respect the explicit denial permission when present. */
export function canDenyCard(card: ApprovalCard, viewerId: string): boolean {
  return card.requesterId === viewerId && (card.canDeny ?? card.canDecide);
}

/** Keep unresolved choices across reads until a new result can replace them. */
export function localStatesAfterRead(
  cards: ApprovalCard[],
  currentStates: Record<string, LocalState>,
  viewerId: string,
): Record<string, LocalState> {
  const nextStates: Record<string, LocalState> = {};
  for (const card of cards) {
    const state = currentStates[card.approvalId];
    if (card.state !== 'requested' || !state) continue;
    if (state.kind === 'conflict') {
      nextStates[card.approvalId] = conflictStateAfterRead(
        canDenyCard(card, viewerId), state.decision,
      );
      continue;
    }
    if (keepStateAfterRead(state)) nextStates[card.approvalId] = state;
  }
  return nextStates;
}

/** Announce a new request once while it is waiting for this viewer. */
export function newRequestAnnouncement(
  oldCards: ApprovalCard[],
  cards: ApprovalCard[],
  firstRead: boolean,
  announcedIds: Set<string>,
  viewerId: string,
): string | undefined {
  for (const card of oldCards) announcedIds.add(card.approvalId);
  if (firstRead) {
    for (const card of cards) announcedIds.add(card.approvalId);
    return undefined;
  }
  for (const card of cards) {
    if (card.state !== 'requested' || !canDenyCard(card, viewerId)) continue;
    if (announcedIds.has(card.approvalId)) continue;
    announcedIds.add(card.approvalId);
    return `Approval needed: ${card.review.action}`;
  }
  return undefined;
}

/** Tell the conversation when a decision still needs the viewer's attention. */
export function hasApprovalWaitingOnViewer(
  cards: ApprovalCard[],
  states: Record<string, LocalState>,
  viewerId: string,
  stoppedTurnIds: string[],
): boolean {
  for (const card of cards) {
    if (card.state !== 'requested' || !canDenyCard(card, viewerId)) continue;
    if (card.turnId && stoppedTurnIds.includes(card.turnId)) continue;
    const state = states[card.approvalId];
    if (state?.kind === 'submitting' || state?.kind === 'recorded'
      || state?.kind === 'unknown' || state?.kind === 'conflict') continue;
    return true;
  }
  return false;
}

/** Reject a late reply for a superseded read or a different conversation. */
export function isCurrentRead(
  conversationId: string,
  currentConversationId: string,
  version: number,
  currentVersion: number,
  abortSignal?: AbortSignal,
): boolean {
  return conversationId === currentConversationId && version === currentVersion
    && !abortSignal?.aborted;
}

/** Distinguish two visits to the same conversation. */
export function isCurrentConversation(
  conversationId: string,
  currentConversationId: string,
  version: number,
  currentVersion: number,
): boolean {
  return conversationId === currentConversationId && version === currentVersion;
}

/** Interpret the latest card without automatically submitting the decision again. */
export function checkedState(
  current: LocalState | undefined,
  card: { state: string } | undefined,
): LocalState | undefined {
  if (current?.kind !== 'unknown') return undefined;
  if (card?.state === 'requested') {
    return { kind: 'still_open', decision: current.decision };
  }
  return undefined;
}

/** Keep a pending decision locked while the saved result is still uncertain. */
function keepStateAfterRead(state: LocalState): boolean {
  // Keep changes locked until the server confirms the latest decision status.
  return state.kind === 'submitting' || state.kind === 'recorded'
    || state.kind === 'unknown' || state.kind === 'step_up'
    || state.kind === 'still_open' || state.kind === 'conflict_still_open';
}

/** Allow a fresh decision only when a read confirms the request is open. */
function conflictStateAfterRead(
  canDecide: boolean,
  decision: Decision,
): LocalState {
  if (canDecide) return { kind: 'conflict_still_open', decision };
  return { kind: 'not_decidable', decision };
}

/** Preserve unresolved choices while private approval details are hidden. */
export function statesDuringAccessCheck(
  states: Record<string, LocalState>,
): Record<string, LocalState> {
  const retained: Record<string, LocalState> = {};
  for (const [approvalId, state] of Object.entries(states)) {
    if (state.kind === 'submitting' || state.kind === 'unknown'
      || state.kind === 'conflict') {
      retained[approvalId] = state;
    }
  }
  return retained;
}
