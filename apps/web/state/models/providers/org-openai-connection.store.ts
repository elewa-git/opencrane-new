/** @file Let Spending manage an organisation’s OpenAI connection with the same checks as Models. */

import { computed } from '@angular/core';
import { CheckAction } from '@opencrane/protocol-models-verification/command.types';
import { ProviderStatus } from '@opencrane/protocol-models-providers/settings';
import { readProviders, readRegistry } from './requests/provider-api';
import { ProviderChecksStore } from './provider-checks.store';
import { ProviderResult } from './requests/provider-api.types';
import { ProviderKind, type ProviderRow } from './requests/provider.types';
import { CheckOutcome, LoadState, SetupStep, type ProviderView } from './setup/provider-setup.types';
import { without } from './setup/provider-list';

/** Exclude retired OpenAI connections from the organisation’s spending controls. */
function currentOpenAi(row: ProviderRow)
{
  return row.provider === ProviderKind.openai && row.status !== ProviderStatus.Retired;
}

/** Manage a single organisation OpenAI connection while the Spending panel is open. */
export class OrgOpenAiConnectionStore extends ProviderChecksStore
{
  private readonly accessRefused: () => void;
  private readonly spendingChanged: () => void;

  /** Tell Spending when access ends or a priced check may have affected usage. */
  constructor(view: ProviderView, accessRefused: () => void, spendingChanged: () => void)
  {
    super(view);
    this.accessRefused = accessRefused;
    this.spendingChanged = spendingChanged;
  }

  /** Offer only OpenAI connections that have not been retired. */
  readonly connections = computed(this.openAiRows.bind(this));
  /** Explain whether this connection can be managed from Spending. */
  readonly status = computed(this.connectionStatus.bind(this));
  /** Open the matching connection or the full list when there is no unique match. */
  readonly advancedLink = computed(this.settingsLink.bind(this));
  /** Show the model to be used for the next priced test. */
  readonly model = computed(this.testModel.bind(this));

  /** Limit this shortcut to OpenAI while keeping the full provider list available in settings. */
  private openAiRows()
  {
    const rows = this.providers();
    return rows.filter(currentOpenAi);
  }

  /** Link to a specific connection only when there is exactly one to manage. */
  private settingsLink()
  {
    const rows = this.connections();
    if (rows.length !== 1)
      return '/org/models';
    return '/org/models?provider=' + encodeURIComponent(rows[0]!.providerId);
  }

  /** Explain access or loading failures before showing any saved connection status. */
  private connectionStatus()
  {
    switch (this.loadState())
    {
      case LoadState.Access:
        return 'Sign in again to check this connection.';
      case LoadState.Forbidden:
        return 'Only owners and admins can manage this key.';
      case LoadState.Failed:
        return 'We couldn’t check this connection.';
      case LoadState.Retrying:
      case LoadState.Loading:
        return 'Checking connection…';
      case LoadState.Ready:
        return this.savedStatus();
    }
  }

  /** Distinguish saving a key, reaching OpenAI and receiving a model answer. */
  private savedStatus()
  {
    const rows = this.connections();
    if (rows.length > 1)
      return rows.length + ' connections';
    const row = rows[0];
    if (this.hasUnresolvedActiveChange() || (row && this.hasPendingFor(row.providerId)))
    {
      return 'Waiting for confirmation';
    }
    if (!row?.saved)
      return 'Connect with an API key';
    if (row.status === ProviderStatus.Ready)
      return 'Connected and verified';
    if (row.reachable?.outcome !== CheckOutcome.Passed)
      return 'Key saved · Check connection';
    if (row.modelAnswer?.outcome === CheckOutcome.BudgetRefused)
      return 'Test paused at spending limit';
    if (row.modelAnswer?.outcome === CheckOutcome.Failed)
      return 'Connected · Model test failed';
    return 'Connected · Test a model';
  }

  /** Keep a refresh from replacing the setup draft or an unresolved result. */
  refresh(): void
  {
    if (this.setupOpen() || this.busy() || this.hasUnresolvedActiveChange()
      || this.loadState() === LoadState.Loading)
      return;
    void this.load();
  }

  /** Notify the spending page after removing provider data on access loss. */
  override clearProtectedData(): void
  {
    super.clearProtectedData();
    this.accessRefused();
  }

  /** Refresh spending after a permitted model test because the request may incur a charge. */
  override async runModelTest(): Promise<void>
  {
    if (!this.canRunModelTest())
      return;
    await super.runModelTest();
    if (!this.request.signal.aborted)
      this.spendingChanged();
  }

  /** Recover outstanding checks from the provider list before enabling setup. */
  override async load()
  {
    this.catalogue.markRead(LoadState.Loading);
    const result = await readProviders(this.request.signal);
    if (this.request.signal.aborted)
      return;
    if (result.kind === ProviderResult.Forbidden)
      return this.clearForbiddenData();
    if (result.kind === ProviderResult.Access)
      return this.clearProtectedData();
    if (result.kind !== ProviderResult.Ok)
    {
      this.catalogue.markRead(LoadState.Failed);
      return;
    }
    this.catalogue.showProviders(result.value.rows);
    this.restoreUnfinishedChecks(result.value.rows);
    this.catalogue.markRead(LoadState.Ready);
  }

