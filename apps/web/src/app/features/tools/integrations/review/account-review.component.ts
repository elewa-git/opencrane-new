/** @file Collect the account choice during a review of tool access. */

import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import type { ToolPolicy } from '@opencrane/protocol-tools-policy/types';
import { ToolAccount, type AccountReviewChoice } from '../../../../../../state/tools/policy/tool-policy.types';

/** Offer the available account modes and eligible tools for checking a personal account. */
@Component({
  selector: 'oc-account-review',
  templateUrl: './account-review.component.html',
  styles: `fieldset { border: 1px solid var(--border, #d8d8d8); padding: 1rem;
    border-radius: .75rem; margin-block: 1rem; }
    label { display: block; min-height: 44px; margin-block: .75rem; }
    select { display: block; min-height: 44px; max-width: 100%; margin-top: .5rem; padding: .5rem; }
    p { max-width: 65ch; }`,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AccountReviewComponent
{
  protected readonly noIdentityTool = '';
  protected readonly ToolAccount = ToolAccount;

  /** Supply the policy under review, including its available tools. */
  readonly policy = input.required<ToolPolicy>();
  /** Prevent changes while the surrounding review is busy. */
  readonly disabled = input(false);
  /** Report the chosen mode or account check to the review page. */
  readonly selected = output<AccountReviewChoice>();

  /** Tell the review which account mode the administrator chose. */
  protected choose(accountMode: AccountReviewChoice['accountMode']): void
  {
    const choice = { accountMode };
    this.selected.emit(choice);
  }

  /** Offer only read-only tools with no cost for checking a personal account. */
  protected identityTools(): ToolPolicy['tools']
  {
    const tools: ToolPolicy['tools'] = [];
    for (const tool of this.policy().tools) {
      if (tool.readOnly && tool.costCents === 0) {
        tools.push(tool);
      }
    }
    return tools;
  }

  /** Report the tool selected to confirm a personal account. */
  protected identityChanged(event: Event): void
  {
    const target = event.target;
    if (!(target instanceof HTMLSelectElement)) {
      return;
    }
    const choice: AccountReviewChoice = { accountMode: ToolAccount.personal, identityTool: target.value };
    this.selected.emit(choice);
  }
}
