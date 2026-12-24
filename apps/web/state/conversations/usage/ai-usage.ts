/** @file Keep the displayed assistant allowance in sync with the selected payment choice. */

import { computed, inject, Injectable } from '@angular/core';
import { chatContextSchema, chatGptPlanRefusalSchema } from '@opencrane/protocol';
import { DraftPayment, PlanProgress } from '../drafts/session-drafts.types';
import { UsageMode } from './ai-usage.types';
import { currentPlanUsage } from '../../account/plan/current-plan-usage';
import { ChatSessionStore } from '../session/chat-session.store';

/** Let the workspace and its usage controls share one current account reading. */
@Injectable()
export class AiUsage
{
  /** Read the active chat and whether a message is still pending. */
  readonly chat = inject(ChatSessionStore);
  /** Use the latest checked plan offer for this member. */
  readonly assignment = this.chat.assignment;
  /** Select the account that would pay for the next turn. */
  readonly mode = computed(this.selectedMode.bind(this));
  /** Show personal usage only while a ChatGPT plan applies. */
  readonly personal = computed(this.isPersonal.bind(this));
  /** Keep allowance windows with the same offer and conversation. */
  readonly usage = currentPlanUsage(this.personalReading.bind(this));
  /** Show the lowest percentage remaining across all usage windows. */
  readonly remaining = computed(this.tightestWindow.bind(this));
  /** Offer recovery after a confirmed limit or an exhausted window. */
  readonly exhausted = computed(this.limitReached.bind(this));
  /** Prevent payment changes during a send, an access loss or a plan check. */
  readonly locked = computed(this.selectionLocked.bind(this));
  /** Expose a confirmed organisation limit even when this member has not spent anything. */
  readonly organisationBlocked = computed(this.checkOrganisationLimit.bind(this));
  /** Allow a switch only when organisation spending is available. */
  readonly canSwitch = computed(this.maySwitch.bind(this));

  /** Read personal allowance windows only for the selected account. */
  private isPersonal(): boolean
  {
    return this.mode() === UsageMode.Personal;
  }

  /** Accept a confirmed refusal even before the next allowance reading. */
  private limitReached(): boolean
  {
    const reasons = chatGptPlanRefusalSchema.shape.reason.enum;
    return this.remaining() === 0 || this.assignment.planRefusal() === reasons.usage_limit;
  }

  /** Keep the payment choice stable while a message or account check is in flight. */
  private selectionLocked(): boolean
  {
    return this.chat.busy() || this.chat.queued() || this.assignment.checking()
      || Boolean(this.chat.active()) || this.chat.denied();
  }

  /** Treat a refusal during setup in the same way as a limit on the current offer. */
  private checkOrganisationLimit(): boolean
  {
    const issues = chatContextSchema.shape.personalChatIssue.unwrap().enum;
    return this.assignment.plan()?.organisationLimitReached === true
      || this.chat.setupIssue() === issues.spending;
  }

  /** Require a confirmed organisation allowance before enabling the switch. */
  private maySwitch(): boolean
  {
    return this.personal() && !this.locked()
      && this.assignment.plan()?.organisationLimitReached === false;
  }

  /** Keep a failed trial on its own usage screen until the member chooses a payer. */
  private selectedMode()
  {
    const payment = this.assignment.payment();
    const plan = this.assignment.plan();
    if (payment === DraftPayment.Organisation)
      return UsageMode.Organisation;
    if (payment === DraftPayment.TrialSent && plan && !plan.trial)
      return UsageMode.Organisation;
    if (!plan)
      return UsageMode.Unselected;
    if (payment === DraftPayment.Refused && !this.assignment.planRefusal())
      return UsageMode.Unselected;
    return UsageMode.Personal;
  }

  /** Never carry a reading across a change of offer or conversation. */
  private personalReading()
  {
    if (this.personal())
      return this.assignment.plan()?.usage;
    return undefined;
  }

  /** A request needs room in every reported window. */
  private tightestWindow(): number | undefined
  {
    const windows = this.usage()?.windows;
    if (!windows?.length)
      return;
    let remaining = 100;
    for (const window of windows) {
      remaining = Math.min(remaining, 100 - window.usedPercent);
    }
    return remaining;
  }

  /** Change only the next send. Leave text, attachments and previous charges alone. */
  choose(value: string): void
  {
    const plan = this.assignment.plan();
    if (!plan || this.locked())
      return;
    const drafts = this.chat.drafts;
    if (value === DraftPayment.Organisation) {
      if (plan.organisationLimitReached)
        return;
      drafts.choosePayment({ payment: DraftPayment.Organisation });
    } else {
      const payment = plan.trial ? DraftPayment.Trial : DraftPayment.Plan;
      if (value !== payment)
        return;
      drafts.choosePayment({ payment, offerId: plan.offerId });
    }
    if (drafts.planTurn()?.state === PlanProgress.Checked)
      drafts.clearPlanTurn();
  }
}
