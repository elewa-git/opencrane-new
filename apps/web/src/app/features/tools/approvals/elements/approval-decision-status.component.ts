/** @file Show when a requester should check a lost decision reply. */

import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { ApprovalStatus } from '../../../../../../state/tools/approvals/approval-cards.types';
import { SharedStateComponent } from '../../../../elements/status/shared-state.component';

/** Offer a status check without repeating a tool decision. */
@Component({
  selector: 'oc-approval-decision-status',
  imports: [SharedStateComponent],
  template: `
    <p class="decision-status" role="status">{{ message() }}</p>
    @if (showReference()) {
      <p class="decision-reference">Reference <code>{{ reference() }}</code></p>
    }
    @if (showCheck()) {
      <oc-shared-state class="decision-state unknown-notice" [kind]="unconfirmed"
        message="Decision not confirmed"
        detail="The server did not confirm your decision. Check its status before deciding again."
        [actionBusy]="busy()" (action)="checkRequested.emit()" />
    }
  `,
  styles: `
    .decision-status { margin: 8px 0; color: var(--oc-ink-muted); font-size: 12px; }
    .decision-reference { margin: 4px 0; color: var(--oc-ink-muted); font-size: 11px; }
    code { font-family: var(--oc-font-mono); overflow-wrap: anywhere; }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ApprovalDecisionStatusComponent
{
  /** Offer a check for an uncertain decision without repeating it. */
  protected readonly unconfirmed = ApprovalStatus.Unconfirmed;
  /** Announce the latest progress of the decision. */
  readonly message = input('');
  /** Offer a read when the result is still uncertain. */
  readonly showCheck = input(false);
  /** Display a reference only when the requester can use it. */
  readonly showReference = input(false);
  /** Identify the submitted decision when asking for support. */
  readonly reference = input('');
  /** Prevent a second check while one is in progress. */
  readonly busy = input(false);
  /** Ask the parent to refresh this card. */
  readonly checkRequested = output<void>();
}
