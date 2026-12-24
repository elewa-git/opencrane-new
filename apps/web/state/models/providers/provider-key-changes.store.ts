/** @file Save a provider key and check an uncertain result without sending the secret again. */

import { bothProjectionsCurrent } from '../../projections';
import {
  ProviderResult,
} from './requests/provider-api.types';
import {
  ProviderAction, ProviderOperation, type ProviderCommand,
} from './requests/provider-command.types';
import { mayForgetSetupCommand, sendProviderCommand } from './requests/provider-api';
import { ProviderPageStore } from './provider-page.store';
import { without } from './setup/provider-list';
import { ProviderKind, type ProviderRow } from './requests/provider.types';
import { LoadState, SetupProgress, SetupStep, type PendingChange, type ProviderDraft } from './setup/provider-setup.types';

/** Track first saves and replacements under the same key operation. */
const pendingKey = 'key';

/** Identify the new connection before a creation receipt arrives. */
function providerId(): string
{
  return crypto.randomUUID();
}

/** Save a new key or its replacement only once at the revision the admin saw. */
export abstract class ProviderKeyChangesStore extends ProviderPageStore
{
  /** Begin setup with an empty key and fresh consent, remembering where focus should return. */
  openSetup(rememberOpener: () => void): void
  {
    if (this.loadState() !== LoadState.Ready || this.busy())
    {
      return;
    }
    rememberOpener();
    const newDraft: ProviderDraft = { provider: ProviderKind.openai, name: '' };
    this.draftValue.set(newDraft);
    this.stepValue.set(SetupStep.Provider);
    this.providerIdDraftValue.set('');
    this.resetTestConsent();
    this.commandReferenceValue.set('');
    this.selectedProviderValue.set(undefined);
    this.selectedModelsValue.set([]);
    this.keyDraftValue.set('');
    this.keyErrorValue.set('');
    this.resultTextValue.set('');
    this.resultKindValue.set(SetupProgress.Checking);
    this.setupOpenValue.set(true);
  }

  private chatSetupTarget: string | undefined;

  /** Keep the new connection visible when the admin arrived through a filtered overview link. */
  goToModels(): void
  {
    if (this.pendingAccessModels().length || this.busy())
      return;
    const connection = this.activeProvider();
    if (connection)
    {
      // A new connection can be created while Overview filters the list to a different one.
      this.view.showProvider(connection.providerId);
      if (connection.provider === ProviderKind.openai)
        this.chatSetupTarget = connection.providerId;
    }
    this.closeSetup();
  }

  /** Keep setup open during a save or unfinished access change and discard the key on close. */
  closeSetup(): void
  {
    if (this.busy() || this.pendingAccessModels().length > 0)
    {
      return;
    }
    this.setupOpenValue.set(false);
    this.clearKeyDraft();
    this.resetTestConsent();
  }

  /** Clear sensitive draft state after dismissal and move focus to chat setup when requested. */
  setupClosed(): void
  {
    if (this.pendingAccessModels().length > 0)
    {
      return;
    }
    this.setupOpenValue.set(false);
    this.clearKeyDraft();
    this.view.clearOpener();
    this.resetTestConsent();
    const id = this.chatSetupTarget;
    this.chatSetupTarget = undefined;
    if (id)
      this.view.focusChat(id);
  }

  /** Restrict the provider draft to supported options from the picker. */
  providerChanged(value: string): void
  {
    const provider = value === ProviderKind.anthropic ? ProviderKind.anthropic : ProviderKind.openai;
    const updatedDraft: ProviderDraft = { ...this.draft(), provider };
    this.draftValue.set(updatedDraft);
  }

  /** Keep edits to the display name separate from the selected provider type. */
  nameChanged(name: string): void
  {
    const updatedDraft: ProviderDraft = { ...this.draft(), name };
    this.draftValue.set(updatedDraft);
  }

  /** Clear the previous key error when the admin edits the draft. */
  keyChanged(value: string): void
  {
    this.keyDraftValue.set(value);
    this.keyErrorValue.set('');
  }