  /**
   * Resume a single connection or its pending creation without guessing between several accounts.
   */
  async openConnection(rememberOpener: () => void)
  {
    if (this.busy() || this.connections().length > 1 || this.loadState() !== LoadState.Ready)
      return;
    const row = this.connections()[0];
    const pendingId = this.providerIdDraft();
    this.openSetup(rememberOpener);
    this.selection.edit({ provider: ProviderKind.openai, name: 'Organisation OpenAI' });
    // A lost create reply can leave us with a command but no provider row yet.
    if (this.pendingCreates()[pendingId])
    {
      this.selection.identify(pendingId);
      return;
    }
    if (!row)
      return;
    this.selection.identify(row.providerId);
    this.selection.showStep(row.saved ? SetupStep.Verify : SetupStep.Key);
    await this.prepareTest();
  }

  /** Create the provider if needed before attempting to store its first key. */
  async saveAndCheck()
  {
    if (this.busy() || this.hasUnresolvedActiveChange() || !this.keyDraft())
      return;
    if (!this.providerIdDraft())
      await this.createProvider();
    await this.saveNewKey();
  }

  /**
   * Check again for a saved key so concurrent setup by another admin cannot silently replace it.
   */
  private async saveNewKey()
  {
    if (this.hasUnresolvedActiveChange() || !this.keyDraft() || !this.setupOpen())
      return;
    const provider = this.activeProvider();
    // A second admin may have saved a key while the creation receipt was applying.
    if (!provider || provider.saved || provider.provider !== ProviderKind.openai)
    {
      this.clearKeyDraft();
      this.feedback.explain('Review this connection in Models & providers before continuing.');
      return;
    }
    await this.saveKey();
    this.clearKeyDraft();
    await this.checkSavedKey();
  }

  /** Wait for confirmation that the key was saved before attempting a connection check. */
  private async checkSavedKey()
  {
    if (!this.setupOpen() || this.hasUnresolvedActiveChange() || !this.activeProvider()?.saved)
    {
      return;
    }
    await this.checkConnection();
  }

  /** Check reachability for free before offering a separately authorised model test. */
  async checkConnection()
  {
    if (this.busy() || this.hasUnresolvedActiveChange())
      return;
    await this.runReachability();
    await this.prepareTest();
  }

  /**
   * Resume setup from the saved result of the outstanding action without sending that action
   * again.
   */
  async checkStatus()
  {
    if (this.busy())
      return;
    const id = this.providerIdDraft();
    this.keys.explainInitial('');
    if (this.pendingCreates()[id])
    {
      await this.checkCreateStatus(id);
      await this.saveNewKey();
    }
    else if (this.pendingKeys()[id])
    {
      await this.checkKeyStatus(id, false);
      await this.checkSavedKey();
    }
    else if (this.pendingChecks()[id])
    {
      const paid = this.pendingChecks()[id]?.operation === CheckAction.Test;
      await this.checkVerificationStatus(id);
      if (paid && !this.request.signal.aborted)
        this.spendingChanged();
      await this.prepareTest();
    }
  }

  /** Retry an unrecorded free check without discarding the existing provider. */
  startAgain()
  {
    const id = this.providerIdDraft();
    const pending = this.pendingChecks()[id];
    if (pending?.notRecorded && pending.operation === CheckAction.Reachability)
    {
      this.commands.trackChecks(without(this.pendingChecks(), id));
      this.clearActionMessage();
      return;
    }
    this.startOver();
  }

  /** Allow a restart only when the server reported that the pending action was never recorded. */
  canStartAgain()
  {
    const id = this.providerIdDraft();
    return this.pendingCreates()[id]?.notRecorded || this.pendingKeys()[id]?.notRecorded
      || this.pendingChecks()[id]?.notRecorded;
  }

  /** Offer a test only for a provider model that remains available in the registry. */
  private testModel()
  {
    const target = this.firstEnabledModel(this.activeProvider());
    if (!target)
      return undefined;
    const models = this.registry();
    if (models.includes(target))
      return target;
    return undefined;
  }

  /**
   * Load current models and clear earlier consent before offering a paid test on a reachable
   * connection.
   */
  async prepareTest()
  {
    const row = this.activeProvider();
    if (!this.setupOpen() || this.busy() || this.hasUnresolvedActiveChange())
      return;
    if (row?.reachable?.outcome !== CheckOutcome.Passed || row.status === ProviderStatus.Ready)
      return;
    this.catalogue.offerModels([]);
    this.commands.clearConsent();
    this.feedback.begin();
    const result = await readRegistry(this.request.signal);
    this.feedback.finish();
    if (this.request.signal.aborted)
      return;
    if (result.kind === ProviderResult.Forbidden)
      return this.clearForbiddenData();
    if (result.kind === ProviderResult.Access)
      return this.clearProtectedData();
    if (result.kind !== ProviderResult.Ok)
    {
      this.feedback.explain('We couldn’t load a model to test. Try again.');
      return;
    }
    const { models, taskRouting, priceTableId } = result.value;
    const model = row.enabledModels[0] ?? taskRouting['chat_turn']?.model ?? models[0];
    this.chooseTestModel(model, models);
    this.catalogue.usePrices(priceTableId);
  }

  /** Send the admin to provider settings if the chosen model is no longer available. */
  private chooseTestModel(model: string | undefined, models: string[])
  {
    this.catalogue.offerModels(model && models.includes(model) ? [model] : []);
    if (!this.model())
      this.feedback.explain('Choose an available model in Models & providers.');
  }
}
