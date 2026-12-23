import { signal } from '@angular/core';
import { readProvider, readProviderChange, readProviders, readRegistry,
  type ApiResult, type ProviderRow, type TaskRouting } from './provider-api';
import { formatTime, isSettledOutcome } from './provider-display';

import type {
  ProviderView, SetupStep, LoadState, PendingChange, PendingChanges, ProviderDraft, ModelTestConsent,
} from './provider-setup.types';

const steps: readonly SetupStep[] = ['provider', 'key', 'verify', 'models', 'access', 'done'];
const stepLabels: Record<SetupStep, string> = { provider: 'Provider', key: 'Key', verify: 'Verify',
  models: 'Models', access: 'Access', done: 'Summary' };

/** Keep one visit’s connection list, drafts and pending requests together. */
export abstract class ProviderPageStore
{

  protected readonly providersValue = signal<ProviderRow[]>([]);
  protected readonly registryValue = signal<string[]>([]);
  protected readonly routingValue = signal<TaskRouting>({});
  protected readonly loadStateValue = signal<LoadState>('loading');
  protected readonly loadedAtValue = signal<string | undefined>(undefined);
  protected readonly refreshErrorValue = signal(false);
  protected readonly liveStatusValue = signal('Loading providers and models.');
  protected readonly setupOpenValue = signal(false);
  protected readonly stepValue = signal<SetupStep>('provider');
  protected readonly draftValue = signal<ProviderDraft>({ provider: 'openai', name: '' });
  protected readonly selectedModelsValue = signal<string[]>([]);
  protected readonly confirmedModelsValue = signal<Record<string, number>>({});
  protected readonly pendingAccessModelsValue = signal<string[]>([]);
  protected readonly providerIdDraftValue = signal('');
  protected readonly keyDraftValue = signal('');
  protected readonly keyErrorValue = signal('');
  protected readonly busyValue = signal(false);
  protected readonly priceTableIdValue = signal('');
  protected readonly modelTestConsentValue = signal<ModelTestConsent | undefined>(undefined);
  protected readonly testingAgainValue = signal(false);
  protected readonly replaceProviderIdValue = signal<string | undefined>(undefined);
  // Keep each original command with its provider while another provider is open.
  protected readonly pendingCreatesValue = signal<PendingChanges>({});
  protected readonly pendingKeysValue = signal<PendingChanges>({});
  protected readonly pendingModelsValue = signal<PendingChanges>({});
  protected readonly pendingChecksValue = signal<PendingChanges>({});
  protected readonly resultTextValue = signal('');
  protected readonly resultKindValue = signal<'checking' | 'applying' | 'confirmed' | 'failed'
    | 'unknown' | 'blocked' | 'refused' | 'not_configured'>('checking');
  protected readonly commandReferenceValue = signal('');
  protected readonly selectedProviderValue = signal<ProviderRow | undefined>(undefined);
  protected readonly replaceOpenValue = signal(false);
  protected readonly replaceKeyDraftValue = signal('');
  protected readonly replaceKeyErrorValue = signal('');

  readonly providers = this.providersValue.asReadonly();
  readonly registry = this.registryValue.asReadonly();
  readonly routing = this.routingValue.asReadonly();
  readonly loadState = this.loadStateValue.asReadonly();
  readonly loadedAt = this.loadedAtValue.asReadonly();
  readonly refreshError = this.refreshErrorValue.asReadonly();
  readonly liveStatus = this.liveStatusValue.asReadonly();
  readonly setupOpen = this.setupOpenValue.asReadonly();
  readonly step = this.stepValue.asReadonly();
  readonly draft = this.draftValue.asReadonly();
  readonly selectedModels = this.selectedModelsValue.asReadonly();
  readonly confirmedModels = this.confirmedModelsValue.asReadonly();
  readonly pendingAccessModels = this.pendingAccessModelsValue.asReadonly();
  readonly providerIdDraft = this.providerIdDraftValue.asReadonly();
  readonly keyDraft = this.keyDraftValue.asReadonly();
  readonly keyError = this.keyErrorValue.asReadonly();
  readonly busy = this.busyValue.asReadonly();
  readonly priceTableId = this.priceTableIdValue.asReadonly();
  readonly modelTestConsent = this.modelTestConsentValue.asReadonly();
  readonly testingAgain = this.testingAgainValue.asReadonly();
  readonly replaceProviderId = this.replaceProviderIdValue.asReadonly();
  readonly pendingCreates = this.pendingCreatesValue.asReadonly();
  readonly pendingKeys = this.pendingKeysValue.asReadonly();
  readonly pendingModels = this.pendingModelsValue.asReadonly();
  readonly pendingChecks = this.pendingChecksValue.asReadonly();
  readonly resultText = this.resultTextValue.asReadonly();
  readonly resultKind = this.resultKindValue.asReadonly();
  readonly commandReference = this.commandReferenceValue.asReadonly();
  readonly selectedProvider = this.selectedProviderValue.asReadonly();
  readonly replaceOpen = this.replaceOpenValue.asReadonly();
  readonly replaceKeyDraft = this.replaceKeyDraftValue.asReadonly();
  readonly replaceKeyError = this.replaceKeyErrorValue.asReadonly();

