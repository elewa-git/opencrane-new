import { computed, inject, Injectable } from '@angular/core';
import { currentPlanUsage } from '../../../state/account/current-plan-usage';
import { ChatSession } from './chat-session';

@Injectable()
export class AiUsage {
  readonly chat = inject(ChatSession);
  readonly assignment = this.chat.assignment;
  readonly mode = computed(this.selectedMode.bind(this));
  readonly personal = computed(() => this.mode() === 'personal');
  readonly usage = currentPlanUsage(this.personalReading.bind(this));
  readonly remaining = computed(this.tightestWindow.bind(this));
  readonly exhausted = computed(() => this.remaining() === 0
    || this.assignment.planRefusal() === 'usage_limit');
  readonly locked = computed(() => this.chat.busy() || this.chat.queued()
    || this.assignment.checking() || !!this.chat.active() || this.chat.denied());
  readonly canSwitch = computed(() => this.personal() && !this.locked()
    && this.assignment.plan()?.organisationLimitReached === false);

  /** Keep a failed trial on its own usage screen until the member chooses a payer. */
  private selectedMode() {
    const payment = this.assignment.payment();
    const plan = this.assignment.plan();
    if (payment === 'organisation') return 'organisation';
    if (payment === 'test_sent' && plan && !plan.trial) return 'organisation';
    if (!plan) return 'unselected';
    if (payment === 'refused' && !this.assignment.planRefusal()) return 'unselected';
    return 'personal';
  }

  /** Never carry a reading across a change of offer or conversation. */
  private personalReading() {
    if (this.personal()) return this.assignment.plan()?.usage;
    return undefined;
  }

  /** A request needs room in every reported window. */
  private tightestWindow(): number | undefined {
    const windows = this.usage()?.windows;
    if (!windows?.length) return;
    let remaining = 100;
    for (const window of windows) {
      remaining = Math.min(remaining, 100 - window.usedPercent);
    }
    return remaining;
  }

  /** Change only the next send. Leave text, attachments and previous charges alone. */
  choose(value: string): void {
    const plan = this.assignment.plan();
    if (!plan || this.locked()) return;
    const drafts = this.chat.drafts;
    if (value === 'organisation') {
      if (plan.organisationLimitReached) return;
      drafts.choosePayment({ payment: 'organisation' });
    } else {
      const payment = plan.trial ? 'test' : 'plan';
      if (value !== payment) return;
      drafts.choosePayment({ payment, offerId: plan.offerId });
    }
    if (drafts.planTurn()?.state === 'checked') drafts.planTurn.set(undefined);
  }
}
