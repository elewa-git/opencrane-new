/** @file Show the separate checks behind a model or tool connection. */

import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { SharedStateComponent } from '../status/shared-state.component';
import { DogEar } from '../appearance/paper';
import type { IntegrationFact } from '../../../../state/tools/details/facts/integration-facts.types';

/** Present each connection fact with its own status and explanation. */
@Component({
  selector: 'oc-integration-facts',
  imports: [SharedStateComponent, DogEar],
  templateUrl: './integration-facts.component.html',
  styleUrl: './integration-facts.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class IntegrationFactsComponent
{
  /** Accept the facts already checked and prepared for this screen. */
  readonly facts = input.required<readonly IntegrationFact[]>();
}