  protected readonly view: ProviderView;

  /** Keep the screen’s focus and navigation actions separate from the setup state. */
  constructor(view: ProviderView)
  {
    this.view = view;
  }

  protected readonly request = new AbortController();
  private listReadInFlight = false;

  /** Stop outstanding provider requests when the settings view closes. */
  close(): void
  {
    // Stop late replies from changing a page that has been removed.
    this.request.abort();
  }

  /**
   * Refresh providers and model choices together while distinguishing a retry from the first
   * load.
   */
  async load(): Promise<void> {
    if (this.listReadInFlight || this.request.signal.aborted) {
      return;
    }
    this.listReadInFlight = true;
    this.liveStatusValue.set('Refreshing providers.');
    const hadRows = this.loadedAt() !== undefined;
    this.loadStateValue.set(hadRows ? 'retrying' : 'loading');
    const [providerResult, modelResult] = await Promise.all([
      this.checkReadAccess(readProviders(this.request.signal)),
      this.checkReadAccess(readRegistry(this.request.signal)),
    ]);
    this.listReadInFlight = false;
    if (this.request.signal.aborted) {
      return;
    }
    if (providerResult.kind !== 'ok' || modelResult.kind !== 'ok') {
      this.refreshErrorValue.set(hadRows);
      this.loadStateValue.set(hadRows ? 'ready' : 'failed');
      this.liveStatusValue.set(hadRows
        ? 'Refresh failed. The last loaded provider and model data is still shown.'
        : 'Providers or models could not be loaded. Refresh to try again.');
      return;
    }
    this.providersValue.set(providerResult.value.rows);
    this.restoreUnfinishedChecks(providerResult.value.rows);
    this.registryValue.set(modelResult.value.models);
    this.priceTableIdValue.set(modelResult.value.priceTableId);
    this.modelTestConsentValue.set(undefined);
    this.routingValue.set(modelResult.value.taskRouting);
    this.loadedAtValue.set(providerResult.value.loadedAt);
    this.refreshErrorValue.set(false);
    this.loadStateValue.set('ready');
    this.liveStatusValue.set('Providers and models loaded.');
  }

  /** Handle an access refusal immediately even if another read is still running. */
  private async checkReadAccess<T>(read: Promise<ApiResult<T>>): Promise<ApiResult<T>> {
    const result = await read;
    if (this.request.signal.aborted) {
      return result;
    }
    // Clear access as soon as either read refuses it, even if the other read never finishes.
    if (result.kind === 'access') {
      this.clearProtectedData();
    } else if (result.kind === 'forbidden') {
      this.clearForbiddenData();
    }
    return result;
  }

