import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import type { EffectStatus } from '@opencrane/protocol-models-effects/types';
import { SharedStateComponent } from '../../../elements/status/shared-state.component';
import { GrainLoaderComponent } from '../../../elements/status/loaders/grain-loader.component';
import { isRecordedNotApplied, reasons, utcDateTime } from '../../../../../state/models/spending/effect-rules';
import { SpendingReadState } from '../../../../../state/models/spending/spending.types';

@Component({
  selector: 'oc-held-effects-list',
  imports: [GrainLoaderComponent, SharedStateComponent],
  templateUrl: './held-effects-list.component.html',
  styleUrl: './held-effects-list.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class HeldEffectsListComponent
{
  /** Keep the last successful list when a refresh fails. */
  protected readonly reads = SpendingReadState;
  readonly effects = input.required<EffectStatus[]>();
  readonly waitingCount = input.required<number>();
  readonly loadState = input.required<SpendingReadState>();
  readonly hasLoaded = input.required<boolean>();
  readonly checkStatus = output<{ permitId: string; opener: HTMLElement }>();
  readonly retry = output<void>();
  protected readonly utcDateTime = utcDateTime;

  /** Make recognised GPT variant names readable without changing unfamiliar model identifiers. */
  protected modelName(model: string): string
  {
    const match = /^gpt-(\d+(?:\.\d+)?)-([a-z]+)$/iu.exec(model);
    if (!match)
      return model;
    const variant = match[2]!;
    return 'GPT-' + match[1] + ' ' + variant.charAt(0).toUpperCase() + variant.slice(1);
  }

  /** Show a recorded decision awaiting application separately from a call needing review. */
  protected summary(effect: EffectStatus): string
  {
    if (isRecordedNotApplied(effect))
      return 'Recorded, waiting for the budget to update';
    const labels: string[] = [];
    for (const label of reasons(effect))
      labels.push(label.replace(/^[?⚠✓] /u, ''));
    return labels.join(' · ');
  }

  /**
   * Explain how many calls still lack final usage so the count is distinct from recorded charges.
   */
  protected waitingLabel(): string
  {
    const count = this.waitingCount();
    if (count === 1)
      return '1 call still waiting for final usage.';
    return count + ' calls still waiting for final usage.';
  }

  /** Pass the review button with the call reference so focus can return after dismissal. */
  protected check(permitId: string, event: Event): void
  {
    const opener = event.currentTarget;
    if (!(opener instanceof HTMLElement))
      return;
    this.checkStatus.emit({ permitId, opener });
  }
}
