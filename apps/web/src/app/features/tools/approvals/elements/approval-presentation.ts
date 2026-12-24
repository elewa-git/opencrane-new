/** @file Describe an approval using the saved card and the latest browser action. */

import type { ApprovalCard } from '@opencrane/protocol';
import { utcDateTime } from '../../../../../../state/presentation';
import {
  ApprovalStatus, type LocalState,
} from '../../../../../../state/tools/approvals/approval-cards.types';
import {
  approvalTimeRows, terminalDetail, terminalUseWords, terminalWords,
} from './outcome/approval-terminal-words';
import type { ApprovalTimeRow } from './outcome/approval-terminal.types';

/** Keep visible messages and screen reader announcements in step. */
export class ApprovalPresentation
{
  private readonly viewerId: () => string;
  private readonly conversationId: () => string;
  private readonly localState: (card: ApprovalCard) => LocalState | undefined;
  private readonly cards: () => ApprovalCard[];

  /** Read the current member, conversation and cards when formatting each message. */
  constructor(
    viewerId: () => string,
    conversationId: () => string,
    localState: (card: ApprovalCard) => LocalState | undefined,
    cards: () => ApprovalCard[],
  )
  {
    this.viewerId = viewerId;
    this.conversationId = conversationId;
    this.localState = localState;
    this.cards = cards;
  }

  /** Explain whether a decision is still pending or can safely be made again. */
  statusMessage(card: ApprovalCard): string
  {
    const state = this.localState(card);
    if (!state)
      return '';
    if (state.kind === ApprovalStatus.Submitting) {
      return state.decision === 'approved' ? 'Sending your approval…' : 'Sending your denial…';
    }
    if (state.kind === ApprovalStatus.Recorded) {
      return 'Your decision was recorded. Waiting for the latest status.';
    }
    if (state.kind === ApprovalStatus.StepUp) {
      return 'Your sign-in is older than this approval allows. Signing in again doesn’t change '
        + 'what you’re approving.';
    }
    if (state.kind === ApprovalStatus.Unconfirmed)
      return 'Decision not confirmed';
    if (state.kind === ApprovalStatus.NotRecorded) {
      return 'Your decision was not recorded. You can decide again.';
    }
    if (state.kind === ApprovalStatus.NotDecidable)
      return 'You can’t decide this approval.';
    if (state.kind === ApprovalStatus.Conflict) {
      return 'The server did not confirm whether this approval is still open. Check its status.';
    }
    if (state.kind === ApprovalStatus.ConflictStillOpen) {
      return 'The server did not record your decision. The approval is still open. You can decide again.';
    }
    if (state.kind === ApprovalStatus.StillOpen) {
      return `The server shows this approval still open. You can decide again. If it fails again, `
        + `the approval closes when its turn ends or at ${utcDateTime(card.expiresAt)}.`;
    }
    return '';
  }

  /** Keep the compact heading up to date while a decision is being sent. */
  headerMessage(card: ApprovalCard): string
  {
    const state = this.localState(card);
    if (state?.kind === ApprovalStatus.Submitting)
      return this.statusMessage(card);
    if (state?.kind === ApprovalStatus.Recorded)
      return 'Decision recorded';
    return 'Approval needed';
  }

  /** Bring the requester back to this approval after signing in again. */
  signIn(card: ApprovalCard): string
  {
    const returnTo = `/workspace?conversation=${this.conversationId()}`;
    return `/auth/login?approval=${card.approvalId}&returnTo=${encodeURIComponent(returnTo)}`;
  }

  /** Identify whose request the person is reviewing. */
  drawerDescription(card: ApprovalCard): string
  {
    const requester = card.requesterId === this.viewerId() ? 'you' : 'another participant';
    return `Requested by ${requester} · expires ${utcDateTime(card.expiresAt)}`;
  }

  /** Describe the server's recorded state in everyday language. */
  stateWords(card: ApprovalCard): string
  {
    if (card.state === 'approved')
      return this.actorWords(card, 'Approved');
    if (card.state === 'outcome_unknown') {
      return `${this.actorWords(card, 'Approved')} · ${terminalUseWords(card)}`;
    }
    if (card.state === 'denied')
      return this.actorWords(card, 'Denied');
    if (card.state === 'expired')
      return 'Expired';
    if (card.state === 'cancelled')
      return terminalWords(card) ?? 'Cancelled';
    return 'Approval needed';
  }

  /** Report a tool reply only when the saved result confirms it. */
  resultMessage(card: ApprovalCard): string
  {
    if (card.toolReplied)
      return 'Done: the tool replied';
    return 'Result not confirmed';
  }

  /** Reuse the same result explanation on the card and in its details. */
  terminalDetail(card: ApprovalCard): string
  {
    return terminalDetail(card);
  }

  /** Show only the times supplied by the approval record. */
  times(card: ApprovalCard): ApprovalTimeRow[]
  {
    return approvalTimeRows(card);
  }

  /** Identify the newest expiry in the displayed order. */
  lastExpired(card: ApprovalCard): boolean
  {
    const expiredCards = this.cards().filter(item => item.state === 'expired');
    const lastExpiredCard = expiredCards.at(-1);
    return lastExpiredCard?.approvalId === card.approvalId;
  }

  /** Use the approval id to identify the decision when its reply is lost. */
  reference(card: ApprovalCard): string
  {
    return card.approvalId;
  }

  /** Announce only a decision that the refreshed card confirms. */
  decisionAnnouncement(card: ApprovalCard | undefined): string
  {
    if (card?.state === 'approved')
      return 'Approved';
    if (card?.state === 'denied')
      return 'Denied';
    return '';
  }

  /** Tell the requester apart from other people in this conversation. */
  private actorWords(card: ApprovalCard, verb: string): string
  {
    if (card.requesterId === this.viewerId())
      return `${verb} by you`;
    return `${verb} by the requester`;
  }
}