  /** Show when a refresh is already under way. */
  retryLabel(): string {
    return this.loadState() === 'retrying' ? 'Refreshing…' : 'Refresh';
  }
  /** Prevent another refresh during a retry or after the view has closed. */
  canRefresh(): boolean {
    return this.loadState() !== 'retrying' && !this.request.signal.aborted;
  }
  /** Require a completed read before displaying saved providers. */
  showProviderList(): boolean {
    return this.loadedAt() !== undefined && this.providers().length > 0;
  }
  /** Focus on the connection named in the incoming link when it is available. */
  visibleProviders(): ProviderRow[] {
    const requestedId = this.view.requestedId();
    if (!requestedId) return this.providers();
    for (const provider of this.providers()) {
      if (provider.providerId === requestedId) return [provider];
    }
    return this.providers();
  }
  /** Offer first-time setup only after a successful empty read. */
  showEmptyProviders(): boolean {
    return this.loadedAt() !== undefined && this.providers().length === 0;
  }
  /** Let editing controls recognise a stale provider list after a failed refresh. */
  hasRefreshError(): boolean {
    return this.refreshError();
  }
  /** Keep loading, missing setup and permission problems visually distinct. */
  statusKind(): 'checking' | 'failed' | 'access_changed' | 'not_configured' | 'refused' {
    if (this.loadState() === 'loading') {
      return 'checking';
    }
    if (this.loadState() === 'access') {
      return 'access_changed';
    }
    if (this.loadState() === 'forbidden') {
      return 'refused';
    }
    if (this.loadState() === 'failed') {
      return 'failed';
    }
    return 'not_configured';
  }
  /** Explain why the current provider list cannot be shown. */
  statusMessage(): string {
    if (this.loadState() === 'loading') {
      return 'Loading providers and models…';
    }
    if (this.loadState() === 'access') {
      return 'Access changed';
    }
    if (this.loadState() === 'forbidden') {
      return 'Owner or Admin role required';
    }
    return 'Provider data is unavailable';
  }
  /** Give the viewer an appropriate recovery step for the current access state. */
  statusDetail(): string {
    if (this.loadState() === 'access') {
      return 'Provider data was cleared. Ask an Owner or Admin.';
    }
    if (this.loadState() === 'forbidden') {
      return 'Provider settings can be changed by an Owner or Admin.';
    }
    return 'Refresh to try loading the provider list again.';
  }
  /** Show when the displayed provider data was last obtained. */
  checkedWhen(): string {
    return this.loadedAt() ? formatTime(this.loadedAt()) : '';
  }
  /** Advance only after the current change finishes and discard previous test consent. */
  nextStep(): void {
    if (this.busy() || this.hasUnresolvedActiveChange()) {
      return;
    }
    this.clearActionMessage();
    this.modelTestConsentValue.set(undefined);
    const index = steps.indexOf(this.step());
    if (index < steps.length - 1) {
      this.stepValue.set(steps[index + 1] ?? 'done');
      this.focusStepHeadingAfterRender();
    }
  }

  /** Keep unfinished changes on their current step when navigating backwards. */
  previousStep(): void {
    if (this.busy() || this.hasUnresolvedActiveChange()) {
      return;
    }
    this.clearActionMessage();
    this.modelTestConsentValue.set(undefined);
    const index = steps.indexOf(this.step());
    if (index > 0) {
      this.stepValue.set(steps[index - 1] ?? 'provider');
      this.focusStepHeadingAfterRender();
    }
  }

  /** Use a consistent title for the current setup step. */
  stepLabel(): string {
    return stepLabels[this.step()];
  }
  /** Count setup steps from one for the progress indicator. */
  stepNumber(): number {
    return steps.indexOf(this.step()) + 1;
  }
  /** Look up a saved connection by its stable identifier. */
  providerFor(id: string | undefined): ProviderRow | undefined {
    if (!id) {
      return undefined;
    }
    return this.providers().find(matchesProvider(id));
  }

  /** Resolve the setup draft against the latest list of saved providers. */
  activeProvider(): ProviderRow | undefined {
    return this.providerFor(this.providerIdDraft());
  }
  /** Use the draft name until the provider is available in the saved list. */
  activeProviderName(): string {
    return this.activeProvider()?.name ?? this.draft().name;
  }
  /** Prevent competing actions on a provider with an outstanding command. */
  hasPendingFor(id: string): boolean {
    return Boolean(this.pendingCreates()[id] || this.pendingKeys()[id]
      || this.pendingModels()[id] || this.pendingChecks()[id]);
  }
  /** Keep setup on the current connection until its changes have a known outcome. */
  hasUnresolvedActiveChange(): boolean {
    const id = this.providerIdDraft();
    return Boolean(this.pendingCreates()[id] || this.pendingKeys()[id]
      || this.pendingModels()[id] || this.pendingChecks()[id]);
  }

