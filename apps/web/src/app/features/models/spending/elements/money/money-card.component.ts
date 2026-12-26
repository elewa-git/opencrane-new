/** @file Show the settled amount and limit for one spending period. */

import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { money } from '../../../../../../../state/models/spending-money';

/** Use the same currency display for the amount spent and the spending limit. */
@Component({
  selector: 'oc-money-card',
  templateUrl: './money-card.component.html',
  styleUrl: './money-card.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MoneyCardComponent
{
  /** Identify whose spending or which limit this card describes. */
  readonly label = input.required<string>();
  /** Show the amount already charged in euro cents. */
  readonly settledCents = input.required<number>();
  /** Show the maximum spend for this period in euro cents. */
  readonly ceilingCents = input.required<number>();
  /** Warn when the server confirms that the limit has been reached. */
  readonly reached = input<boolean | undefined>();
  /** Label the dates covered by these amounts. */
  readonly period = input.required<string>();
  protected readonly money = money;

  /**
   * Show zero remaining when reported charges exceed the limit and leave the overrun to the
   * warning.
   */
  protected available(): number
  {
    return Math.max(0, this.ceilingCents() - this.settledCents());
  }

  /** Keep the usage bar within its track even after an overrun or with a zero limit. */
  protected settledWidth(): string
  {
    const ceiling = this.ceilingCents();
    if (ceiling <= 0)
      return '0%';
    return `${Math.min(100, Math.max(0, this.settledCents() / ceiling * 100))}%`;
  }
}
