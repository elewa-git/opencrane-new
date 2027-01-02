/** @file Show available model providers and the controls for changing keys and access. */

import { ChangeDetectionStrategy, Component } from '@angular/core';
import { scheduleControlFocus } from '../../../../../state/dialogs/dialog-focus.store';
import { ProviderChatComponent } from './chat/provider-chat.component';
import { IntegrationFactsComponent } from '../../../elements/integrations/integration-facts.component';
import { ModelAccessEditorComponent } from './access/model-access-editor.component';
import { ProviderSetupAccessComponent } from './access/setup/provider-setup-access.component';
import { ModelTableComponent } from './table/model-table.component';
import { OverlayPanelComponent } from '../../../elements/dialogs/overlay-panel.component';
import { SharedStateComponent } from '../../../elements/status/shared-state.component';
import { SetupStep, SetupProgress } from '../../../../../state/models/providers/setup/provider-setup.types';
import { ProviderKind, type ProviderRow } from '../../../../../state/models/providers/requests/provider.types';
import { ModelRegistryStore } from '../../../../../state/models/providers/model-registry.store';
import { ProviderControls, inputValue } from './elements/provider-controls';

/** Submit the active step using the same key for initial and replacement credentials. */
const submitKey = 'Enter';
/** The welcome page links directly to initial provider setup. */
const welcomeSource = 'welcome';

/** Return keyboard focus to the affected provider after an edit or a key change. */
@Component({
  selector: 'oc-models',
  imports: [SharedStateComponent, OverlayPanelComponent, IntegrationFactsComponent, ModelAccessEditorComponent, ModelTableComponent,
    ProviderSetupAccessComponent, ProviderChatComponent],
  templateUrl: './model-registry.component.html',
  styleUrl: './model-registry.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ModelRegistryComponent extends ProviderControls
{
  protected readonly steps = SetupStep;
  protected readonly progress = SetupProgress;
  protected readonly kinds = ProviderKind;
  protected override readonly store = new ModelRegistryStore(this.view);
  protected readonly fromWelcome = new URLSearchParams(globalThis.location.search)
    .get('from') === welcomeSource;

  /** Keep the opening button available for the return from a new connection. */
  protected openSetup(opener: HTMLElement): void
  {
    this.store.openSetup(this.rememberOpener.bind(this, opener));
  }

  /** Capture the opener only when the key can be replaced. */
  protected startReplacement(provider: ProviderRow, opener: HTMLElement): void
  {
    this.store.startReplacement(provider, this.rememberOpener.bind(this, opener));
  }

  /** Return focus to the same row after checking a pending change by keyboard. */
  protected providerAction(provider: ProviderRow, opener: HTMLElement): Promise<void>
  {
    const remember = this.rememberOpener.bind(this, opener);
    const restore = document.activeElement === opener
      ? focusProviderRowAfterRender.bind(null, provider.providerId) : undefined;
    return this.store.providerAction(provider, remember, restore);
  }

  /** Restore row focus when a free check can be started again outside the dialog. */
  protected startOverCheck(providerId?: string): void
  {
    const target = this.store.startOverCheck(providerId);
    if (target !== undefined)
      focusProviderRowAfterRender(target);
  }

  /** Ignore change events from outside the provider picker. */
  protected providerChanged(event: Event): void
  {
    if (event.target instanceof HTMLInputElement)
      this.store.providerChanged(event.target.value);
  }

  /** Keep the name input separate from the provider picker. */
  protected nameChanged(event: Event): void
  {
    this.store.nameChanged(inputValue(event));
  }

  /** Never put the replacement key into the initial key field. */
  protected replacementKeyChanged(event: Event): void
  {
    this.store.replacementKeyChanged(inputValue(event));
  }

  /** Make Enter follow the same creation path as the setup button. */
  protected enterProviderName(event: Event): void
  {
    if (!(event instanceof KeyboardEvent) || event.key !== submitKey)
    {
      return;
    }
    event.preventDefault();
    void this.store.createProvider();
  }

  /** Route Enter to the correct action for an initial key or a replacement. */
  protected enterKey(event: Event, replacing: boolean): void
  {
    if (!(event instanceof KeyboardEvent) || event.key !== submitKey)
    {
      return;
    }
    event.preventDefault();
    if (replacing)
    {
      void this.store.replaceKey();
    }
    else
    {
      void this.store.saveKey();
    }
  }

  /** Keep the checkbox ticked while a saved model or pending grant prevents removal. */
  protected toggleModel(model: string, event: Event): void
  {
    const target = event.target;
    if (!(target instanceof HTMLInputElement))
      return;
    if (this.store.modelSelectionLocked(model))
    {
      target.checked = true;
      return;
    }
    this.store.toggleModel(model, target.checked);
  }
}

/** Wait for the updated provider controls before restoring keyboard focus. */
function focusProviderRowAfterRender(id: string): void
{
  const focus = focusProviderRow.bind(null, id);
  scheduleControlFocus(focus);
}

/** Focus the provider action or fall back to the page heading if its row disappeared. */
function focusProviderRow(id: string): void
{
  const rows = document.querySelectorAll<HTMLElement>('.provider-row');
  for (const row of rows)
  {
    if (row.dataset['providerId'] !== id)
    {
      continue;
    }
    const action = row.querySelector<HTMLButtonElement>('.row-action')
      ?? row.querySelector<HTMLButtonElement>('.row-pending button, .provider-row-main');
    action?.focus();
    return;
  }
  const heading = document.querySelector<HTMLElement>('h1');
  heading?.focus();
}
