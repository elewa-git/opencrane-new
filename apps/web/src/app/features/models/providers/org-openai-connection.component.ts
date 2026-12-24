import { ChangeDetectionStrategy, Component, output } from '@angular/core';
import { OverlayPanelComponent } from '../../../elements/dialogs/overlay-panel.component';
import {
  OrgOpenAiConnectionStore,
} from '../../../../../state/models/providers/org-openai-connection.store';
import { ProviderStatus } from '../../../../../state/models/providers/provider.types';
import { ProviderControls } from './provider-controls';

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
  readonly accessRefused = output<void>();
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
