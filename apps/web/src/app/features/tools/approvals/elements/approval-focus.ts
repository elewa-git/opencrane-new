/** @file Restore keyboard focus as approval cards open, close or change. */

import type { ApprovalCard } from '@opencrane/protocol-tools-approvals/types';
import { CardState } from '../../../../../../state/tools/approvals/approval-cards.types';
import type { ApprovalDrawerStore } from '../../../../../../state/tools/approvals/approval-drawer.store';

/** Keep focus on this conversation when an approval leaves the pending list. */
export class ApprovalFocus
{
  private readonly details: ApprovalDrawerStore;
  private readonly root: HTMLElement;
  private focusApprovalId = '';
  private closeDrawerForApprovalId = '';
  private focusTranscriptAfterRender = false;

  /** Scope focus changes to the cards in this conversation. */
  constructor(root: HTMLElement, details: ApprovalDrawerStore)
  {
    this.details = details;
    this.root = root;
  }

  /** Check whether the focused control belongs to an open request. */
  focusedPendingCard(): boolean
  {
    const active = document.activeElement;
    if (!(active instanceof HTMLElement))
      return false;
    const pendingCards = this.root.querySelectorAll<HTMLElement>('.approval.pending');
    for (const card of pendingCards) {
      if (card.contains(active))
        return true;
    }
    return false;
  }

  /** Wait for the transcript to render before returning keyboard focus. */
  requestTranscriptFocus(): void
  {
    this.focusTranscriptAfterRender = true;
  }

  /** Drop saved focus requests when the conversation changes. */
  clearApprovalFocus(): void
  {
    this.focusApprovalId = '';
  }

  /** Return focus after a decision replaces the controls with a result. */
  focusIfTerminal(approvalId: string, fromDrawer: boolean): void
  {
    const drawer = this.details.current();
    if (fromDrawer && drawer?.approvalId === approvalId) {
      const returnFocusTo = this.terminalButton(approvalId);
      this.focusApprovalId = approvalId;
      if (!returnFocusTo)
        this.closeDrawerForApprovalId = approvalId;
      this.details.finish(drawer, returnFocusTo);
      return;
    }
    this.focusApprovalId = approvalId;
  }

  /** Keep focus on the same request when a poll folds it. */
  focusFoldedFocusedCard(oldCards: ApprovalCard[], newCards: ApprovalCard[]): void
  {
    const active = document.activeElement;
    if (!(active instanceof HTMLElement))
      return;
    let focusedCard: ApprovalCard | undefined;
    for (const card of oldCards) {
      const section = this.root.querySelector<HTMLElement>(
        `.approval.pending[data-approval="${card.approvalId}"]`,
      );
      if (section?.contains(active)) {
        focusedCard = card;
        break;
      }
    }
    if (!focusedCard)
      return;
    let updated: ApprovalCard | undefined;
    for (const card of newCards) {
      if (card.approvalId === focusedCard.approvalId)
        updated = card;
    }
    if (!updated) {
      this.requestTranscriptFocus();
      return;
    }
    if (updated.state === CardState.requested)
      return;
    this.focusApprovalId = focusedCard.approvalId;
  }

  /** Wait for Angular to render the new controls before moving focus. */
  restoreFocus(): void
  {
    if (this.closeDrawerForApprovalId) {
      this.closeDrawerAfterDecisionRender();
      return;
    }
    if (this.focusTranscriptAfterRender) {
      this.focusTranscriptAfterRender = false;
      this.focusTranscript();
      return;
    }
    if (!this.focusApprovalId)
      return;
    const button = this.terminalButton(this.focusApprovalId);
    button?.focus();
    this.focusApprovalId = '';
  }

  /** Locate the saved result by its approval id. */
  terminalButton(approvalId: string): HTMLElement | null
  {
    return this.root.querySelector<HTMLElement>(
      `oc-approval-terminal-line [data-approval="${approvalId}"]`,
    );
  }

  /** Keep the drawer until the result is ready to receive focus. */
  private closeDrawerAfterDecisionRender(): void
  {
    const drawer = this.details.current();
    const approvalId = this.closeDrawerForApprovalId;
    this.closeDrawerForApprovalId = '';
    const returnFocusTo = this.terminalButton(approvalId);
    if (!drawer || drawer.approvalId !== approvalId || !returnFocusTo) {
      this.details.clear();
      this.focusApprovalId = approvalId;
      return;
    }
    this.details.finish(drawer, returnFocusTo);
  }

  /** Return to the conversation when there is no remaining approval control. */
  private focusTranscript(): void
  {
    const transcript = this.root.closest<HTMLElement>('.transcript');
    transcript?.focus();
  }
}
