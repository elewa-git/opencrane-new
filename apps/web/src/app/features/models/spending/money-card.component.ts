import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { money } from '../../../../../state/models/spending-money';

@Component({
  selector: 'oc-money-card',
  templateUrl: './money-card.component.html',
  styleUrl: './money-card.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MoneyCardComponent
{
  readonly label = input.required<string>();
  readonly settledCents = input.required<number>();
  readonly ceilingCents = input.required<number>();
  readonly reached = input<boolean | undefined>();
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
