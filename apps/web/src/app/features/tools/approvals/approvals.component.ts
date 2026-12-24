import {
  ChangeDetectionStrategy, Component, ElementRef, afterEveryRender, inject,
  input, output, type OnDestroy,
} from '@angular/core';
import { personalToolChoiceSchema, type ApprovalCard } from '@opencrane/protocol';
import { ApprovalCardsStore } from '../../../../../state/tools/approvals/approval-cards.store';
import {
  ApprovalStatus, Decision,
} from '../../../../../state/tools/approvals/approval-cards.types';
import { ApprovalDrawerStore } from '../../../../../state/tools/approvals/approval-drawer.store';
import { HingeDrawerComponent } from '../../../elements/dialogs/hinge-drawer.component';
import { SharedStateComponent } from '../../../elements/status/shared-state.component';
import { ApprovalLedgerComponent } from './elements/ledger/approval-ledger.component';
import { ApprovalTerminalLineComponent } from './elements/outcome/approval-terminal-line.component';
import { ApprovalPresentation } from './elements/approval-presentation';
import { ApprovalDecisionStatusComponent } from './elements/approval-decision-status.component';
import { ApprovalFocus } from './elements/approval-focus';

@Component({
  selector: 'oc-approval-cards',
  imports: [
    HingeDrawerComponent, SharedStateComponent, ApprovalLedgerComponent, ApprovalTerminalLineComponent,
    ApprovalDecisionStatusComponent,
  ],
  templateUrl: './approvals.component.html',
  styleUrl: './approvals.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[attr.aria-busy]': 'store.loading()' },
})
export class ApprovalsComponent implements OnDestroy
{
  readonly conversationId = input.required<string>();
  readonly viewerId = input.required<string>();
  readonly stoppedTurnIds = input<string[]>([]);
  readonly waitingOnViewer = output<boolean>();

  protected readonly status = ApprovalStatus;
  protected readonly decision = Decision;
  protected readonly mode = personalToolChoiceSchema.shape.mode.enum;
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
    if (drawer && this.focus.terminalButton(drawer.approvalId)) {
      this.focus.terminalButton(drawer.approvalId)?.focus();
      return;
    }
    this.focus.requestTranscriptFocus();
  }

}
