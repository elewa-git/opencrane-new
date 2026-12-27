/** @file Keep the Models page in step with the registry and the connection under review. */

import { CheckAction } from '@opencrane/protocol-models-verification/command.types';
import { ProviderAction } from '@opencrane/protocol-models-providers/settings';
import { bothProjectionsCurrent } from '../../projections';
import { ProviderResult } from './requests/provider-api.types';
import { ProviderOperation, type ProviderCommand } from './requests/provider-command.types';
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
    this.selection.awaitAccess(models);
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
        this.commands.trackModels(remainingChanges);
        const confirmed = without(this.confirmedModels(), providerIdValue);
        if (result.value.revision !== undefined)
        {
          confirmed[providerIdValue] = result.value.revision;
        }
        this.selection.confirmModels(confirmed);
        this.feedback.report(
          'Model choices saved. They do not grant access.',
          SetupProgress.Confirmed,
        );
        await this.refreshOne(providerIdValue);
        if (this.setupOpen())
        {
          this.nextStep();
        }
      }
      else
      {
        this.feedback.report(
          'Model choices were recorded and are still applying. Check status.',
          SetupProgress.Applying,
        );
      }
      return;
    }
    this.feedback.report(
      `We could not tell whether models were saved. Check status before sending `
        + `again. Reference: ${pending.commandId}`,
      SetupProgress.Uncertain,
    );
    this.feedback.track(pending.commandId);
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
    this.commands.trackChecks(without(this.pendingChecks(), providerIdValue));
    this.clearActionMessage();
    this.feedback.announce('You can check this connection again.');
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
    this.selection.chooseModels([...models]);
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
    this.commands.trackModels(pendingChanges);
    this.clearActionMessage();
    this.feedback.report('Sending model choices.', SetupProgress.Applying);
    const body: ProviderCommand = {
      action: ProviderAction.Models, providerId: providerIdValue, commandId: pending.commandId,
      expectedRevision: pending.expectedRevision, models: this.selectedModels() };
    this.feedback.begin();
    const result = await sendProviderCommand('/api/org/providers', body, this.request.signal);
    this.feedback.finish();
    if (this.request.signal.aborted)
    {
      return;
    }
    if (result.kind !== ProviderResult.Ok)
    {
      if (mayForgetSetupCommand(result.kind))
      {
        const remainingChanges = without(this.pendingModels(), providerIdValue);
        this.commands.trackModels(remainingChanges);
      }
      await this.showCommandFailure(result.kind, pending.commandId, 'Model selection');
      return;
    }
    this.feedback.track(result.value.changeId ?? pending.commandId);
    this.feedback.report('Model choices recorded. Checking their status.', SetupProgress.Applying);
    this.feedback.announce('Model choices recorded. Checking whether they are current.');
    await this.checkModelsStatus(providerIdValue);
  }

  /** Keep saved models selected while allowing unsaved choices to change. */
  toggleModel(model: string, checked: boolean): void
  {
    const selected = this.selectedModels();
    if (checked && !selected.includes(model))
    {
      this.selection.chooseModels([...selected, model]);
    }
    if (!checked)
    {
      const keep = notEqualTo(model);
      const remaining = selected.filter(keep);
      this.selection.chooseModels(remaining);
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
    if (provider.provider === ProviderKind.openai)
      return 'OpenAI';
    return 'Anthropic';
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
    if (this.step() === SetupStep.Done)
      return 'Connection summary';
    return 'Connect a provider';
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
    const draft = this.draft();
    const name = draft.name.trim();
    return name.length > 0;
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
    if (this.enabledOnProvider(model))
      return true;
    const pending = this.pendingAccessModels();
    return pending.includes(model);
  }
  /** Include saved models even when the draft predates a refresh. */
  isModelSelected(model: string): boolean
  {
    const chosen = this.selectedModels();
    return chosen.includes(model) || this.enabledOnProvider(model);
  }

  /** Treat a saved model as selected even if it was missing from the earlier draft. */
  private enabledOnProvider(model: string): boolean
  {
    const provider = this.activeProvider();
    return provider?.enabledModels.includes(model) === true;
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
    this.commands.beginRetest();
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
    const reference = this.pendingKeys()[provider.providerId]?.commandId
      ?? this.pendingChecks()[provider.providerId]?.commandId
      ?? this.pendingModels()[provider.providerId]?.commandId
      ?? this.pendingCreates()[provider.providerId]?.commandId;
    if (reference === undefined)
      return '';
    return reference;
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
    this.feedback.track('');
    this.selection.chooseProvider(provider);
    this.selection.identify(provider.providerId);
    const openedDraft = { provider: provider.provider, name: provider.name };
    this.selection.edit(openedDraft);
    this.selection.chooseModels([...provider.enabledModels]);
    this.feedback.report('', SetupProgress.Checking);
    this.selection.showStep(provider.saved ? SetupStep.Verify : SetupStep.Key);
    rememberOpener();
    this.selection.open();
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