  /** Record the connection before asking the admin to supply its first key. */
  async createProvider(): Promise<void>
  {
    if (this.step() !== SetupStep.Provider)
    {
      return;
    }
    const draft = this.draft();
    const name = draft.name.trim();
    if (!name || this.busy() || this.pendingCreates()[this.providerIdDraft()])
    {
      return;
    }
    if (this.activeProvider())
    {
      this.nextStep();
      return;
    }
    const newId = providerId();
    const pending = { commandId: crypto.randomUUID(), expectedRevision: 0, operation: ProviderAction.Create };
    const pendingChanges = { ...this.pendingCreates(), [newId]: pending };
    this.pendingCreatesValue.set(pendingChanges);
    this.clearActionMessage();
    this.resultTextValue.set('Sending provider name.');
    this.resultKindValue.set(SetupProgress.Applying);
    const body: ProviderCommand = {
      action: ProviderAction.Create, provider: draft.provider, providerId: newId,
      commandId: pending.commandId, expectedRevision: 0, name };
    this.busyValue.set(true);
    const result = await sendProviderCommand('/api/org/providers', body, this.request.signal);
    this.busyValue.set(false);
    if (this.request.signal.aborted)
    {
      return;
    }
    if (result.kind !== ProviderResult.Ok)
    {
      if (mayForgetSetupCommand(result.kind))
      {
        const remainingChanges = without(this.pendingCreates(), newId);
        this.pendingCreatesValue.set(remainingChanges);
      }
      this.providerIdDraftValue.set(newId);
      await this.showCommandFailure(result.kind, pending.commandId, 'Provider creation');
      return;
    }
    this.providerIdDraftValue.set(newId);
    this.commandReferenceValue.set(result.value.changeId ?? pending.commandId);
    this.liveStatusValue.set('Provider name recorded. Checking its status.');
    this.resultTextValue.set('Provider name recorded. Checking its provider and access records.');
    this.resultKindValue.set(SetupProgress.Applying);
    await this.checkCreateStatus(newId);
  }

  /** Recover an unfinished creation without making a second connection. */
  async checkCreateStatus(providerIdValue: string): Promise<void>
  {
    const pending = this.pendingCreates()[providerIdValue];
    if (!pending || this.busy())
    {
      return;
    }
    const result = await this.readChangeStatus(providerIdValue, pending);
    if (!result)
    {
      return;
    }
    if (result.kind === ProviderResult.NotFound)
    {
      const notRecorded = { ...pending, notRecorded: true };
      const changes = { ...this.pendingCreates(), [providerIdValue]: notRecorded };
      this.pendingCreatesValue.set(changes);
      this.resultTextValue.set('This change was not recorded. Start over before sending a new change.');
      this.resultKindValue.set(SetupProgress.Refused);
      this.commandReferenceValue.set(pending.commandId);
      return;
    }
    if (result.kind === ProviderResult.Ok && result.value.operation === ProviderOperation.Created)
    {
      const projection = result.value.projection;
      const current = bothProjectionsCurrent(projection);
      if (current)
      {
        const remainingChanges = without(this.pendingCreates(), providerIdValue);
        this.pendingCreatesValue.set(remainingChanges);
        await this.refreshOne(providerIdValue);
        this.resultTextValue.set('Provider name saved. Continue to enter its key.');
        this.resultKindValue.set(SetupProgress.Confirmed);
        this.nextStep();
      }
      else
      {
        const applyingMessage = 'Provider name recorded. Its records are still applying. '
          + 'Check status.';
        this.resultTextValue.set(applyingMessage);
        this.resultKindValue.set(SetupProgress.Applying);
      }
      return;
    }
    this.resultTextValue.set('We could not tell whether the provider was created. '
      + `Check its status before sending again. Reference: ${pending.commandId}`);
    this.resultKindValue.set(SetupProgress.Uncertain);
    this.commandReferenceValue.set(pending.commandId);
  }

