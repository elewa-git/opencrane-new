import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import type { ToolPolicy } from '@opencrane/protocol';
import type { AccountReviewChoice } from '../../../../../../state/tools/policy/tool-policy.types';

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
export class AccountReviewComponent {
  readonly policy = input.required<ToolPolicy>();
  readonly disabled = input(false);
  readonly selected = output<AccountReviewChoice>();

  /** Tell the review which account mode the administrator chose. */
  protected choose(accountMode: 'none' | 'personal'): void {
    const choice = { accountMode };
    this.selected.emit(choice);
  }

  /** Offer only read-only tools with no cost for checking a personal account. */
  protected identityTools(): ToolPolicy['tools'] {
    const tools: ToolPolicy['tools'] = [];
    for (const tool of this.policy().tools) {
      if (tool.readOnly && tool.costCents === 0) {
        tools.push(tool);
      }
    }
    return tools;
  }

  /** Report the tool selected to confirm a personal account. */
  protected identityChanged(event: Event): void {
    const target = event.target;
    if (!(target instanceof HTMLSelectElement)) {
      return;
    }
    const choice: AccountReviewChoice = { accountMode: 'personal', identityTool: target.value };
    this.selected.emit(choice);
  }
}
