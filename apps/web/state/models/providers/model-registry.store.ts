/** @file Keep the Models page in step with the registry and the connection under review. */

import { bothProjectionsCurrent } from '../../projections';
import { ProviderResult } from './requests/provider-api.types';
import { CheckAction, ProviderAction, ProviderOperation, type ProviderCommand } from './requests/provider-command.types';
import { mayForgetSetupCommand, sendProviderCommand } from './requests/provider-api';
import { ProviderChecksStore } from './provider-checks.store';
import { without } from './setup/provider-list';
import { Denial } from './table/model-table.types';
import { ProviderKind, type ProviderRow } from './requests/provider.types';
import { SetupProgress, SetupStep, type PendingChange } from './setup/provider-setup.types';
import { formatTime, providerStatus, providerFacts, isSettledOutcome } from './setup/provider-display';
import type { IntegrationFact } from '../../tools/details/facts/integration-facts.types';

/** Keep provider setup, model selection and the command references for one Models visit. */
export class ModelRegistryStore extends ProviderChecksStore
{
  /** Keep models selected until all changes made in their inline editors are confirmed. */
  pendingModelsChanged(models: string[]): void
  {
    this.pendingAccessModelsValue.set(models);
  }

  /** Wait for both model and permission updates before advancing setup. */
  async checkModelsStatus(providerIdValue: string): Promise<void>
  {
    const pending = this.pendingModels()[providerIdValue];
    if (!pending || this.busy())
    {
      return;
    }
    const result = await this.readChangeStatus(providerIdValue, pending);
    if (!result)
    {
      return;
    }
    if (result.kind === ProviderResult.Ok && result.value.operation === ProviderOperation.ModelsSelected)
    {
      const projection = result.value.projection;
      const isCurrent = bothProjectionsCurrent(projection);
      if (isCurrent)
      {
        const remainingChanges = without(this.pendingModels(), providerIdValue);
        this.pendingModelsValue.set(remainingChanges);
        const confirmed = without(this.confirmedModels(), providerIdValue);
        if (result.value.revision !== undefined)
        {
          confirmed[providerIdValue] = result.value.revision;
        }
        this.confirmedModelsValue.set(confirmed);
        this.resultTextValue.set('Model choices saved. They do not grant access.');
        this.resultKindValue.set(SetupProgress.Confirmed);
        await this.refreshOne(providerIdValue);
        if (this.setupOpen())
        {
          this.nextStep();
        }
      }
      else
      {
        this.resultTextValue.set('Model choices were recorded and are still applying. Check status.');
        this.resultKindValue.set(SetupProgress.Applying);
      }
      return;
    }
    this.resultTextValue.set(`We could not tell whether models were saved. Check status before sending `
      + `again. Reference: ${pending.commandId}`);
    this.resultKindValue.set(SetupProgress.Uncertain);
    this.commandReferenceValue.set(pending.commandId);
  }

  /** Offer a fresh check only for an unrecorded request that had no test charge. */
  canStartOverCheck(providerId: string): boolean
  {
    const pending = this.pendingChecks()[providerId];
    return !!pending?.notRecorded && pending.operation !== CheckAction.Test;
  }

  /** Clear the eligible check and restore focus to the step or provider row. */
  startOverCheck(providerIdValue = this.providerIdDraft()): string | undefined
  {
    if (!this.canStartOverCheck(providerIdValue) || this.busy())
    {
      return;
    }
    this.pendingChecksValue.set(without(this.pendingChecks(), providerIdValue));
    this.clearActionMessage();
    this.liveStatusValue.set('You can check this connection again.');
    if (this.setupOpen())
    {
      this.focusStepHeadingAfterRender();
      return undefined;
    }
    return providerIdValue;
  }

