/** @file Match checked approval cards to the last choice made during this visit. */

import type { ApprovalCard } from '@opencrane/protocol-tools-approvals/types';

import { ApprovalStatus, CardState, type Decision, type LocalState } from './approval-cards.types';

/** Separate cards that no longer request a decision. */
function isTerminal(card: ApprovalCard): boolean
{
  return card.state !== CardState.requested;
}

/** Identify the cards that still need a decision. */
function isRequested(card: ApprovalCard): boolean
{
  return card.state === CardState.requested;
}

/** Keep open requests closest to the composer without reordering either group. */
export function orderedApprovalCards(cards: ApprovalCard[]): ApprovalCard[]
{
  const terminal = cards.filter(isTerminal);
  const pending = cards.filter(isRequested);
  return [...terminal, ...pending];
}

/** Match a pending choice to the latest card with the same id. */
export function findApprovalCard(cards: ApprovalCard[], approvalId: string): ApprovalCard | undefined
{
  for (const card of cards) {
    if (card.approvalId === approvalId)
      return card;
  }
  return undefined;
}

/** Tell the requester which missing details prevent approval. */
export function missingFieldReason(card: ApprovalCard): string
{
  const names = card.missingFields ?? [];
  return `Approve is unavailable. Missing reviewed fields: ${names.join(', ')}. `
    + 'Ask the assistant again with these details.';
}

/** Require the requester and respect the explicit denial permission when present. */
export function canDenyCard(card: ApprovalCard, viewerId: string): boolean
{
  return card.requesterId === viewerId && (card.canDeny ?? card.canDecide);
}

/** Keep unresolved choices across reads until a new result can replace them. */
export function localStatesAfterRead(
  cards: ApprovalCard[],
  currentStates: Record<string, LocalState>,
  viewerId: string,
): Record<string, LocalState>
{
  const nextStates: Record<string, LocalState> = {};
  for (const card of cards) {
    const state = currentStates[card.approvalId];
    if (card.state !== CardState.requested || !state)
      continue;
    if (state.kind === ApprovalStatus.Conflict) {
      nextStates[card.approvalId] = conflictStateAfterRead(
        canDenyCard(card, viewerId), state.decision,
      );
      continue;
    }
    if (keepStateAfterRead(state))
      nextStates[card.approvalId] = state;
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
): string | undefined
{
  for (const card of oldCards) announcedIds.add(card.approvalId);
  if (firstRead) {
    for (const card of cards) announcedIds.add(card.approvalId);
    return undefined;
  }
  for (const card of cards) {
    if (card.state !== CardState.requested || !canDenyCard(card, viewerId))
      continue;
    if (announcedIds.has(card.approvalId))
      continue;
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
): boolean
{
  for (const card of cards) {
    if (card.state !== CardState.requested || !canDenyCard(card, viewerId))
      continue;
    if (card.turnId && stoppedTurnIds.includes(card.turnId))
      continue;
    const state = states[card.approvalId];
    if (state?.kind === ApprovalStatus.Submitting || state?.kind === ApprovalStatus.Recorded
      || state?.kind === ApprovalStatus.Unconfirmed || state?.kind === ApprovalStatus.Conflict)
      continue;
    return true;
  }
  return false;
}

/** Distinguish two visits to the same conversation. */
export function isCurrentConversation(
  conversationId: string,
  currentConversationId: string,
  version: number,
  currentVersion: number,
): boolean
{
  return conversationId === currentConversationId && version === currentVersion;
}

/** Interpret the latest card without automatically submitting the decision again. */
export function checkedState(
  current: LocalState | undefined,
  card: ApprovalCard | undefined,
): LocalState | undefined
{
  if (current?.kind !== ApprovalStatus.Unconfirmed)
    return undefined;
  if (card?.state === CardState.requested) {
    return { kind: ApprovalStatus.StillOpen, decision: current.decision };
  }
  return undefined;
}

/** Keep a pending decision locked while the saved result is still uncertain. */
function keepStateAfterRead(state: LocalState): boolean
{
  // Keep changes locked until the server confirms the latest decision status.
  return state.kind === ApprovalStatus.Submitting || state.kind === ApprovalStatus.Recorded
    || state.kind === ApprovalStatus.Unconfirmed || state.kind === ApprovalStatus.StepUp
    || state.kind === ApprovalStatus.StillOpen || state.kind === ApprovalStatus.ConflictStillOpen;
}

/** Allow a fresh decision only when a read confirms the request is open. */
function conflictStateAfterRead(
  canDecide: boolean,
  decision: Decision,
): LocalState
{
  if (canDecide)
    return { kind: ApprovalStatus.ConflictStillOpen, decision };
  return { kind: ApprovalStatus.NotDecidable, decision };
}

/** Preserve unresolved choices while private approval details are hidden. */
export function statesDuringAccessCheck(
  states: Record<string, LocalState>,
): Record<string, LocalState>
{
  const retained: Record<string, LocalState> = {};
  for (const [approvalId, state] of Object.entries(states)) {
    if (state.kind === ApprovalStatus.Submitting || state.kind === ApprovalStatus.Unconfirmed
      || state.kind === ApprovalStatus.Conflict) {
      retained[approvalId] = state;
    }
  }
  return retained;
}
