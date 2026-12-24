import {
  ChangeDetectionStrategy, Component, computed, inject, input, signal, viewChild,
} from '@angular/core';
import { AccountBudgetComponent } from '../../account/elements/account-budget.component';
import { PlanUsageComponent } from '../../account/elements/plan-usage.component';
import { Overlay } from '../../../elements/dialogs/overlay';
import { AiUsage } from '../../../../../state/conversations/ai-usage';
import { UsageRecoveryComponent } from './usage-recovery.component';

@Component({
  selector: 'oc-usage-toggle',
  imports: [AccountBudgetComponent, Overlay, PlanUsageComponent, UsageRecoveryComponent],
  templateUrl: './usage-toggle.component.html',
  styleUrl: './usage-toggle.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class UsageToggleComponent {
  readonly closed = input.required<boolean>();
  protected readonly source = inject(AiUsage);
  protected readonly open = signal(false);
  protected readonly activated = signal(false);
  protected readonly blocked = computed(this.companyLimitReached.bind(this));
  protected readonly percentage = computed(this.meterValue.bind(this));
  protected readonly label = computed(this.description.bind(this));
  private readonly account = viewChild(AccountBudgetComponent);

  /** Start the budget feed on demand and keep the ring live while this mode stays visible. */
  protected show(): void {
    this.activated.set(true);
    this.open.set(true);
  }

  /** A shared limit can stop this member before they spend anything themselves. */
  private companyLimitReached(): boolean {
    if (this.source.mode() !== 'organisation') return false;
    return this.source.assignment.plan()?.organisationLimitReached === true
      || this.source.chat.setupIssue() === 'spending' || this.account()?.budget()?.limitCents === 0;
  }

  /** Company receipts measure this member's spending, never the group's available balance. */
  private meterValue(): number | undefined {
    if (this.source.personal()) return this.source.remaining();
    if (this.blocked() || this.source.mode() !== 'organisation') return;
    const budget = this.account()?.budget();
    if (!budget?.limitCents) return;
    return 100 * budget.usedCents / budget.limitCents;
  }

  /** Explain the source and ring without requiring colour or pointer input. */
  private description(): string {
    if (this.source.mode() === 'unselected') return 'AI usage · Choose a model';
    const mode = this.source.personal() ? 'ChatGPT plan' : 'Organisation budget';
    const title = 'AI usage · ' + mode;
    if (this.blocked()) return title + ' · limit reached';
    const value = this.percentage();
    if (value === undefined) return title;
    const meaning = this.source.personal() ? '% remaining' : '% used by you';
    return title + ' · ' + Number(value.toFixed(2)) + meaning;
  }
}
