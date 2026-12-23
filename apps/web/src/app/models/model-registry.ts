import { ProviderChat } from './provider-chat';
import { ChangeDetectionStrategy, Component } from '@angular/core';
import { IntegrationFactsComponent } from '../elements/integration-facts.component';
import type { IntegrationFact } from '../../../state/tools/integration-facts-map';
import { ModelAccessEditor } from './model-access-editor';
import { ProviderSetupAccess } from './provider-setup-access';
import { ModelTable } from './model-table';
import { ModalSheet } from '../ui/modal-sheet';
import { SharedState } from '../shared-state/shared-state';
import { sendProviderCommand, type ProviderRow } from './provider-api';
import { ProviderChecks } from './provider-checks';
import { without, type PendingChange } from './provider-page-state';
import { formatTime, providerStatus, providerFacts, isSettledOutcome } from './provider-display';

function commandId(): string {
  return crypto.randomUUID();
}

@Component({
  selector: 'oc-models',
  imports: [SharedState, ModalSheet, IntegrationFactsComponent, ModelAccessEditor, ModelTable,
    ProviderSetupAccess, ProviderChat],
  templateUrl: './model-registry.html',
  styleUrls: ['./model-registry.css', './provider-setup.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ModelsScreen extends ProviderChecks {
  protected readonly fromWelcome = new URLSearchParams(globalThis.location.search)
    .get('from') === 'welcome';

  protected async checkModelsStatus(providerIdValue: string): Promise<void> {
    const pending = this.pendingModels()[providerIdValue];
    if (!pending || this.busy()) {
      return;
    }
    const result = await this.readChangeStatus(providerIdValue, pending);
    if (!result) {
      return;
    }
    if (result.kind === 'ok' && result.value.operation === 'provider.models_selected') {
      const projection = result.value.projection;
      const isCurrent = projection?.content === 'current' && projection.iam === 'current';
      if (isCurrent) {
        const remainingChanges = without(this.pendingModels(), providerIdValue);
        this.pendingModels.set(remainingChanges);
        const confirmed = without(this.confirmedModels(), providerIdValue);
        if (result.value.revision !== undefined) {
          confirmed[providerIdValue] = result.value.revision;
        }
        this.confirmedModels.set(confirmed);
        this.resultText.set('Model choices saved. They do not grant access.');
        this.resultKind.set('confirmed');
        await this.refreshOne(providerIdValue);
        if (this.setupOpen()) {
          this.nextStep();
        }
      } else {
        this.resultText.set('Model choices were recorded and are still applying. Check status.');
        this.resultKind.set('applying');
      }
      return;
    }
    this.resultText.set(`We could not tell whether models were saved. Check status before sending `
      + `again. Reference: ${pending.commandId}`);
    this.resultKind.set('unknown');
    this.commandReference.set(pending.commandId);
  }

  protected canStartOverCheck(providerId: string): boolean {
    const pending = this.pendingChecks()[providerId];
    return !!pending?.notRecorded && pending.operation !== 'test';
  }

  protected startOverCheck(providerIdValue = this.providerIdDraft()): void {
    if (!this.canStartOverCheck(providerIdValue) || this.busy()) {
      return;
    }
    this.pendingChecks.set(without(this.pendingChecks(), providerIdValue));
    this.clearActionMessage();
    this.liveStatus.set('You can check this connection again.');
    if (this.setupOpen()) {
      this.focusStepHeadingAfterRender();
    } else {
      focusProviderRowAfterRender(providerIdValue);
    }
  }

  protected async saveModels(): Promise<void> {
    const providerIdValue = this.providerIdDraft();
    const provider = this.providerFor(providerIdValue);
    if (!provider || this.busy() || this.hasPendingFor(providerIdValue)) {
      return;
    }
    // Keep saved models even if a newer provider read added one after this draft opened.
    const models = new Set([...provider.enabledModels, ...this.selectedModels()]);
    this.selectedModels.set([...models]);
    if (provider.provider !== 'openai'
      || sameModels(provider.enabledModels, this.selectedModels())) {
      this.nextStep();
      return;
    }
    const pending = {
      commandId: commandId(), expectedRevision: provider.revision, operation: 'models',
    };
    const pendingChanges = { ...this.pendingModels(), [providerIdValue]: pending };
    this.pendingModels.set(pendingChanges);
    this.clearActionMessage();
    this.resultText.set('Sending model choices.');
    this.resultKind.set('applying');
    const body = { action: 'models', providerId: providerIdValue, commandId: pending.commandId,
      expectedRevision: pending.expectedRevision, models: this.selectedModels() };
    this.busy.set(true);
    const result = await sendProviderCommand('/api/org/providers', body, this.request.signal);
    this.busy.set(false);
    if (this.request.signal.aborted) {
      return;
    }
    if (result.kind !== 'ok') {
      if (result.kind !== 'failed' && result.kind !== 'access') {
        const remainingChanges = without(this.pendingModels(), providerIdValue);
        this.pendingModels.set(remainingChanges);
      }
      await this.showCommandFailure(result.kind, pending.commandId, 'Model selection');
      return;
    }
    this.commandReference.set(result.value.changeId ?? pending.commandId);
    this.resultText.set('Model choices recorded. Checking their status.');
    this.resultKind.set('applying');
    this.liveStatus.set('Model choices recorded. Checking whether they are current.');
    await this.checkModelsStatus(providerIdValue);
  }

  protected toggleModel(model: string, event: Event): void {
    const target = event.target;
    if (!(target instanceof HTMLInputElement)) {
      return;
    }
    if (this.modelSelectionLocked(model)) {
      target.checked = true;
      return;
    }
    const selected = this.selectedModels();
    if (target.checked && !selected.includes(model)) {
      this.selectedModels.set([...selected, model]);
    }
    if (!target.checked) {
      this.selectedModels.set(selected.filter(notEqualTo(model)));
    }
  }

  protected providerFacts(provider: ProviderRow): IntegrationFact[] {
    return providerFacts(provider);
  }

  protected providerTitle(provider: ProviderRow): string {
    return provider.provider === 'openai' ? 'OpenAI' : 'Anthropic';
  }

  protected statusFor(provider: ProviderRow): string {
    return providerStatus(provider);
  }

  protected modelCount(provider: ProviderRow): string {
    if (provider.provider === 'anthropic') return 'No supported models';
    return `${provider.enabledModels.length} enabled of ${this.registry().length}`;
  }

  protected tableDenied(kind: 'access' | 'forbidden'): void {
    if (kind === 'access') this.clearProtectedData();
    else this.clearForbiddenData();
  }

  /** Mark the final step as a summary so it is clear that setup has finished. */
  protected setupTitle(): string {
    return this.step() === 'done' ? 'Connection summary' : 'Connect a provider';
  }

  protected isOpenAiDraft(): boolean {
    return this.draft().provider === 'openai';
  }
  protected providerNameDraft(): string {
    return this.draft().name;
  }
  protected hasProviderName(): boolean {
    return this.draft().name.trim().length > 0;
  }
  protected hasKey(): boolean {
    return this.keyDraft().length > 0;
  }
  protected activePendingKey(): PendingChange | undefined {
    return this.pendingKeys()[this.providerIdDraft()];
  }
  protected activePendingCheck(): PendingChange | undefined {
    return this.pendingChecks()[this.providerIdDraft()];
  }
  protected modelSelectionLocked(model: string): boolean {
    return this.activeProvider()?.enabledModels.includes(model) === true
      || this.pendingAccessModels().includes(model);
  }
  protected isModelSelected(model: string): boolean {
    return this.selectedModels().includes(model)
      || this.activeProvider()?.enabledModels.includes(model) === true;
  }
  protected activeProviderExists(): boolean {
    return this.activeProvider() !== undefined;
  }
  protected keyHasPending(): boolean {
    return this.activePendingKey() !== undefined;
  }
  protected checkHasPending(): boolean {
    return this.activePendingCheck() !== undefined;
  }
  protected providerCanSelectModels(): boolean {
    return this.activeProvider()?.provider === 'openai';
  }
  protected modelUnavailableText(): string {
    return 'Not available yet for this provider. The model selection command currently accepts '
      + 'OpenAI registry models.';
  }
  protected modelListEmpty(): boolean {
    return this.registry().length === 0;
  }
  protected showModelTest(): boolean {
    const provider = this.activeProvider();
    if (!provider || provider.provider !== 'openai' || this.hasPendingFor(provider.providerId)) {
      return false;
    }
    const fact = provider.modelAnswer;
    return !fact || fact.revision !== provider.revision || this.testingAgain();
  }
  protected hasSettledModelTest(): boolean {
    const provider = this.activeProvider();
    const fact = provider?.modelAnswer;
    return Boolean(provider && fact && fact.revision === provider.revision
      && isSettledOutcome(fact.outcome));
  }
  protected testAgain(): void {
    if (this.hasUnresolvedActiveChange() || this.busy()) {
      return;
    }
    this.modelTestConsent.set(undefined);
    this.testingAgain.set(true);
    this.clearActionMessage();
  }
  protected savedWhen(provider: ProviderRow): string {
    return formatTime(provider.saved?.time);
  }
  protected isActionLocked(provider: ProviderRow): boolean {
    return this.hasPendingFor(provider.providerId);
  }
  protected pendingReference(provider: ProviderRow): string {
    return this.pendingKeys()[provider.providerId]?.commandId
      ?? this.pendingChecks()[provider.providerId]?.commandId
      ?? this.pendingModels()[provider.providerId]?.commandId
      ?? this.pendingCreates()[provider.providerId]?.commandId ?? '';
  }
  protected keyChangeLabel(provider: ProviderRow): string {
    if (this.hasPendingFor(provider.providerId)) {
      return 'Check status';
    }
    return 'Replace key';
  }
  /** Look up an unfinished change before offering a new action on the same provider. */
  protected async providerAction(provider: ProviderRow, opener: HTMLElement): Promise<void> {
    if (this.busy() || this.hasRefreshError()) {
      return;
    }
    if (this.hasPendingFor(provider.providerId)) {
      const restoreRowFocus = document.activeElement === opener;
      if (this.pendingCreates()[provider.providerId]) {
        await this.checkCreateStatus(provider.providerId);
      } else if (this.pendingKeys()[provider.providerId]) {
        await this.checkKeyStatus(provider.providerId, false);
      } else if (this.pendingModels()[provider.providerId]) {
        await this.checkModelsStatus(provider.providerId);
      } else if (this.pendingChecks()[provider.providerId]) {
        await this.checkVerificationStatus(provider.providerId);
      }
      if (restoreRowFocus) {
        focusProviderRowAfterRender(provider.providerId);
      }
      return;
    }
    this.resetTestConsent();
    this.commandReference.set('');
    this.selectedProvider.set(provider);
    this.providerIdDraft.set(provider.providerId);
    const openedDraft = { provider: provider.provider, name: provider.name };
    this.draft.set(openedDraft);
    this.selectedModels.set([...provider.enabledModels]);
    this.resultText.set('');
    this.resultKind.set('checking');
    this.step.set(provider.saved ? 'verify' : 'key');
    this.focusedOpener = opener;
    this.setupOpen.set(true);
  }
}

function notEqualTo(value: string): (candidate: string) => boolean {
  function isDifferent(candidate: string): boolean {
    return candidate !== value;
  }
  return isDifferent;
}

function sameModels(stored: string[], selected: string[]): boolean {
  if (stored.length !== selected.length) {
    return false;
  }
  for (const model of stored) {
    if (!selected.includes(model)) {
      return false;
    }
  }
  return true;
}

function focusProviderRowAfterRender(id: string): void {
  const focus = focusProviderRow.bind(null, id);
  globalThis.setTimeout(focus, 0);
}

function focusProviderRow(id: string): void {
  const rows = document.querySelectorAll<HTMLElement>('.provider-row');
  for (const row of rows) {
    if (row.dataset['providerId'] !== id) {
      continue;
    }
    const action = row.querySelector<HTMLButtonElement>('.row-action')
      ?? row.querySelector<HTMLButtonElement>('.row-pending button, .provider-row-main');
    action?.focus();
    return;
  }
  document.querySelector<HTMLElement>('h1')?.focus();
}
