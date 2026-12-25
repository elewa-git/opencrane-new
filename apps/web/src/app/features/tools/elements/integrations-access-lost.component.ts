/** @file Handle loss of administrator access on integration pages. */

import { ChangeDetectionStrategy, Component } from '@angular/core';
import { SharedStateComponent } from '../../../elements/status/shared-state.component';

/** Replace private details with an explanation and a route back to Overview. */
@Component({
  selector: 'oc-integrations-access-lost',
  imports: [SharedStateComponent],
  templateUrl: './integrations-access-lost.component.html',
  styleUrl: './integrations-access-lost.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class IntegrationsAccessLostComponent {}
