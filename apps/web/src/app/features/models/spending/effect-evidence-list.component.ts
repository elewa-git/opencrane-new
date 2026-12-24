import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import type { EffectStatus } from '@opencrane/protocol-models-effects/types';
import { ObservationOutcome } from '@opencrane/protocol-models-spending/values';
import { resolutionWord } from '../../../../../state/models/spending/effect-rules';
import { money } from '../../../../../state/models/spending-money';

@Component({
  selector: 'oc-effect-evidence-list',
  templateUrl: './effect-evidence-list.component.html',
  styleUrl: './effect-evidence-list.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class EffectEvidenceListComponent
{
  /** Report the outcome of this attempt independently of its charge. */
  protected readonly results = ObservationOutcome;
  readonly observations = input.required<EffectStatus['observations']>();
  readonly resolution = input.required<EffectStatus['resolution']>();
  readonly conflict = input.required<boolean>();
  protected readonly money = money;
  protected readonly resolutionWord = resolutionWord;
}
