/** @file Let the organisation manage its OpenAI connection alongside its spending settings. */

import { ChangeDetectionStrategy, Component, output } from '@angular/core';
import { OverlayPanelComponent } from '../../../../elements/dialogs/overlay-panel.component';
import {
  OrgOpenAiConnectionStore,
} from '../../../../../../state/models/providers/org-openai-connection.store';
import { ProviderStatus } from '../../../../../../state/models/providers/requests/provider.types';
import { ProviderControls } from '../elements/provider-controls';

/** Show the connection controls available to the current administrator. */
@Component({
  selector: 'oc-org-openai-connection',
  imports: [OverlayPanelComponent],
  templateUrl: './org-openai-connection.component.html',
  styleUrl: './org-openai-connection.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class OrgOpenAiConnectionComponent extends ProviderControls
{
  protected readonly providerStatus = ProviderStatus;
  /** Notify the organisation page when protected settings can no longer be read. */
  readonly accessRefused = output<void>();
  /** Refresh displayed spending after a change to this connection. */
  readonly spendingChanged = output<void>();
  protected override readonly store = new OrgOpenAiConnectionStore(
    this.view,
    this.accessRefused.emit.bind(this.accessRefused),
    this.spendingChanged.emit.bind(this.spendingChanged),
  );

  /** Let Spending refresh this panel without reaching into its draft state. */
  refresh(): void
  {
    this.store.refresh();
  }

  /** Return to the original button after spending setup closes. */
  protected openConnection(opener: HTMLElement): Promise<void>
  {
    return this.store.openConnection(this.rememberOpener.bind(this, opener));
  }
}