  /** Recover unresolved provider checks after a reload without replacing local attempts. */
  restoreUnfinishedChecks(rows: ProviderRow[]): void {
    const pending = { ...this.pendingChecks() };
    for (const row of rows) {
      if (pending[row.providerId]) {
        continue;
      }
      const modelAnswer = unfinishedCheck(row.modelAnswer, row.revision, 'test');
      const reachability = unfinishedCheck(row.reachable, row.revision, 'reachability');
      // Recover the paid test first if both attempts are still being checked.
      const original = modelAnswer ?? reachability;
      if (original) {
        pending[row.providerId] = original;
      }
    }
    this.pendingChecksValue.set(pending);
  }

  /** Choose a safe recovery action for refusals, conflicting edits and uncertain saves. */
  async showCommandFailure(
    kind: 'access' | 'forbidden' | 'unpriced' | 'invalid' | 'conflict' | 'not_found' | 'failed',
    reference: string, label: string,
  ): Promise<void> {
    if (kind === 'access') {
      this.clearProtectedData();
      return;
    }
    if (kind === 'forbidden') {
      // A command can refuse a provider setting without removing the person's role.
      this.busyValue.set(true);
      const access = await readProviders(this.request.signal);
      this.busyValue.set(false);
      if (this.request.signal.aborted) {
        return;
      }
      if (access.kind === 'access') {
        this.clearProtectedData();
        return;
      }
      if (access.kind === 'forbidden') {
        this.clearForbiddenData();
        return;
      }
      this.commandReferenceValue.set(reference);
      const refusedMessage = label.endsWith('read')
        ? 'The server refused this read. Nothing was sent.'
        : 'The server refused this change. The provider list is still shown.';
      this.resultTextValue.set(refusedMessage);
      this.resultKindValue.set('refused');
      return;
    }
    if (kind === 'unpriced') {
      this.resultTextValue.set('No price is available for this model, so it was not tested.');
      this.resultKindValue.set('refused');
      return;
    }
    if (kind === 'invalid' || kind === 'conflict') {
      this.commandReferenceValue.set(reference);
      this.resultTextValue.set(kind === 'invalid' ? `${label} was refused. Check the entered values.`
        : 'Provider settings changed. Refresh the provider before continuing.');
      this.resultKindValue.set('refused');
      return;
    }
    if (kind === 'not_found') {
      this.commandReferenceValue.set(reference);
      this.resultTextValue.set('The server could not find this provider. Refresh before trying again.');
      this.resultKindValue.set('refused');
      return;
    }
    this.commandReferenceValue.set(reference);
    const action = label.toLowerCase();
    const lostReply = `${label} reply was lost. We could not tell whether ${action} was recorded. `;
    this.resultTextValue.set(lostReply
      + 'Check its status before sending again.');
    this.resultKindValue.set('unknown');
    this.liveStatusValue.set(`${label} outcome is unknown. Check status before sending again.`);
  }

  /** Ask about the original command without sending another change. */
  async readChangeStatus(id: string, pending: PendingChange) {
    this.busyValue.set(true);
    this.resultTextValue.set('Checking the original change. Nothing is being sent again.');
    const result = await readProviderChange(id, pending.commandId, this.request.signal);
    this.busyValue.set(false);
    if (this.request.signal.aborted) {
      return undefined;
    }
    if (result.kind === 'access') {
      this.clearProtectedData();
      return undefined;
    }
    if (result.kind === 'forbidden') {
      this.clearForbiddenData();
      return undefined;
    }
    return result;
  }

  /** Remove the preceding result and reference before showing another action. */
  clearActionMessage(): void {
    this.resultTextValue.set('');
    this.commandReferenceValue.set('');
  }

  /** Prevent a previous agreement to a paid test from carrying over to another attempt. */
  resetTestConsent(): void {
    this.modelTestConsentValue.set(undefined);
    this.testingAgainValue.set(false);
  }

  /** Discard the secret once setup no longer needs the typed value. */
  clearKeyDraft(): void {
    this.keyDraftValue.set('');
  }

