import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { SharedState } from './status/shared-state.component';
import { DogEar } from './paper';
import type { IntegrationFact } from '../../../state/tools/integration-facts-map';

@Component({
  selector: 'oc-integration-facts',
  imports: [SharedState, DogEar],
  templateUrl: './integration-facts.component.html',
  styleUrl: './integration-facts.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class IntegrationFactsComponent {
  readonly facts = input.required<readonly IntegrationFact[]>();
}