  /** Associate the initial key save with the connection currently being configured. */
  async saveKey(): Promise<void>
  {
    const newProviderId = this.providerIdDraft();
    const key = this.keyDraft();
    const provider = this.activeProvider();
    if (!newProviderId || !provider || this.busy())
    {
      return;
    }
    // Keep the original save locked until its status is known.
    if (this.pendingKeys()[newProviderId])
    {
      this.keyErrorValue.set('Check this save before sending it again.');
      return;
    }
    if (!key)
    {
      this.keyErrorValue.set('Enter a key before saving.');
      return;
    }
    const pending = {
      commandId: crypto.randomUUID(), expectedRevision: provider.revision, operation: pendingKey,
    };
    const pendingChanges = { ...this.pendingKeys(), [newProviderId]: pending };
    this.pendingKeysValue.set(pendingChanges);
    await this.sendKey(newProviderId, pending, key, false);
  }

  /** Track the save by its command reference so recovery does not require resending the key. */
  async sendKey(newProviderId: string, pending: PendingChange, key: string,
    replacing: boolean): Promise<void>
  {
    this.busyValue.set(true);
    this.clearActionMessage();
    this.resultTextValue.set('Sending key save.');
    this.resultKindValue.set(SetupProgress.Applying);
    const body = { commandId: pending.commandId, expectedRevision: pending.expectedRevision, key };
    const url = `/api/org/providers/${encodeURIComponent(newProviderId)}/key`;
    const result = await sendProviderCommand(url, body, this.request.signal);
    this.busyValue.set(false);
    if (this.request.signal.aborted)
    {
      return;
    }
    if (result.kind !== ProviderResult.Ok)
    {
      if (mayForgetSetupCommand(result.kind))
      {
        const remainingChanges = without(this.pendingKeys(), newProviderId);
        this.pendingKeysValue.set(remainingChanges);
      }
      await this.showCommandFailure(result.kind, pending.commandId, 'Key save');
      if (result.kind !== ProviderResult.Failed)
      {
        let message = 'The key save was refused. Refresh the provider before trying again.';
        if (result.kind === ProviderResult.Invalid)
        {
          message = 'The key was refused. Check the value.';
        }
        else if (result.kind === ProviderResult.NotFound)
        {
          message = 'The server could not find this provider. Refresh before saving the key.';
        }
        else if (result.kind === ProviderResult.Forbidden)
        {
          message = 'The server refused this key save. The provider list is still shown.';
        }
        if (replacing)
        {
          this.replaceKeyErrorValue.set(message);
        }
        else
        {
          this.keyErrorValue.set(message);
        }
      }
      else if (replacing)
      {
        this.replaceKeyErrorValue.set('The key outcome is unknown. Check status before sending again.');
      }
      else
      {
        this.keyErrorValue.set('The key outcome is unknown. Check status before sending again.');
      }
      return;
    }
    this.commandReferenceValue.set(result.value.changeId ?? pending.commandId);
    // Clear the write-only fields only after the server's 200 receipt.
    this.clearKeyDraft();
    this.replaceKeyDraftValue.set('');
    this.resultTextValue.set('Key save received. Checking the provider record before continuing.');
    this.resultKindValue.set(SetupProgress.Applying);
    this.liveStatusValue.set('Key save received. Checking its status.');
    await this.checkKeyStatus(newProviderId, replacing);
  }

