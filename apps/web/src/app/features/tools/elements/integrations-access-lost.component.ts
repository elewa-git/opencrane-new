import { ChangeDetectionStrategy, Component } from '@angular/core';
import { SharedState } from '../../../shared-state/shared-state';

@Component({
  selector: 'oc-integrations-access-lost',
  imports: [SharedState],
  templateUrl: './integrations-access-lost.component.html',
  styleUrl: './integrations-access-lost.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class IntegrationsAccessLostComponent {}
