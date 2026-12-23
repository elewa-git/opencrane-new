import type { WritableSignal } from '@angular/core';
import type { ApprovalCard } from '@opencrane/protocol';

export interface ApprovalDrawerState {
  approvalId: string;
  opener: HTMLElement;
  open: boolean;
  returnFocusTo?: HTMLElement;
}

export class ApprovalFocus {
  private readonly root: HTMLElement;
  private focusApprovalId = '';
  private closeDrawerForApprovalId = '';
  private focusTranscriptAfterRender = false;

  /** Scope focus changes to the cards in this conversation. */
  constructor(root: HTMLElement) {
    this.root = root;
  }

  /** Check whether the focused control belongs to an open request. */
  focusedPendingCard(): boolean {
    const active = document.activeElement;
    if (!(active instanceof HTMLElement)) return false;
    const pendingCards = this.root.querySelectorAll<HTMLElement>('.approval.pending');
    for (const card of pendingCards) {
      if (card.contains(active)) return true;
    }
    return false;
  }

  /** Wait for the transcript to render before returning keyboard focus. */
  requestTranscriptFocus(): void {
    this.focusTranscriptAfterRender = true;
  }

  /** Drop saved focus requests when the conversation changes. */
  clearApprovalFocus(): void {
    this.focusApprovalId = '';
  }

  /** Return focus after a decision replaces the controls with a result. */
  focusIfTerminal(
    approvalId: string,
    fromDrawer: boolean,
    drawer: ApprovalDrawerState | undefined,
    drawerSignal: WritableSignal<ApprovalDrawerState | undefined>,
  ): void {
    if (fromDrawer && drawer?.approvalId === approvalId) {
      const returnFocusTo = this.terminalButton(approvalId);
      this.focusApprovalId = approvalId;
      if (returnFocusTo) {
        drawerSignal.set({ ...drawer, open: false, returnFocusTo });
      } else {
        this.closeDrawerForApprovalId = approvalId;
        drawerSignal.set({ ...drawer });
      }
      return;
    }
    this.focusApprovalId = approvalId;
  }

  /** Keep focus on the same request when a poll folds it. */
  focusFoldedFocusedCard(oldCards: ApprovalCard[], newCards: ApprovalCard[]): void {
    const active = document.activeElement;
    if (!(active instanceof HTMLElement)) return;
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
    if (!focusedCard) return;
    let updated: ApprovalCard | undefined;
    for (const card of newCards) {
      if (card.approvalId === focusedCard.approvalId) updated = card;
    }
    if (!updated) {
      this.requestTranscriptFocus();
      return;
    }
    if (updated.state === 'requested') return;
    this.focusApprovalId = focusedCard.approvalId;
  }

  /** Wait for Angular to render the new controls before moving focus. */
  restoreFocus(
    drawer: ApprovalDrawerState | undefined,
    drawerSignal: WritableSignal<ApprovalDrawerState | undefined>,
  ): void {
    if (this.closeDrawerForApprovalId) {
      this.closeDrawerAfterDecisionRender(drawer, drawerSignal);
      return;
    }
    if (this.focusTranscriptAfterRender) {
      this.focusTranscriptAfterRender = false;
      this.focusTranscript();
      return;
    }
    if (!this.focusApprovalId) return;
    this.terminalButton(this.focusApprovalId)?.focus();
    this.focusApprovalId = '';
  }

  /** Locate the saved result by its approval id. */
  terminalButton(approvalId: string): HTMLElement | null {
    return this.root.querySelector<HTMLElement>(
      `oc-approval-terminal-line [data-approval="${approvalId}"]`,
    );
  }

  /** Keep the drawer until the result is ready to receive focus. */
  private closeDrawerAfterDecisionRender(
    drawer: ApprovalDrawerState | undefined,
    drawerSignal: WritableSignal<ApprovalDrawerState | undefined>,
  ): void {
    const approvalId = this.closeDrawerForApprovalId;
    this.closeDrawerForApprovalId = '';
    const returnFocusTo = this.terminalButton(approvalId);
    if (!drawer || drawer.approvalId !== approvalId || !returnFocusTo) {
      drawerSignal.set(undefined);
      this.focusApprovalId = approvalId;
      return;
    }
    drawerSignal.set({ ...drawer, open: false, returnFocusTo });
  }

  /** Return to the conversation when there is no remaining approval control. */
  private focusTranscript(): void {
    const transcript = this.root.closest<HTMLElement>('.transcript');
    transcript?.focus();
  }
}
