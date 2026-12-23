import {
  ProviderResult,
} from '../../../../../state/models/providers/provider-api.types';
import {
  ProviderAction, type ProviderCommand,
} from '../../../../../state/models/providers/provider-command.types';
import { Directive } from '@angular/core';
import { sendProviderCommand, type ProviderRow } from '../../../../../state/models/providers/provider-api';
import { ProviderPageState, without, type PendingChange, type ProviderDraft }
  from './provider-page-state';

/** Accept draft text only from a form input. */
function inputValue(event: Event): string {
  const target = event.target;
  if (target instanceof HTMLInputElement) {
    return target.value;
  }
  return '';
}

/** Give each attempted change its own reference for recovery. */
function commandId(): string {
  return crypto.randomUUID();
}
/** Identify the new connection before a creation receipt arrives. */
function providerId(): string {
  return crypto.randomUUID();
}

@Directive()
export class ProviderKeyChanges extends ProviderPageState {
  /** Begin setup with an empty key and fresh consent, remembering where focus should return. */
  protected openSetup(opener: HTMLElement): void {
    if (this.loadState() !== 'ready' || this.busy()) {
      return;
    }
    this.focusedOpener = opener;
    const newDraft: ProviderDraft = { provider: 'openai', name: '' };
    this.draft.set(newDraft);
    this.step.set('provider');
    this.providerIdDraft.set('');
    this.resetTestConsent();
    this.commandReference.set('');
    this.selectedProvider.set(undefined);
    this.selectedModels.set([]);
    this.keyDraft.set('');
    this.keyError.set('');
    this.resultText.set('');
    this.resultKind.set('checking');
    this.setupOpen.set(true);
  }

  private chatSetupTarget: string | undefined;

  /** Keep the new connection visible when the admin arrived through a filtered overview link. */
  protected goToModels(): void {
    if (this.pendingAccessModels().length || this.busy()) return;
    const connection = this.activeProvider();
    if (connection) {
      // A new connection can be created while Overview filters the list to a different one.
      const address = new URL(location.href);
      if (address.searchParams.has('provider')) {
        address.searchParams.set('provider', connection.providerId);
        history.replaceState(history.state, '', address);
      }
      if (connection.provider === 'openai') this.chatSetupTarget = connection.providerId;
    }
    this.closeSetup();
  }

  /** Keep setup open during a save or unfinished access change and discard the key on close. */
  protected closeSetup(): void {
    if (this.busy() || this.pendingAccessModels().length > 0) {
      return;
    }
    this.setupOpen.set(false);
    this.clearKeyDraft();
    this.resetTestConsent();
  }

  /** Clear sensitive draft state after dismissal and move focus to chat setup when requested. */
  protected setupClosed(): void {
    if (this.pendingAccessModels().length > 0) {
      return;
    }
    this.setupOpen.set(false);
    this.clearKeyDraft();
    this.focusedOpener = undefined;
    this.resetTestConsent();
    const id = this.chatSetupTarget;
    this.chatSetupTarget = undefined;
    if (id) document.getElementById('chat-setup-' + id)?.focus();
  }

  /** Restrict the provider draft to supported options from the picker. */
  protected providerChanged(event: Event): void {
    const target = event.target;
    if (!(target instanceof HTMLInputElement)) {
      return;
    }
    const provider = target.value === 'anthropic' ? 'anthropic' : 'openai';
    const updatedDraft: ProviderDraft = { ...this.draft(), provider };
    this.draft.set(updatedDraft);
  }

  /** Keep edits to the display name separate from the selected provider type. */
  protected nameChanged(event: Event): void {
    const name = inputValue(event);
    const updatedDraft: ProviderDraft = { ...this.draft(), name };
    this.draft.set(updatedDraft);
  }

  /** Make Enter follow the same creation path as the setup button. */
  protected enterProviderName(event: Event): void {
    if (!(event instanceof KeyboardEvent) || event.key !== 'Enter') {
      return;
    }
    event.preventDefault();
    void this.createProvider();
  }