  /** Wait for Angular to display the next step before moving focus to its title. */
  focusStepHeadingAfterRender(): void {
    this.view.focusStep();
  }

  /** Cancel pending reads and discard private provider state when the viewer loses access. */
  clearProtectedData(): void {
    this.request.abort();
    this.pendingCreatesValue.set({});
    this.pendingKeysValue.set({});
    this.pendingModelsValue.set({});
    this.confirmedModelsValue.set({});
    this.pendingAccessModelsValue.set([]);
    this.pendingChecksValue.set({});
    this.draftValue.set({ provider: 'openai', name: '' });
    this.keyErrorValue.set('');
    this.replaceKeyErrorValue.set('');
    this.busyValue.set(false);
    this.refreshErrorValue.set(false);
    this.selectedProviderValue.set(undefined);
    this.selectedModelsValue.set([]);
    this.providerIdDraftValue.set('');
    this.replaceProviderIdValue.set(undefined);
    this.resetTestConsent();
    this.resultTextValue.set('');
    this.commandReferenceValue.set('');
    this.providersValue.set([]);
    this.registryValue.set([]);
    this.priceTableIdValue.set('');
    this.routingValue.set({});
    this.loadedAtValue.set(undefined);
    this.loadStateValue.set('access');
    this.setupOpenValue.set(false);
    this.replaceOpenValue.set(false);
    this.clearKeyDraft();
    this.replaceKeyDraftValue.set('');
    this.liveStatusValue.set('Access changed. Provider data was cleared. Ask an Owner or Admin.');
  }

  /** Remove protected data before explaining the role required to change provider settings. */
  clearForbiddenData(): void {
    this.clearProtectedData();
    this.loadStateValue.set('forbidden');
    this.liveStatusValue.set('Provider settings need the Owner or Admin role.');
  }

  /** Keep the current dialog in place until the changed provider has been read again. */
  async refreshOne(providerIdValue: string): Promise<void> {
    // Keep the dialog in place until the updated provider has been read.
    this.busyValue.set(true);
    const result = await readProvider(providerIdValue, this.request.signal);
    this.busyValue.set(false);
    if (this.request.signal.aborted) {
      return;
    }
    if (result.kind === 'access') {
      this.clearProtectedData();
      return;
    }
    if (result.kind === 'forbidden') {
      this.clearForbiddenData();
      return;
    }
    if (result.kind !== 'ok') {
      return;
    }
    const updatedProviders = replaceProvider(this.providers(), result.value);
    this.providersValue.set(updatedProviders);
    this.restoreUnfinishedChecks(updatedProviders);
    if (this.providerIdDraft() === providerIdValue) {
      this.selectedProviderValue.set(result.value);
    }
  }

}

/** Remove a completed operation without mutating the previous signal value. */
export function without<T>(record: Record<string, T>, key: string): Record<string, T> {
  const result = { ...record };
  delete result[key];
  return result;
}

/** Build a lookup for the same provider across refreshed lists. */
function matchesProvider(providerIdValue: string): (provider: ProviderRow) => boolean {
  /** Match the connection by identifier so renaming it does not break selection. */
  function hasMatchingId(provider: ProviderRow): boolean {
    return provider.providerId === providerIdValue;
  }
  return hasMatchingId;
}

/** Update the affected provider in place or include a newly created connection. */
function replaceProvider(rows: ProviderRow[], updated: ProviderRow): ProviderRow[] {
  let found = false;
  const next: ProviderRow[] = [];
  for (const row of rows) {
    if (row.providerId === updated.providerId) {
      next.push(updated);
      found = true;
    } else {
      next.push(row);
    }
  }
  if (!found) {
    next.push(updated);
  }
  return next;
}

/** Recover only unresolved checks that belong to the current provider revision. */
function unfinishedCheck(fact: ProviderRow['modelAnswer'], revision: number,
  operation: 'test' | 'reachability'): PendingChange | undefined {
  if (!fact || fact.revision !== revision || isSettledOutcome(fact.outcome, operation)) {
    return undefined;
  }
  return { commandId: fact.attemptId ?? fact.changeId, expectedRevision: revision, operation };
}
