/** @file Open the current plan or budget from the usage ring in the assistant workspace. */

import {
  ChangeDetectionStrategy, Component, computed, inject, input, viewChild,
} from '@angular/core';
import { chatContextSchema } from '@opencrane/protocol';
import { UsageMode } from '../../../../../../state/conversations/usage/ai-usage.types';
import { AccountBudgetComponent } from '../../../account/elements/budget/account-budget.component';
import { PlanUsageComponent } from '../../../account/elements/usage/plan-usage.component';
import { Overlay } from '../../../../elements/dialogs/overlay/overlay';
import { UsageDialogStore } from '../../../../../../state/conversations/controls/chat-controls.store';
import { AiUsage } from '../../../../../../state/conversations/usage/ai-usage';
import { UsageRecoveryComponent } from './usage-recovery.component';

const setupIssue = chatContextSchema.shape.personalChatIssue.unwrap().enum;
const usageLabels = {
  personal: 'ChatGPT plan',
  organisation: 'Organisation budget',
  remaining: '% remaining',
  used: '% used by you',
};

/** Show an accessible summary of the selected allowance and its limit. */
@Component({
  selector: 'oc-usage-toggle',
  imports: [AccountBudgetComponent, Overlay, PlanUsageComponent, UsageRecoveryComponent],
  templateUrl: './usage-toggle.component.html',
  styleUrl: './usage-toggle.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class UsageToggleComponent
{
  /** Keep payment changes unavailable after the session closes. */
  readonly closed = input.required<boolean>();
  protected readonly modes = UsageMode;
  protected readonly source = inject(AiUsage);
  protected readonly usage = new UsageDialogStore();
  protected readonly blocked = computed(this.companyLimitReached.bind(this));
  protected readonly percentage = computed(this.meterValue.bind(this));
  protected readonly label = computed(this.description.bind(this));
  private readonly account = viewChild(AccountBudgetComponent);

  /** Read the budget only after the member has opened the account panel. */
  private currentBudget()
  {
    const account = this.account();
    return account?.budget();
  }

  /** A shared limit can stop this member before they spend anything themselves. */
  private companyLimitReached(): boolean
  {
    if (this.source.mode() !== UsageMode.Organisation)
      return false;
    return this.source.assignment.plan()?.organisationLimitReached === true
      || this.source.chat.setupIssue() === setupIssue.spending || this.currentBudget()?.limitCents === 0;
  }

  /** Company receipts measure this member's spending, never the group's available balance. */
  private meterValue(): number | undefined
  {
    if (this.source.personal())
      return this.source.remaining();
    if (this.blocked() || this.source.mode() !== UsageMode.Organisation)
      return;
    const budget = this.currentBudget();
    if (!budget?.limitCents)
      return;
    return 100 * budget.usedCents / budget.limitCents;
  }

  /** Explain the source and ring without requiring colour or pointer input. */
  private description(): string
  {
    if (this.source.mode() === UsageMode.Unselected)
      return 'AI usage · Choose a model';
    const mode = this.source.personal() ? usageLabels.personal : usageLabels.organisation;
    const title = 'AI usage · ' + mode;
    if (this.blocked())
      return title + ' · limit reached';
    const value = this.percentage();
    if (value === undefined)
      return title;
    const meaning = this.source.personal() ? usageLabels.remaining : usageLabels.used;
    return title + ' · ' + Number(value.toFixed(2)) + meaning;
  }
}