  /** Clear the previous key error when the admin edits the draft. */
  protected keyChanged(event: Event): void {
    this.keyDraft.set(inputValue(event));
    this.keyError.set('');
  }

  /** Route Enter to the correct action for an initial key or a replacement. */
  protected enterKey(event: Event, replacing: boolean): void {
    if (!(event instanceof KeyboardEvent) || event.key !== 'Enter') {
      return;
    }
    event.preventDefault();
    if (replacing) {
      void this.replaceKey();
    } else {
      void this.saveKey();
    }
  }

  /** Record the connection before asking the admin to supply its first key. */
  protected async createProvider(): Promise<void> {
    if (this.step() !== 'provider') {
      return;
    }
    const draft = this.draft();
    const name = draft.name.trim();
    if (!name || this.busy() || this.pendingCreates()[this.providerIdDraft()]) {
      return;
    }
    if (this.activeProvider()) {
      this.nextStep();
      return;
    }
    const newId = providerId();
    const pending = { commandId: commandId(), expectedRevision: 0, operation: ProviderAction.Create };
    const pendingChanges = { ...this.pendingCreates(), [newId]: pending };
    this.pendingCreates.set(pendingChanges);
    this.clearActionMessage();
    this.resultText.set('Sending provider name.');
    this.resultKind.set('applying');
    const body: ProviderCommand = {
      action: ProviderAction.Create, provider: draft.provider, providerId: newId,
      commandId: pending.commandId, expectedRevision: 0, name };
    this.busy.set(true);
    const result = await sendProviderCommand('/api/org/providers', body, this.request.signal);
    this.busy.set(false);
    if (this.request.signal.aborted) {
      return;
    }
    if (result.kind !== ProviderResult.Ok) {
      if (result.kind !== ProviderResult.Failed && result.kind !== ProviderResult.Access) {
        const remainingChanges = without(this.pendingCreates(), newId);
        this.pendingCreates.set(remainingChanges);
      }
      this.providerIdDraft.set(newId);
      await this.showCommandFailure(result.kind, pending.commandId, 'Provider creation');
      return;
    }
    this.providerIdDraft.set(newId);
    this.commandReference.set(result.value.changeId ?? pending.commandId);
    this.liveStatus.set('Provider name recorded. Checking its status.');
    this.resultText.set('Provider name recorded. Checking its provider and access records.');
    this.resultKind.set('applying');
    await this.checkCreateStatus(newId);
  }

  /** Recover an unfinished creation without making a second connection. */
  protected async checkCreateStatus(providerIdValue: string): Promise<void> {
    const pending = this.pendingCreates()[providerIdValue];
    if (!pending || this.busy()) {
      return;
    }
    const result = await this.readChangeStatus(providerIdValue, pending);
    if (!result) {
      return;
    }
    if (result.kind === ProviderResult.NotFound) {
      const notRecorded = { ...pending, notRecorded: true };
      const changes = { ...this.pendingCreates(), [providerIdValue]: notRecorded };
      this.pendingCreates.set(changes);
      this.resultText.set('This change was not recorded. Start over before sending a new change.');
      this.resultKind.set('refused');
      this.commandReference.set(pending.commandId);
      return;
    }
    if (result.kind === ProviderResult.Ok && result.value.operation === 'provider.created') {
      const projection = result.value.projection;
      const current = projection?.content === 'current' && projection.iam === 'current';
      if (current) {
        const remainingChanges = without(this.pendingCreates(), providerIdValue);
        this.pendingCreates.set(remainingChanges);
        await this.refreshOne(providerIdValue);
        this.resultText.set('Provider name saved. Continue to enter its key.');
        this.resultKind.set('confirmed');
        this.nextStep();
      } else {
        const applyingMessage = 'Provider name recorded. Its records are still applying. '
          + 'Check status.';
        this.resultText.set(applyingMessage);
        this.resultKind.set('applying');
      }
      return;
    }
    this.resultText.set('We could not tell whether the provider was created. '
      + `Check its status before sending again. Reference: ${pending.commandId}`);
    this.resultKind.set('unknown');
    this.commandReference.set(pending.commandId);
  }

