/** @file Show tool requests in a conversation and pass the viewer’s choices to approval state. */

import {
  ChangeDetectionStrategy, Component, ElementRef, afterEveryRender, inject,
  input, output, type OnDestroy,
} from '@angular/core';
import type { ApprovalCard } from '@opencrane/protocol-tools-approvals/types';
import { ApprovalCardsStore } from '../../../../../state/tools/approvals/approval-cards.store';
import {
  ApprovalStatus, CardState, Decision, LastingChoice,
} from '../../../../../state/tools/approvals/approval-cards.types';
import { ApprovalDrawerStore } from '../../../../../state/tools/approvals/approval-drawer.store';
import { OverlayPanelComponent } from '../../../elements/dialogs/overlay-panel.component';
import { SharedStateComponent } from '../../../elements/status/shared-state.component';
import { ApprovalLedgerComponent } from './elements/ledger/approval-ledger.component';
import { ApprovalTerminalLineComponent } from './elements/outcome/approval-terminal-line.component';
import { ApprovalPresentation } from './elements/approval-presentation';
import { ApprovalDecisionStatusComponent } from './elements/approval-decision-status.component';
import { ApprovalFocus } from './elements/approval-focus';

/** Keep each conversation’s review drawer and focus together with its approval cards. */
@Component({
  selector: 'oc-approval-cards',
  imports: [
    OverlayPanelComponent, SharedStateComponent, ApprovalLedgerComponent, ApprovalTerminalLineComponent,
    ApprovalDecisionStatusComponent,
  ],
  templateUrl: './approvals.component.html',
  styleUrl: './approvals.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[attr.aria-busy]': 'store.loading()' },
})
export class ApprovalsComponent implements OnDestroy
{
  /** Open the request list for this conversation. */
  readonly conversationId = input.required<string>();
  /** Offer actions only to the viewer entitled to decide. */
  readonly viewerId = input.required<string>();
  /** Hide decisions for requests whose turns have stopped. */
  readonly stoppedTurnIds = input<string[]>([]);
  /** Notify the workspace when a request needs this viewer’s attention. */
  readonly waitingOnViewer = output<boolean>();

  /** Use the saved approval state for the card and its detail drawer. */
  protected readonly saved = CardState;
  protected readonly status = ApprovalStatus;
  protected readonly decision = Decision;
  protected readonly mode = LastingChoice;
  private readonly details = new ApprovalDrawerStore();
  protected readonly drawer = this.details.current;

  private readonly focus = new ApprovalFocus(
    inject<ElementRef<HTMLElement>>(ElementRef).nativeElement,
    this.details,
  );

  protected readonly presentation: ApprovalPresentation = new ApprovalPresentation(
    this.viewerId,
    this.conversationId,
    this.localState.bind(this),
    this.orderedCards.bind(this),
  );

  protected readonly store = new ApprovalCardsStore(
    this, this.focus, this.presentation, this.details,
  );

  /** Wait until the terminal card has rendered before returning keyboard focus. */
  constructor()
  {
    afterEveryRender(this.focus.restoreFocus.bind(this.focus));
  }

  /** Stop any pending permission save from sending a follow-up decision. */
  ngOnDestroy(): void
  {
    this.store.close();
  }

  /** Give the presenter the latest choice when a poll replaces the card. */
  private localState(card: ApprovalCard)
  {
    return this.store.localState(card);
  }

  /** Use the same order for the card list and accessible expiry messages. */
  private orderedCards(): ApprovalCard[]
  {
    return this.store.orderedCards();
  }

  /** Remember the control that opened the approval details. */
  protected openDrawer(card: ApprovalCard, opener: HTMLElement): void
  {
    this.details.open(card.approvalId, opener);
  }

  /** Use the actual button as the return target for keyboard focus. */
  protected openDrawerFromEvent(card: ApprovalCard, event: MouseEvent): void
  {
    if (!(event.currentTarget instanceof HTMLElement))
      return;
    this.openDrawer(card, event.currentTarget);
  }

  /** Discard the previous selection when the drawer closes. */
  protected drawerClosed(): void
  {
    const drawer = this.drawer();
    this.details.clear();
    if (drawer?.returnFocusTo) {
      drawer.returnFocusTo.focus();
      this.focus.clearApprovalFocus();
      return;
    }
    if (drawer?.opener.isConnected) {
      drawer.opener.focus();
      return;
    }
    const result = drawer && this.focus.terminalButton(drawer.approvalId);
    if (result) {
      result.focus();
      return;
    }
    this.focus.requestTranscriptFocus();
  }

}