  /** Check whether the server recorded the original key save or replacement. */
  async checkKeyStatus(providerIdValue: string, replacing: boolean): Promise<void>
  {
    const pending = this.pendingKeys()[providerIdValue];
    if (!pending || this.busy())
    {
      return;
    }
    const result = await this.readChangeStatus(providerIdValue, pending);
    if (!result)
    {
      return;
    }
    if (result.kind === ProviderResult.NotFound)
    {
      const notRecorded = { ...pending, notRecorded: true };
      const changes = { ...this.pendingKeys(), [providerIdValue]: notRecorded };
      this.pendingKeysValue.set(changes);
      this.resultTextValue.set('This change was not recorded. Start over before sending a new change.');
      this.resultKindValue.set(SetupProgress.Refused);
      this.commandReferenceValue.set(pending.commandId);
      return;
    }
    const projection = result.kind === ProviderResult.Ok ? result.value.projection : undefined;
    const changeIsCurrent = bothProjectionsCurrent(projection);
    if (result.kind === ProviderResult.Ok && result.value.operation === ProviderOperation.KeySaved
      && changeIsCurrent)
    {
      const remainingChanges = without(this.pendingKeys(), providerIdValue);
      this.pendingKeysValue.set(remainingChanges);
      this.clearKeyDraft();
      this.replaceKeyDraftValue.set('');
      this.commandReferenceValue.set(pending.commandId);
      this.resultTextValue.set('Key save confirmed. The input has been cleared.');
      this.resultKindValue.set(SetupProgress.Confirmed);
      this.liveStatusValue.set('Key save confirmed. The input has been cleared.');
      await this.refreshOne(providerIdValue);
      if (replacing)
      {
        this.replaceOpenValue.set(false);
      }
      else if (this.setupOpen())
      {
        this.nextStep();
      }
      return;
    }
    if (result.kind === ProviderResult.Ok && result.value.operation === ProviderOperation.KeySaved)
    {
      this.resultTextValue.set('Key saved. Its provider record is still applying. Check status again.');
      this.resultKindValue.set(SetupProgress.Applying);
      this.commandReferenceValue.set(pending.commandId);
      return;
    }
    await this.showCommandFailure(ProviderResult.Failed, pending.commandId, 'Key save');
    this.resultTextValue.set('We could not tell whether the key was saved. Check its status before '
      + 'sending it again.');
    this.resultKindValue.set(SetupProgress.Uncertain);
  }

  /** Start replacement only for a current connection with no outstanding changes. */
  startReplacement(provider: ProviderRow, rememberOpener: () => void): void
  {
    if (this.busy() || this.hasRefreshError() || this.hasPendingFor(provider.providerId))
    {
      return;
    }
    this.clearActionMessage();
    this.selectedProviderValue.set(provider);
    this.replaceProviderIdValue.set(provider.providerId);
    this.replaceKeyDraftValue.set('');
    this.replaceKeyErrorValue.set('');
    rememberOpener();
    this.replaceOpenValue.set(true);
  }

  /** Keep replacement input and validation separate from the initial setup form. */
  replacementKeyChanged(value: string): void
  {
    this.replaceKeyDraftValue.set(value);
    this.replaceKeyErrorValue.set('');
  }

  /** Resolve any earlier key change before submitting a replacement. */
  async replaceKey(): Promise<void>
  {
    if (this.hasRefreshError())
      return;
    const providerIdValue = this.replaceProviderId();
    const provider = this.providerFor(providerIdValue);
    const key = this.replaceKeyDraft();
    if (providerIdValue && this.pendingKeys()[providerIdValue])
    {
      this.replaceKeyErrorValue.set('Check this save before sending it again.');
      return;
    }
    if (!provider || this.busy() || !key)
    {
      if (!key)
      {
        this.replaceKeyErrorValue.set('Enter a key before saving.');
      }
      return;
    }
    const pending = {
      commandId: crypto.randomUUID(), expectedRevision: provider.revision, operation: pendingKey,
    };
    const pendingChanges = { ...this.pendingKeys(), [provider.providerId]: pending };
    this.pendingKeysValue.set(pendingChanges);
    await this.sendKey(provider.providerId, pending, key, true);
  }

  /** Discard the replacement secret and the selected connection on dismissal. */
  replaceClosed(): void
  {
    this.replaceOpenValue.set(false);
    this.replaceKeyDraftValue.set('');
    this.replaceKeyErrorValue.set('');
    this.replaceProviderIdValue.set(undefined);
    this.selectedProviderValue.set(undefined);
  }

  /** Forget only the changes confirmed as unrecorded so a retry cannot duplicate a save. */
  startOver(): void
  {
    const id = this.replaceProviderId() ?? this.providerIdDraft();
    const create = this.pendingCreates()[id];
    const key = this.pendingKeys()[id];
    if (create?.notRecorded)
    {
      this.pendingCreatesValue.set(without(this.pendingCreates(), id));
      this.providerIdDraftValue.set('');
      this.stepValue.set(SetupStep.Provider);
    }
    else if (key?.notRecorded)
    {
      this.pendingKeysValue.set(without(this.pendingKeys(), id));
      this.clearKeyDraft();
      this.replaceKeyDraftValue.set('');
    }
    else
    {
      return;
    }
    this.clearActionMessage();
    this.focusStepHeadingAfterRender();
  }

}
