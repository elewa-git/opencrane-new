/** @file Show the monthly spending reported for the current member. */

import {
  ChangeDetectionStrategy, Component, input, output, type OnChanges, type OnDestroy,
} from '@angular/core';
import { AccountNotice } from '../../../../../../state/account/account.types';
import { AccountBudgetStore } from '../../../../../../state/account/account-budget.store';
import { WebSocketService } from '../../../../../../state/connection/websocket.store';
import { ConnectionState } from '../../../../../../state/connection/websocket.types';
import { SharedStateComponent } from '../../../../elements/status/shared-state.component';
import { money } from '../../../../../../state/models/spending-money';

const dateFormat = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC',
});

/** Open a live budget card and close its private connection when the card leaves the page. */
@Component({
  selector: 'oc-account-budget',
  imports: [SharedStateComponent],
  providers: [WebSocketService],
  templateUrl: './account-budget.component.html',
  styleUrl: './account-budget.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AccountBudgetComponent implements OnChanges, OnDestroy
{
  /** Ask the page to check membership again after a refused subscription. */
  readonly accessRefused = output<void>();
  /** Discard the previous member’s figures when this identity changes. */
  readonly memberId = input<string>();
  protected readonly store = new AccountBudgetStore(
    this.memberId, this.accessRefused.emit.bind(this.accessRefused),
  );

  /** Supply the same live amount to the usage button and the open card. */
  readonly budget = this.store.budget;
  /** Use the same connection states when showing a retry. */
  protected readonly connection = ConnectionState;
  /** Use the same access and read outcomes as the profile. */
  protected readonly notices = AccountNotice;
  protected readonly money = money;

  /** Remove the old amount before showing the next member. */
  ngOnChanges(): void
  {
    this.store.clearBudget();
  }

  /** End the private subscription when the card closes. */
  ngOnDestroy(): void
  {
    this.store.close();
  }

  /** Show the reset instant in the same format as other dates on the account card. */
  protected resetDate(resetAt: string): string
  {
    return dateFormat.format(new Date(resetAt));
  }
}