  /** Associate the initial key save with the connection currently being configured. */
  protected async saveKey(): Promise<void> {
    const newProviderId = this.providerIdDraft();
    const key = this.keyDraft();
    const provider = this.activeProvider();
    if (!newProviderId || !provider || this.busy()) {
      return;
    }
    // Keep the original save locked until its status is known.
    if (this.pendingKeys()[newProviderId]) {
      this.keyError.set('Check this save before sending it again.');
      return;
    }
    if (!key) {
      this.keyError.set('Enter a key before saving.');
      return;
    }
    const pending = {
      commandId: commandId(), expectedRevision: provider.revision, operation: 'key',
    };
    const pendingChanges = { ...this.pendingKeys(), [newProviderId]: pending };
    this.pendingKeys.set(pendingChanges);
    await this.sendKey(newProviderId, pending, key, false);
  }

  /** Track the save by its command reference so recovery does not require resending the key. */
  protected async sendKey(newProviderId: string, pending: PendingChange, key: string,
    replacing: boolean): Promise<void> {
    this.busy.set(true);
    this.clearActionMessage();
    this.resultText.set('Sending key save.');
    this.resultKind.set('applying');
    const body = { commandId: pending.commandId, expectedRevision: pending.expectedRevision, key };
    const url = `/api/org/providers/${encodeURIComponent(newProviderId)}/key`;
    const result = await sendProviderCommand(url, body, this.request.signal);
    this.busy.set(false);
    if (this.request.signal.aborted) {
      return;
    }
    if (result.kind !== ProviderResult.Ok) {
      if (result.kind !== ProviderResult.Failed && result.kind !== ProviderResult.Access) {
        const remainingChanges = without(this.pendingKeys(), newProviderId);
        this.pendingKeys.set(remainingChanges);
      }
      await this.showCommandFailure(result.kind, pending.commandId, 'Key save');
      if (result.kind !== ProviderResult.Failed) {
        let message = 'The key save was refused. Refresh the provider before trying again.';
        if (result.kind === ProviderResult.Invalid) {
          message = 'The key was refused. Check the value.';
        } else if (result.kind === ProviderResult.NotFound) {
          message = 'The server could not find this provider. Refresh before saving the key.';
        } else if (result.kind === ProviderResult.Forbidden) {
          message = 'The server refused this key save. The provider list is still shown.';
        }
        if (replacing) {
          this.replaceKeyError.set(message);
        } else {
          this.keyError.set(message);
        }
      } else if (replacing) {
        this.replaceKeyError.set('The key outcome is unknown. Check status before sending again.');
      } else {
        this.keyError.set('The key outcome is unknown. Check status before sending again.');
      }
      return;
    }
    this.commandReference.set(result.value.changeId ?? pending.commandId);
    // Clear the write-only fields only after the server's 200 receipt.
    this.clearKeyDraft();
    this.replaceKeyDraft.set('');
    this.resultText.set('Key save received. Checking the provider record before continuing.');
    this.resultKind.set('applying');
    this.liveStatus.set('Key save received. Checking its status.');
    await this.checkKeyStatus(newProviderId, replacing);
  }

