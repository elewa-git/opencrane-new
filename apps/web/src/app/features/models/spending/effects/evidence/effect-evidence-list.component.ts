/** @file Show the recorded evidence behind a spending decision for an uncertain call. */

import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import type { EffectStatus } from '@opencrane/protocol-models-effects/types';
import { ObservationOutcome } from '@opencrane/protocol-models-spending/values';
import { resolutionWord } from '../../../../../../../state/models/spending/effects/effect-rules';
import { money } from '../../../../../../../state/models/spending-money';

/** Present observations alongside the recorded outcome and any conflicting evidence. */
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
  /** List the delivery and usage reports available for this call. */
  readonly observations = input.required<EffectStatus['observations']>();
  /** Show the decision already recorded for this call, if any. */
  readonly resolution = input.required<EffectStatus['resolution']>();
  /** Highlight evidence that conflicts with the recorded outcome. */
  readonly conflict = input.required<boolean>();
  protected readonly money = money;
  protected readonly resolutionWord = resolutionWord;
}
