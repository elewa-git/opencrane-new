/** @file Display remaining ChatGPT limits with local reset times. */

import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import type { ChatGptUsage } from '@opencrane/protocol-models-chatgpt';

const localDateTime = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
  timeZoneName: 'shortOffset',
});

const percentageFormat = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 2 });

/** Describe only the usage windows the provider has reported. */
@Component({
  selector: 'oc-plan-usage',
  templateUrl: './plan-usage.component.html',
  styleUrl: './plan-usage.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PlanUsageComponent
{
  /** Supply current readings after discarding expired windows and credits. */
  readonly usage = input<ChatGptUsage>();

  /** Shorten whole days and hours while preserving the provider's exact window length. */
  protected windowLabel(minutes: number): string
  {
    const minutesInHour = 60;
    const minutesInDay = 24 * minutesInHour;
    if (minutes % minutesInDay === 0)
      return `${minutes / minutesInDay}-day limit`;
    if (minutes % minutesInHour === 0)
      return `${minutes / minutesInHour}-hour limit`;
    return `${minutes}-minute limit`;
  }

  /** Show the same remaining percentage beside the meter and to assistive technology. */
  protected remainingLabel(percentage: number): string
  {
    return `${percentageFormat.format(percentage)}% remaining`;
  }

  /** Show the provider's timestamp in the browser's timezone. */
  protected localTime(seconds: number): string
  {
    return localDateTime.format(seconds * 1000);
  }

  /** Preserve the provider's instant in the machine-readable part of a time element. */
  protected dateTime(seconds: number): string
  {
    return new Date(seconds * 1000).toISOString();
  }
}
