/** @file Explain why spending stopped the selected assistant reply and which charges are known. */

import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import {
  BudgetStopCallState, BudgetStopExecution, BudgetStopRemedy,
} from '@opencrane/protocol-models-spending/values';

import { BudgetScope } from '../../../../../../state/models/spending/limits/budget-limit.types';
import { BudgetStopStore } from '../../../../../../state/models/spending/stops/budget-stop.store';
import type {
  StopReason, StoppedCall, StoppedExecution,
} from '../../../../../../state/models/spending/stops/budget-stop.types';
import { money } from '../../../../../../state/models/spending-money';

/** Show recorded charges separately from unresolved calls that may still be billed. */
@Component({
  selector: 'oc-budget-stop-notice',
  templateUrl: './budget-stop-notice.component.html',
  styleUrl: './budget-stop-notice.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BudgetStopNoticeComponent
{
  /** Read the notice only in the conversation that grants access. */
  readonly conversationId = input('');
  /** Match the spending notice to the interrupted reply. */
  readonly turnId = input('');
  /** Check again after the browser reconnects to this chat. */
  readonly reconnectedAt = input('');
  /** Refresh the notice after a final report arrives for the turn. */
  readonly endedAt = input('');
  /** Clear the notice as soon as the member loses access. */
  readonly denied = input(false);
  /** Provide the current time when checking whether to read the notice again. */
  readonly now = input('');

  private readonly store = new BudgetStopStore(this);
  protected readonly details = this.store.details;
  protected readonly unavailable = this.store.unavailable;
  protected readonly accessChanged = this.store.accessChanged;
  protected readonly loading = this.store.loading;
  protected readonly notStopped = this.store.notStopped;

  protected readonly execution = computed(this.matchingExecution.bind(this));
  protected readonly newPeriod = computed(this.newPeriodLine.bind(this));

  /** Show the execution state of this turn only, even when other work stopped too. */
  private matchingExecution(): string
  {
    const details = this.details();
    if (!details)
      return '';
    const turnId = this.turnId();
    for (const item of details.work)
    {
      if (item.turnId === turnId)
        return this.executionWords(item.execution);
    }
    return '';
  }

  /** Mention a reset only after the last applicable limit has reset and the read confirms it. */
  private newPeriodLine(): string
  {
    const details = this.details();
    if (!details)
      return '';
    let latestReason = details.reasons[0]!;
    for (const reason of details.reasons)
    {
      if (reason.remedy !== BudgetStopRemedy.AskAdminOrWait)
        return '';
      if (Date.parse(reason.resetAt) > Date.parse(latestReason.resetAt))
        latestReason = reason;
    }
    const latest = Date.parse(latestReason.resetAt);
    const checkedAt = this.store.readAt();
    if (!checkedAt)
      return '';
    const readTime = Date.parse(checkedAt);
    if (readTime < latest)
      return '';
    const period = latestReason.period;
    return `${this.utcDate(new Date(latest).toISOString())} — new ${period} limit. `
      + 'The stopped work was not repeated.';
  }

  /** Name the limit and include the amount only when the reader may see it. */
  protected heading(reason: StopReason): string
  {
    const names = {
      [BudgetScope.Organisation]: 'Organisation',
      [BudgetScope.PayingGroup]: 'Group',
      [BudgetScope.Assistant]: 'Assistant',
    };
    const limit = reason.limitCents === undefined ? '' : `: ${money(reason.limitCents)}`;
    return `${names[reason.scope]} ${reason.period} limit reached${limit}.`;
  }

  /** Explain whether the reader can wait for a reset or needs help from an admin. */
  protected remedy(reason: StopReason): string
  {
    if (reason.remedy === BudgetStopRemedy.AskAdmin)
    {
      return "Waiting for the reset won't help. Ask an admin to review the limit.";
    }
    return `Resets ${this.utcDate(reason.resetAt)}. Ask an admin to review the limit.`;
  }

  /** Check the same stop once and ignore extra clicks while a request is in progress. */
  protected checkStatus(): void
  {
    this.store.checkStatus();
  }

  /** Distinguish a pending usage report from a call whose delivery is uncertain. */
  protected callStatus(call: StoppedCall): string
  {
    const names = {
      [BudgetStopCallState.Held]: 'Awaiting usage',
      [BudgetStopCallState.PossiblySent]: 'Outcome unknown',
      [BudgetStopCallState.Charged]: 'Recorded charge',
      [BudgetStopCallState.Released]: 'Not sent',
    };
    return names[call.status];
  }

  /** Explain what the recorded state tells the payer about a possible charge. */
  protected callExplanation(call: StoppedCall): string
  {
    if (call.status === BudgetStopCallState.Held)
    {
      return 'No charge has been reported for this call yet.';
    }
    if (call.status === BudgetStopCallState.PossiblySent)
    {
      return 'The call may have been sent. Its outcome is not known.';
    }
    if (call.status === BudgetStopCallState.Charged)
    {
      return 'A charge is recorded for this call.';
    }
    return 'There is no charge for this call.';
  }

  /** Show an amount only for a recorded charge so unknown usage never looks free. */
  protected callAmount(call: StoppedCall): string
  {
    if (call.status === BudgetStopCallState.Charged && call.chargedCents !== undefined)
    {
      return `Charged: ${money(call.chargedCents)}`;
    }
    return '';
  }

  /** Tell the reader whether the turn had a chance to start. */
  private executionWords(execution: StoppedExecution): string
  {
    if (execution === BudgetStopExecution.NotStarted)
      return 'Stopped before it started';
    if (execution === BudgetStopExecution.Stopping)
      return 'Stopping';
    return 'Stopped';
  }

  /** Keep reset times in UTC so readers in different time zones see the same date. */
  private utcDate(value: string): string
  {
    const date = new Date(value);
    const day = date.getUTCDate();
    const month = new Intl.DateTimeFormat('en-GB', { month: 'short', timeZone: 'UTC' }).format(date);
    const year = date.getUTCFullYear();
    const hours = String(date.getUTCHours()).padStart(2, '0');
    const minutes = String(date.getUTCMinutes()).padStart(2, '0');
    return `${day} ${month} ${year}, ${hours}:${minutes} UTC`;
  }
}