  /** Keep saved models and submit only a changed OpenAI selection. */
  async saveModels(): Promise<void>
  {
    const providerIdValue = this.providerIdDraft();
    const provider = this.providerFor(providerIdValue);
    if (!provider || this.busy() || this.hasPendingFor(providerIdValue))
    {
      return;
    }
    // Keep saved models even if a newer provider read added one after this draft opened.
    const models = new Set([...provider.enabledModels, ...this.selectedModels()]);
    this.selectedModelsValue.set([...models]);
    if (provider.provider !== ProviderKind.openai
      || sameModels(provider.enabledModels, this.selectedModels()))
    {
      this.nextStep();
      return;
    }
    const pending = {
      commandId: crypto.randomUUID(), expectedRevision: provider.revision, operation: ProviderAction.Models,
    };
    const pendingChanges = { ...this.pendingModels(), [providerIdValue]: pending };
    this.pendingModelsValue.set(pendingChanges);
    this.clearActionMessage();
    this.resultTextValue.set('Sending model choices.');
    this.resultKindValue.set(SetupProgress.Applying);
    const body: ProviderCommand = {
      action: ProviderAction.Models, providerId: providerIdValue, commandId: pending.commandId,
      expectedRevision: pending.expectedRevision, models: this.selectedModels() };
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
        const remainingChanges = without(this.pendingModels(), providerIdValue);
        this.pendingModelsValue.set(remainingChanges);
      }
      await this.showCommandFailure(result.kind, pending.commandId, 'Model selection');
      return;
    }
    this.commandReferenceValue.set(result.value.changeId ?? pending.commandId);
    this.resultTextValue.set('Model choices recorded. Checking their status.');
    this.resultKindValue.set(SetupProgress.Applying);
    this.liveStatusValue.set('Model choices recorded. Checking whether they are current.');
    await this.checkModelsStatus(providerIdValue);
  }

  /** Keep saved models selected while allowing unsaved choices to change. */
  toggleModel(model: string, checked: boolean): void
  {
    const selected = this.selectedModels();
    if (checked && !selected.includes(model))
    {
      this.selectedModelsValue.set([...selected, model]);
    }
    if (!checked)
    {
      this.selectedModelsValue.set(selected.filter(notEqualTo(model)));
    }
  }

  /** Show the saved facts shared with the connection summary. */
  providerFacts(provider: ProviderRow): IntegrationFact[]
  {
    return providerFacts(provider);
  }

  /** Use the service’s usual spelling when displaying the provider name. */
  providerTitle(provider: ProviderRow): string
  {
    return provider.provider === ProviderKind.openai ? 'OpenAI' : 'Anthropic';
  }

  /** Show the status of this saved connection. */
  statusFor(provider: ProviderRow): string
  {
    return providerStatus(provider);
  }

  /** Distinguish a provider without supported models from one with none enabled. */
  modelCount(provider: ProviderRow): string
  {
    if (provider.provider === ProviderKind.anthropic)
      return 'No supported models';
    return `${provider.enabledModels.length} enabled of ${this.registry().length}`;
  }

  /** Clear protected information according to the kind of access refusal. */
  tableDenied(kind: Denial): void
  {
    if (kind === Denial.Access)
      this.clearProtectedData();
    else
      this.clearForbiddenData();
  }

  /** Mark the final step as a summary so it is clear that setup has finished. */
  setupTitle(): string
  {
    return this.step() === SetupStep.Done ? 'Connection summary' : 'Connect a provider';
  }

  /** Choose the setup controls for the provider being connected. */
  isOpenAiDraft(): boolean
  {
    return this.draft().provider === ProviderKind.openai;
  }
  /** Keep the typed connection name visible while editing the draft. */
  providerNameDraft(): string
  {
    return this.draft().name;
  }
  /** Require a name with at least one visible character before continuing. */
  hasProviderName(): boolean
  {
    return this.draft().name.trim().length > 0;
  }
  /** Check whether the key field has content without displaying the key. */
  hasKey(): boolean
  {
    return this.keyDraft().length > 0;
  }
  /** Look up the key change for the connection being edited. */
  activePendingKey(): PendingChange | undefined
  {
    return this.pendingKeys()[this.providerIdDraft()];
  }
  /** Look up the unfinished check for the connection being edited. */
  activePendingCheck(): PendingChange | undefined
  {
    return this.pendingChecks()[this.providerIdDraft()];
  }
  /** Prevent removing a saved model or one awaiting an access change. */
  modelSelectionLocked(model: string): boolean
  {
    return this.activeProvider()?.enabledModels.includes(model) === true
      || this.pendingAccessModels().includes(model);
  }
  /** Include saved models even when the draft predates a refresh. */
  isModelSelected(model: string): boolean
  {
    return this.selectedModels().includes(model)
      || this.activeProvider()?.enabledModels.includes(model) === true;
  }
  /** Offer saved connection details only when the current row is present. */
  activeProviderExists(): boolean
  {
    return this.activeProvider() !== undefined;
  }
  /** Prevent another key submission before the current one is checked. */
  keyHasPending(): boolean
  {
    return this.activePendingKey() !== undefined;
  }
  /** Keep the original check available while its result is uncertain. */
  checkHasPending(): boolean
  {
    return this.activePendingCheck() !== undefined;
  }
  /** Offer model selection only for an existing OpenAI connection. */
  providerCanSelectModels(): boolean
  {
    return this.activeProvider()?.provider === ProviderKind.openai;
  }
  /** Explain why this provider cannot accept a model selection. */
  modelUnavailableText(): string
  {
    return 'Not available yet for this provider. The model selection command currently accepts '
      + 'OpenAI registry models.';
  }
  /** Distinguish an empty registry from a list with no current selection. */
  modelListEmpty(): boolean
  {
    return this.registry().length === 0;
  }
  /** Offer a test only when the current connection can accept a fresh check. */
  showModelTest(): boolean
  {
    const provider = this.activeProvider();
    if (!provider || provider.provider !== ProviderKind.openai || this.hasPendingFor(provider.providerId))
    {
      return false;
    }
    const fact = provider.modelAnswer;
    return !fact || fact.revision !== provider.revision || this.testingAgain();
  }
  /** Use a final test result only for the current connection revision. */
  hasSettledModelTest(): boolean
  {
    const provider = this.activeProvider();
    const fact = provider?.modelAnswer;
    return Boolean(provider && fact && fact.revision === provider.revision
      && isSettledOutcome(fact.outcome));
  }
  /** Require fresh consent before repeating a paid test. */
  testAgain(): void
  {
    if (this.hasUnresolvedActiveChange() || this.busy())
    {
      return;
    }
    this.modelTestConsentValue.set(undefined);
    this.testingAgainValue.set(true);
    this.clearActionMessage();
  }
  /** Show the key’s saved time independently of the most recent refresh. */
  savedWhen(provider: ProviderRow): string
  {
    return formatTime(provider.saved?.time);
  }
  /** Keep a connection locked while its previous change is still unresolved. */
  isActionLocked(provider: ProviderRow): boolean
  {
    return this.hasPendingFor(provider.providerId);
  }
  /** Find the original command reference to offer a status check. */
  pendingReference(provider: ProviderRow): string
  {
    return this.pendingKeys()[provider.providerId]?.commandId
      ?? this.pendingChecks()[provider.providerId]?.commandId
      ?? this.pendingModels()[provider.providerId]?.commandId
      ?? this.pendingCreates()[provider.providerId]?.commandId ?? '';
  }
  /** Offer a status check before inviting a replacement key. */
  keyChangeLabel(provider: ProviderRow): string
  {
    if (this.hasPendingFor(provider.providerId))
    {
      return 'Check status';
    }
    return 'Replace key';
  }
  /** Look up an unfinished change before offering a new action on the same provider. */
  async providerAction(
    provider: ProviderRow, rememberOpener: () => void, restoreFocus: (() => void) | undefined,
  ): Promise<void>
  {
    if (this.busy() || this.hasRefreshError())
    {
      return;
    }
    if (this.hasPendingFor(provider.providerId))
    {
      if (this.pendingCreates()[provider.providerId])
      {
        await this.checkCreateStatus(provider.providerId);
      }
      else if (this.pendingKeys()[provider.providerId])
      {
        await this.checkKeyStatus(provider.providerId, false);
      }
      else if (this.pendingModels()[provider.providerId])
      {
        await this.checkModelsStatus(provider.providerId);
      }
      else if (this.pendingChecks()[provider.providerId])
      {
        await this.checkVerificationStatus(provider.providerId);
      }
      if (restoreFocus)
        restoreFocus();
      return;
    }
    this.resetTestConsent();
    this.commandReferenceValue.set('');
    this.selectedProviderValue.set(provider);
    this.providerIdDraftValue.set(provider.providerId);
    const openedDraft = { provider: provider.provider, name: provider.name };
    this.draftValue.set(openedDraft);
    this.selectedModelsValue.set([...provider.enabledModels]);
    this.resultTextValue.set('');
    this.resultKindValue.set(SetupProgress.Checking);
    this.stepValue.set(provider.saved ? SetupStep.Verify : SetupStep.Key);
    rememberOpener();
    this.setupOpenValue.set(true);
  }
}

/** Select the remaining draft models when a choice is removed. */
function notEqualTo(value: string): (candidate: string) => boolean
{
  /** Retain each choice other than the model just removed. */
  function isDifferent(candidate: string): boolean
  {
    return candidate !== value;
  }
  return isDifferent;
}

/** Compare model choices independently of their display order. */
function sameModels(stored: string[], selected: string[]): boolean
{
  if (stored.length !== selected.length)
  {
    return false;
  }
  for (const model of stored)
  {
    if (!selected.includes(model))
    {
      return false;
    }
  }
  return true;
}