  /** Check whether the server recorded the original key save or replacement. */
  protected async checkKeyStatus(providerIdValue: string, replacing: boolean): Promise<void> {
    const pending = this.pendingKeys()[providerIdValue];
    if (!pending || this.busy()) {
      return;
    }
    const result = await this.readChangeStatus(providerIdValue, pending);
    if (!result) {
      return;
    }
    if (result.kind === ProviderResult.NotFound) {
      const notRecorded = { ...pending, notRecorded: true };
      const changes = { ...this.pendingKeys(), [providerIdValue]: notRecorded };
      this.pendingKeys.set(changes);
      this.resultText.set('This change was not recorded. Start over before sending a new change.');
      this.resultKind.set('refused');
      this.commandReference.set(pending.commandId);
      return;
    }
    const projection = result.kind === ProviderResult.Ok ? result.value.projection : undefined;
    const changeIsCurrent = projection?.content === 'current' && projection.iam === 'current';
    if (result.kind === ProviderResult.Ok && result.value.operation === 'provider.key_saved'
      && changeIsCurrent) {
      const remainingChanges = without(this.pendingKeys(), providerIdValue);
      this.pendingKeys.set(remainingChanges);
      this.clearKeyDraft();
      this.replaceKeyDraft.set('');
      this.commandReference.set(pending.commandId);
      this.resultText.set('Key save confirmed. The input has been cleared.');
      this.resultKind.set('confirmed');
      this.liveStatus.set('Key save confirmed. The input has been cleared.');
      await this.refreshOne(providerIdValue);
      if (replacing) {
        this.replaceOpen.set(false);
      } else if (this.setupOpen()) {
        this.nextStep();
      }
      return;
    }
    if (result.kind === ProviderResult.Ok && result.value.operation === 'provider.key_saved') {
      this.resultText.set('Key saved. Its provider record is still applying. Check status again.');
      this.resultKind.set('applying');
      this.commandReference.set(pending.commandId);
      return;
    }
    await this.showCommandFailure('failed', pending.commandId, 'Key save');
    this.resultText.set('We could not tell whether the key was saved. Check its status before '
      + 'sending it again.');
    this.resultKind.set('unknown');
  }

  /** Start replacement only for a current connection with no outstanding changes. */
  protected startReplacement(provider: ProviderRow, opener: HTMLElement): void {
    if (this.busy() || this.hasRefreshError() || this.hasPendingFor(provider.providerId)) {
      return;
    }
    this.clearActionMessage();
    this.selectedProvider.set(provider);
    this.replaceProviderId.set(provider.providerId);
    this.replaceKeyDraft.set('');
    this.replaceKeyError.set('');
    this.focusedOpener = opener;
    this.replaceOpen.set(true);
  }

  /** Keep replacement input and validation separate from the initial setup form. */
  protected replacementKeyChanged(event: Event): void {
    this.replaceKeyDraft.set(inputValue(event));
    this.replaceKeyError.set('');
  }

  /** Resolve any earlier key change before submitting a replacement. */
  protected async replaceKey(): Promise<void> {
    if (this.hasRefreshError()) return;
    const providerIdValue = this.replaceProviderId();
    const provider = this.providerFor(providerIdValue);
    const key = this.replaceKeyDraft();
    if (providerIdValue && this.pendingKeys()[providerIdValue]) {
      this.replaceKeyError.set('Check this save before sending it again.');
      return;
    }
    if (!provider || this.busy() || !key) {
      if (!key) {
        this.replaceKeyError.set('Enter a key before saving.');
      }
      return;
    }
    const pending = {
      commandId: commandId(), expectedRevision: provider.revision, operation: 'key',
    };
    const pendingChanges = { ...this.pendingKeys(), [provider.providerId]: pending };
    this.pendingKeys.set(pendingChanges);
    await this.sendKey(provider.providerId, pending, key, true);
  }

  /** Discard the replacement secret and the selected connection on dismissal. */
  protected replaceClosed(): void {
    this.replaceOpen.set(false);
    this.replaceKeyDraft.set('');
    this.replaceKeyError.set('');
    this.replaceProviderId.set(undefined);
    this.selectedProvider.set(undefined);
  }

  /** Forget only the changes confirmed as unrecorded so a retry cannot duplicate a save. */
  protected startOver(): void {
    const id = this.replaceProviderId() ?? this.providerIdDraft();
    const create = this.pendingCreates()[id];
    const key = this.pendingKeys()[id];
    if (create?.notRecorded) {
      this.pendingCreates.set(without(this.pendingCreates(), id));
      this.providerIdDraft.set('');
      this.step.set('provider');
    } else if (key?.notRecorded) {
      this.pendingKeys.set(without(this.pendingKeys(), id));
      this.clearKeyDraft();
      this.replaceKeyDraft.set('');
    } else {
      return;
    }
    this.clearActionMessage();
    this.focusStepHeadingAfterRender();
  }

}
