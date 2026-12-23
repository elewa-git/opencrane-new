import { computed } from '@angular/core';
import { readProviders, readRegistry, type ProviderRow } from './provider-api';
import { ProviderChecksStore } from './provider-checks.store';
import type { ProviderView } from './provider-setup.types';
import { without } from './provider-page.store';

/** Exclude retired OpenAI connections from the organisation’s spending controls. */
function currentOpenAi(row: ProviderRow) {
  return row.provider === 'openai' && row.status !== 'retired';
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

  readonly connections = computed(this.openAiRows.bind(this));
  readonly status = computed(this.connectionStatus.bind(this));
  readonly advancedLink = computed(this.settingsLink.bind(this));
  readonly model = computed(this.testModel.bind(this));

  /** Limit this shortcut to OpenAI while keeping the full provider list available in settings. */
  private openAiRows() {
    return this.providers().filter(currentOpenAi);
  }

  /** Link to a specific connection only when there is exactly one to manage. */
  private settingsLink() {
    const rows = this.connections();
    if (rows.length !== 1) return '/org/models';
    return '/org/models?provider=' + encodeURIComponent(rows[0]!.providerId);
  }

  /** Explain access or loading failures before showing any saved connection status. */
  private connectionStatus() {
    switch (this.loadState()) {
      case 'access': return 'Sign in again to check this connection.';
      case 'forbidden': return 'Only owners and admins can manage this key.';
      case 'failed': return 'We couldn’t check this connection.';
      case 'retrying':
      case 'loading': return 'Checking connection…';
      case 'ready': return this.savedStatus();
    }
  }

  /** Distinguish saving a key, reaching OpenAI and receiving a model answer. */
  private savedStatus() {
    const rows = this.connections();
    if (rows.length > 1) return rows.length + ' connections';
    const row = rows[0];
    if (this.hasUnresolvedActiveChange() || (row && this.hasPendingFor(row.providerId))) {
      return 'Waiting for confirmation';
    }
    if (!row?.saved) return 'Connect with an API key';
    if (row.status === 'ready') return 'Connected and verified';
    if (row.reachable?.outcome !== 'pass') return 'Key saved · Check connection';
    if (row.modelAnswer?.outcome === 'budget_refused') return 'Test paused at spending limit';
    if (row.modelAnswer?.outcome === 'fail') return 'Connected · Model test failed';
    return 'Connected · Test a model';
  }

  /** Keep a refresh from replacing the setup draft or an unresolved result. */
  refresh(): void {
    if (this.setupOpen() || this.busy() || this.hasUnresolvedActiveChange()
      || this.loadState() === 'loading') return;
    void this.load();
  }

  /** Notify the spending page after removing provider data on access loss. */
  override clearProtectedData(): void {
    super.clearProtectedData();
    this.accessRefused();
  }

  /** Refresh spending after a permitted model test because the request may incur a charge. */
  override async runModelTest(): Promise<void> {
    if (!this.canRunModelTest()) return;
    await super.runModelTest();
    if (!this.request.signal.aborted) this.spendingChanged();
  }

  /** Recover outstanding checks from the provider list before enabling setup. */
  override async load() {
    this.loadStateValue.set('loading');
    const result = await readProviders(this.request.signal);
    if (this.request.signal.aborted) return;
    if (result.kind === 'forbidden') return this.clearForbiddenData();
    if (result.kind === 'access') return this.clearProtectedData();
    if (result.kind !== 'ok') {
      this.loadStateValue.set('failed');
      return;
    }
    this.providersValue.set(result.value.rows);
    this.restoreUnfinishedChecks(result.value.rows);
    this.loadStateValue.set('ready');
  }

  /**
   * Resume a single connection or its pending creation without guessing between several accounts.
   */
  async openConnection(rememberOpener: () => void) {
    if (this.busy() || this.connections().length > 1 || this.loadState() !== 'ready') return;
    const row = this.connections()[0];
    const pendingId = this.providerIdDraft();
    this.openSetup(rememberOpener);
    this.draftValue.set({ provider: 'openai', name: 'Organisation OpenAI' });
    // A lost create reply can leave us with a command but no provider row yet.
    if (this.pendingCreates()[pendingId]) {
      this.providerIdDraftValue.set(pendingId);
      return;
    }
    if (!row) return;
    this.providerIdDraftValue.set(row.providerId);
    this.stepValue.set(row.saved ? 'verify' : 'key');
    await this.prepareTest();
  }

  /** Create the provider if needed before attempting to store its first key. */
  async saveAndCheck() {
    if (this.busy() || this.hasUnresolvedActiveChange() || !this.keyDraft()) return;
    if (!this.providerIdDraft()) await this.createProvider();
    await this.saveNewKey();
  }

  /**
   * Check again for a saved key so concurrent setup by another admin cannot silently replace it.
   */
  private async saveNewKey() {
    if (this.hasUnresolvedActiveChange() || !this.keyDraft() || !this.setupOpen()) return;
    const provider = this.activeProvider();
    // A second admin may have saved a key while the creation receipt was applying.
    if (!provider || provider.saved || provider.provider !== 'openai') {
      this.clearKeyDraft();
      this.resultTextValue.set('Review this connection in Models & providers before continuing.');
      return;
    }
    await this.saveKey();
    this.clearKeyDraft();
    await this.checkSavedKey();
  }

  /** Wait for confirmation that the key was saved before attempting a connection check. */
  private async checkSavedKey() {
    if (!this.setupOpen() || this.hasUnresolvedActiveChange() || !this.activeProvider()?.saved) {
      return;
    }
    await this.checkConnection();
  }

  /** Check reachability for free before offering a separately authorised model test. */
  async checkConnection() {
    if (this.busy() || this.hasUnresolvedActiveChange()) return;
    await this.runReachability();
    await this.prepareTest();
  }

  /**
   * Resume setup from the saved result of the outstanding action without sending that action
   * again.
   */
  async checkStatus() {
    if (this.busy()) return;
    const id = this.providerIdDraft();
    this.keyErrorValue.set('');
    if (this.pendingCreates()[id]) {
      await this.checkCreateStatus(id);
      await this.saveNewKey();
    } else if (this.pendingKeys()[id]) {
      await this.checkKeyStatus(id, false);
      await this.checkSavedKey();
    } else if (this.pendingChecks()[id]) {
      const paid = this.pendingChecks()[id]?.operation === 'test';
      await this.checkVerificationStatus(id);
      if (paid && !this.request.signal.aborted) this.spendingChanged();
      await this.prepareTest();
    }
  }

  /** Retry an unrecorded free check without discarding the existing provider. */
  startAgain() {
    const id = this.providerIdDraft();
    const pending = this.pendingChecks()[id];
    if (pending?.notRecorded && pending.operation === 'reachability') {
      this.pendingChecksValue.set(without(this.pendingChecks(), id));
      this.clearActionMessage();
      return;
    }
    this.startOver();
  }

  /** Allow a restart only when the server reported that the pending action was never recorded. */
  canStartAgain() {
    const id = this.providerIdDraft();
    return this.pendingCreates()[id]?.notRecorded || this.pendingKeys()[id]?.notRecorded
      || this.pendingChecks()[id]?.notRecorded;
  }

  /** Offer a test only for a provider model that remains available in the registry. */
  private testModel() {
    const target = this.firstEnabledModel(this.activeProvider());
    if (target && this.registry().includes(target)) return target;
    return undefined;
  }

  /**
   * Load current models and clear earlier consent before offering a paid test on a reachable
   * connection.
   */
  async prepareTest() {
    const row = this.activeProvider();
    if (!this.setupOpen() || this.busy() || this.hasUnresolvedActiveChange()) return;
    if (row?.reachable?.outcome !== 'pass' || row.status === 'ready') return;
    this.registryValue.set([]);
    this.modelTestConsentValue.set(undefined);
    this.busyValue.set(true);
    const result = await readRegistry(this.request.signal);
    this.busyValue.set(false);
    if (this.request.signal.aborted) return;
    if (result.kind === 'forbidden') return this.clearForbiddenData();
    if (result.kind === 'access') return this.clearProtectedData();
    if (result.kind !== 'ok') {
      this.resultTextValue.set('We couldn’t load a model to test. Try again.');
      return;
    }
    const { models, taskRouting, priceTableId } = result.value;
    const model = row.enabledModels[0] ?? taskRouting['chat_turn']?.model ?? models[0];
    this.chooseTestModel(model, models);
    this.priceTableIdValue.set(priceTableId);
  }

  /** Send the admin to provider settings if the chosen model is no longer available. */
  private chooseTestModel(model: string | undefined, models: string[]) {
    this.registryValue.set(model && models.includes(model) ? [model] : []);
    if (!this.model()) this.resultTextValue.set('Choose an available model in Models & providers.');
  }
}
