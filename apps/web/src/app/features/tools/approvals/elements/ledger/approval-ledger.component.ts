/** @file Summarise the action, account and expiry shown in an approval drawer. */

import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import type { ApprovalCard } from '@opencrane/protocol-tools-approvals/types';
import { utcDateTime } from '../../../../../../../state/presentation';

/** Explain which action the requester is deciding. */
@Component({
  selector: 'oc-approval-ledger',
  templateUrl: './approval-ledger.component.html',
  styleUrl: './approval-ledger.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ApprovalLedgerComponent
{
  /** Use the saved review of this particular action. */
  readonly card = input.required<ApprovalCard>();
  /** Identify when the current viewer requested this action. */
  readonly viewerId = input.required<string>();

  /** Show a fallback when the reviewed tool did not identify a target. */
  protected target(): string
  {
    const target = this.card().review.target;
    if (target)
      return target;
    return 'Not provided';
  }

  /** Present saved times in the same time zone as the transcript. */
  protected utcDateTime(value: string): string
  {
    return utcDateTime(value);
  }

  /** Distinguish the viewer from another member who requested the action. */
  protected requester(): string
  {
    if (this.card().requesterId === this.viewerId()) {
      return 'You';
    }
    return 'Another participant';
  }
}
