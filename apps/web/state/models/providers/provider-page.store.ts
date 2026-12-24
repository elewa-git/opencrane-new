/** @file Keep model provider setup and recovery with the organisation’s checked registry. */

import { signal } from '@angular/core';
import { readProvider, readProviderChange, readProviders, readRegistry } from './requests/provider-api';
import { matchesProvider, replaceProvider, unfinishedCheck } from './setup/provider-list';
import { formatTime, steps, stepLabels, stepNames } from './setup/provider-display';

import type { PresentationState } from '../../../src/app/core/presentation.types';
import { ProviderKind, type ProviderRow, type TaskRouting } from './requests/provider.types';
import { CheckAction } from './requests/provider-command.types';
import { ProviderResult, type ApiResult, type ProviderFailure } from './requests/provider-api.types';
import {
  SetupStep, LoadState, SetupProgress,
  type ProviderView, type PendingChange, type PendingChanges,
  type ProviderDraft, type ModelTestConsent,
} from './setup/provider-setup.types';

/** Distinguish loss of permission from an unsuccessful provider check. */
const accessLost = 'access_changed';

/** Keep one visit’s connection list, drafts and pending requests together. */
export abstract class ProviderPageStore
{
  /** Show the same step labels in navigation and the current form. */
  readonly stepNames = stepNames;
  protected readonly providersValue = signal<ProviderRow[]>([]);
  protected readonly registryValue = signal<string[]>([]);
  protected readonly routingValue = signal<TaskRouting>({});
  protected readonly loadStateValue = signal<LoadState>(LoadState.Loading);
  protected readonly loadedAtValue = signal<string | undefined>(undefined);
  protected readonly refreshErrorValue = signal(false);
  protected readonly liveStatusValue = signal('Loading providers and models.');
  protected readonly setupOpenValue = signal(false);
  protected readonly stepValue = signal<SetupStep>(SetupStep.Provider);
  protected readonly draftValue = signal<ProviderDraft>({ provider: ProviderKind.openai, name: '' });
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
  protected readonly resultKindValue = signal<SetupProgress>(SetupProgress.Checking);
  protected readonly commandReferenceValue = signal('');
  protected readonly selectedProviderValue = signal<ProviderRow | undefined>(undefined);
  protected readonly replaceOpenValue = signal(false);
  protected readonly replaceKeyDraftValue = signal('');
  protected readonly replaceKeyErrorValue = signal('');

  /** List the provider connections visible to the current administrator. */
  readonly providers = this.providersValue.asReadonly();
  /** Show the model identifiers available to this organisation. */
  readonly registry = this.registryValue.asReadonly();
  /** Identify which tasks use each model before changing its access. */
  readonly routing = this.routingValue.asReadonly();
  /** Distinguish a delayed registry read from a refusal of access. */
  readonly loadState = this.loadStateValue.asReadonly();
  /** Tell the member when the displayed list was read. */
  readonly loadedAt = this.loadedAtValue.asReadonly();
  /** Explain a failed refresh while showing the last usable list. */
  readonly refreshError = this.refreshErrorValue.asReadonly();
  /** Announce changes to the provider list and setup controls. */
  readonly liveStatus = this.liveStatusValue.asReadonly();
  /** Show setup controls only during a visit to the setup dialog. */
  readonly setupOpen = this.setupOpenValue.asReadonly();
  /** Show the selected part of provider setup. */
  readonly step = this.stepValue.asReadonly();
  /** Keep the chosen provider and connection name until creation succeeds. */
  readonly draft = this.draftValue.asReadonly();
  /** List the models the administrator wants to make available. */
  readonly selectedModels = this.selectedModelsValue.asReadonly();
  /** Keep the saved revision for each model whose setup is confirmed. */
  readonly confirmedModels = this.confirmedModelsValue.asReadonly();
  /** Indicate which selected models still need an access decision. */
  readonly pendingAccessModels = this.pendingAccessModelsValue.asReadonly();
  /** Identify the connection being configured before the next saved read. */
  readonly providerIdDraft = this.providerIdDraftValue.asReadonly();
  /** Keep the initial key in the setup form only until it can be submitted. */
  readonly keyDraft = this.keyDraftValue.asReadonly();
  /** Explain why the initial key needs attention without displaying it. */
  readonly keyError = this.keyErrorValue.asReadonly();
  /** Block overlapping requests while a change is being submitted. */
  readonly busy = this.busyValue.asReadonly();
  /** Associate the model test with the prices shown to the member. */
  readonly priceTableId = this.priceTableIdValue.asReadonly();
  /** Check that the member agreed to this model, connection and price table. */
  readonly modelTestConsent = this.modelTestConsentValue.asReadonly();
  /** Distinguish a repeat test from the first connection check. */
  readonly testingAgain = this.testingAgainValue.asReadonly();
  /** Limit a key replacement to the connection being reviewed. */
  readonly replaceProviderId = this.replaceProviderIdValue.asReadonly();
  /** Check for a saved connection before submitting another creation request. */
  readonly pendingCreates = this.pendingCreatesValue.asReadonly();
  /** Retain the change references needed to check pending key updates. */
  readonly pendingKeys = this.pendingKeysValue.asReadonly();
  /** Track unconfirmed model selections for each provider. */
  readonly pendingModels = this.pendingModelsValue.asReadonly();
  /** Find the outcome of earlier verification requests. */
  readonly pendingChecks = this.pendingChecksValue.asReadonly();
  /** Explain the last confirmed result or why another check is needed. */
  readonly resultText = this.resultTextValue.asReadonly();
  /** Select the appropriate notice for the latest result. */
  readonly resultKind = this.resultKindValue.asReadonly();
  /** Show which request the latest result belongs to. */
  readonly commandReference = this.commandReferenceValue.asReadonly();
  /** Show the saved connection selected for review. */
  readonly selectedProvider = this.selectedProviderValue.asReadonly();
  /** Display the replacement form separately from setup. */
  readonly replaceOpen = this.replaceOpenValue.asReadonly();
  /** Keep the proposed replacement out of the initial key field. */
  readonly replaceKeyDraft = this.replaceKeyDraftValue.asReadonly();
  /** Explain a replacement failure without disclosing the proposed key. */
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
  async load(): Promise<void>
  {
    if (this.listReadInFlight || this.request.signal.aborted)
    {
      return;
    }
    this.listReadInFlight = true;
    this.liveStatusValue.set('Refreshing providers.');
    const hadRows = this.loadedAt() !== undefined;
    this.loadStateValue.set(hadRows ? LoadState.Retrying : LoadState.Loading);
    const [providerResult, modelResult] = await Promise.all([
      this.checkReadAccess(readProviders(this.request.signal)),
      this.checkReadAccess(readRegistry(this.request.signal)),
    ]);
    this.listReadInFlight = false;
    if (this.request.signal.aborted)
    {
      return;
    }
    if (providerResult.kind !== ProviderResult.Ok || modelResult.kind !== ProviderResult.Ok)
    {
      this.refreshErrorValue.set(hadRows);
      this.loadStateValue.set(hadRows ? LoadState.Ready : LoadState.Failed);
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
    this.loadStateValue.set(LoadState.Ready);
    this.liveStatusValue.set('Providers and models loaded.');
  }

  /** Handle an access refusal immediately even if another read is still running. */
  private async checkReadAccess<T>(read: Promise<ApiResult<T>>): Promise<ApiResult<T>>
  {
    const result = await read;
    if (this.request.signal.aborted)
    {
      return result;
    }
    // Clear access as soon as either read refuses it, even if the other read never finishes.
    if (result.kind === ProviderResult.Access)
    {
      this.clearProtectedData();
    }
    else if (result.kind === ProviderResult.Forbidden)
    {
      this.clearForbiddenData();
    }
    return result;
  }

  /** Show when a refresh is already under way. */
  retryLabel(): string
  {
    return this.loadState() === LoadState.Retrying ? 'Refreshing…' : 'Refresh';
  }
  /** Prevent another refresh during a retry or after the view has closed. */
  canRefresh(): boolean
  {
    return this.loadState() !== LoadState.Retrying && !this.request.signal.aborted;
  }
  /** Require a completed read before displaying saved providers. */
  showProviderList(): boolean
  {
    return this.loadedAt() !== undefined && this.providers().length > 0;
  }
  /** Focus on the connection named in the incoming link when it is available. */
  visibleProviders(): ProviderRow[]
  {
    const requestedId = this.view.requestedId();
    if (!requestedId)
      return this.providers();
    for (const provider of this.providers())
    {
      if (provider.providerId === requestedId)
        return [provider];
    }
    return this.providers();
  }
  /** Offer first-time setup only after a successful empty read. */
  showEmptyProviders(): boolean
  {
    return this.loadedAt() !== undefined && this.providers().length === 0;
  }
  /** Let editing controls recognise a stale provider list after a failed refresh. */
  hasRefreshError(): boolean
  {
    return this.refreshError();
  }
  /** Keep loading, missing setup and permission problems visually distinct. */
  statusKind(): PresentationState
  {
    if (this.loadState() === LoadState.Loading)
    {
      return SetupProgress.Checking;
    }
    if (this.loadState() === LoadState.Access)
    {
      return accessLost;
    }
    if (this.loadState() === LoadState.Forbidden)
    {
      return SetupProgress.Refused;
    }
    if (this.loadState() === LoadState.Failed)
    {
      return SetupProgress.Failed;
    }
    return SetupProgress.NotConfigured;
  }
  /** Explain why the current provider list cannot be shown. */
  statusMessage(): string
  {
    if (this.loadState() === LoadState.Loading)
    {
      return 'Loading providers and models…';
    }
    if (this.loadState() === LoadState.Access)
    {
      return 'Access changed';
    }
    if (this.loadState() === LoadState.Forbidden)
    {
      return 'Owner or Admin role required';
    }
    return 'Provider data is unavailable';
  }
  /** Give the viewer an appropriate recovery step for the current access state. */
  statusDetail(): string
  {
    if (this.loadState() === LoadState.Access)
    {
      return 'Provider data was cleared. Ask an Owner or Admin.';
    }
    if (this.loadState() === LoadState.Forbidden)
    {
      return 'Provider settings can be changed by an Owner or Admin.';
    }
    return 'Refresh to try loading the provider list again.';
  }
  /** Show when the displayed provider data was last obtained. */
  checkedWhen(): string
  {
    return this.loadedAt() ? formatTime(this.loadedAt()) : '';
  }
  /** Advance only after the current change finishes and discard previous test consent. */
  nextStep(): void
  {
    if (this.busy() || this.hasUnresolvedActiveChange())
    {
      return;
    }
    this.clearActionMessage();
    this.modelTestConsentValue.set(undefined);
    const index = steps.indexOf(this.step());
    if (index < steps.length - 1)
    {
      this.stepValue.set(steps[index + 1] ?? SetupStep.Done);
      this.focusStepHeadingAfterRender();
    }
  }

  /** Keep unfinished changes on their current step when navigating backwards. */
  previousStep(): void
  {
    if (this.busy() || this.hasUnresolvedActiveChange())
    {
      return;
    }
    this.clearActionMessage();
    this.modelTestConsentValue.set(undefined);
    const index = steps.indexOf(this.step());
    if (index > 0)
    {
      this.stepValue.set(steps[index - 1] ?? SetupStep.Provider);
      this.focusStepHeadingAfterRender();
    }
  }

  /** Use a consistent title for the current setup step. */
  stepLabel(): string
  {
    return stepLabels[this.step()];
  }
  /** Count setup steps from one for the progress indicator. */
  stepNumber(): number
  {
    return steps.indexOf(this.step()) + 1;
  }
  /** Look up a saved connection by its stable identifier. */
  providerFor(id: string | undefined): ProviderRow | undefined
  {
    if (!id)
    {
      return undefined;
    }
    return this.providers().find(matchesProvider(id));
  }

  /** Resolve the setup draft against the latest list of saved providers. */
  activeProvider(): ProviderRow | undefined
  {
    return this.providerFor(this.providerIdDraft());
  }
  /** Use the draft name until the provider is available in the saved list. */
  activeProviderName(): string
  {
    return this.activeProvider()?.name ?? this.draft().name;
  }
  /** Prevent competing actions on a provider with an outstanding command. */
  hasPendingFor(id: string): boolean
  {
    return Boolean(this.pendingCreates()[id] || this.pendingKeys()[id]
      || this.pendingModels()[id] || this.pendingChecks()[id]);
  }
  /** Keep setup on the current connection until its changes have a known outcome. */
  hasUnresolvedActiveChange(): boolean
  {
    return this.hasPendingFor(this.providerIdDraft());
  }

  /** Recover unresolved provider checks after a reload without replacing local attempts. */
  restoreUnfinishedChecks(rows: ProviderRow[]): void
  {
    const pending = { ...this.pendingChecks() };
    for (const row of rows)
    {
      if (pending[row.providerId])
      {
        continue;
      }
      const modelAnswer = unfinishedCheck(row.modelAnswer, row.revision, CheckAction.Test);
      const reachability = unfinishedCheck(row.reachable, row.revision, CheckAction.Reachability);
      // Recover the paid test first if both attempts are still being checked.
      const original = modelAnswer ?? reachability;
      if (original)
      {
        pending[row.providerId] = original;
      }
    }
    this.pendingChecksValue.set(pending);
  }

  /** Choose a safe recovery action for refusals, conflicting edits and uncertain saves. */
  async showCommandFailure(
    kind: ProviderFailure['kind'],
    reference: string, label: string,
  ): Promise<void>
  {
    if (kind === ProviderResult.Access)
    {
      this.clearProtectedData();
      return;
    }
    if (kind === ProviderResult.Forbidden)
    {
      // A command can refuse a provider setting without removing the person's role.
      this.busyValue.set(true);
      const access = await readProviders(this.request.signal);
      this.busyValue.set(false);
      if (this.request.signal.aborted)
      {
        return;
      }
      if (access.kind === ProviderResult.Access)
      {
        this.clearProtectedData();
        return;
      }
      if (access.kind === ProviderResult.Forbidden)
      {
        this.clearForbiddenData();
        return;
      }
      this.commandReferenceValue.set(reference);
      const refusedMessage = label.endsWith('read')
        ? 'The server refused this read. Nothing was sent.'
        : 'The server refused this change. The provider list is still shown.';
      this.resultTextValue.set(refusedMessage);
      this.resultKindValue.set(SetupProgress.Refused);
      return;
    }
    if (kind === ProviderResult.Unpriced)
    {
      this.resultTextValue.set('No price is available for this model, so it was not tested.');
      this.resultKindValue.set(SetupProgress.Refused);
      return;
    }
    if (kind === ProviderResult.Invalid || kind === ProviderResult.Conflict)
    {
      this.commandReferenceValue.set(reference);
      this.resultTextValue.set(kind === ProviderResult.Invalid ? `${label} was refused. Check the entered values.`
        : 'Provider settings changed. Refresh the provider before continuing.');
      this.resultKindValue.set(SetupProgress.Refused);
      return;
    }
    if (kind === ProviderResult.NotFound)
    {
      this.commandReferenceValue.set(reference);
      this.resultTextValue.set('The server could not find this provider. Refresh before trying again.');
      this.resultKindValue.set(SetupProgress.Refused);
      return;
    }
    this.commandReferenceValue.set(reference);
    const action = label.toLowerCase();
    const lostReply = `${label} reply was lost. We could not tell whether ${action} was recorded. `;
    this.resultTextValue.set(lostReply
      + 'Check its status before sending again.');
    this.resultKindValue.set(SetupProgress.Uncertain);
    this.liveStatusValue.set(`${label} outcome is unknown. Check status before sending again.`);
  }

  /** Ask about the original command without sending another change. */
  async readChangeStatus(id: string, pending: PendingChange)
  {
    this.busyValue.set(true);
    this.resultTextValue.set('Checking the original change. Nothing is being sent again.');
    const result = await readProviderChange(id, pending.commandId, this.request.signal);
    this.busyValue.set(false);
    if (this.request.signal.aborted)
    {
      return undefined;
    }
    if (result.kind === ProviderResult.Access)
    {
      this.clearProtectedData();
      return undefined;
    }
    if (result.kind === ProviderResult.Forbidden)
    {
      this.clearForbiddenData();
      return undefined;
    }
    return result;
  }

  /** Remove the preceding result and reference before showing another action. */
  clearActionMessage(): void
  {
    this.resultTextValue.set('');
    this.commandReferenceValue.set('');
  }

  /** Prevent a previous agreement to a paid test from carrying over to another attempt. */
  resetTestConsent(): void
  {
    this.modelTestConsentValue.set(undefined);
    this.testingAgainValue.set(false);
  }

  /** Discard the secret once setup no longer needs the typed value. */
  clearKeyDraft(): void
  {
    this.keyDraftValue.set('');
  }

  /** Wait for Angular to display the next step before moving focus to its title. */
  focusStepHeadingAfterRender(): void
  {
    this.view.focusStep();
  }

  /** Cancel pending reads and discard private provider state when the viewer loses access. */
  clearProtectedData(): void
  {
    this.request.abort();
    this.pendingCreatesValue.set({});
    this.pendingKeysValue.set({});
    this.pendingModelsValue.set({});
    this.confirmedModelsValue.set({});
    this.pendingAccessModelsValue.set([]);
    this.pendingChecksValue.set({});
    this.draftValue.set({ provider: ProviderKind.openai, name: '' });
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
    this.loadStateValue.set(LoadState.Access);
    this.setupOpenValue.set(false);
    this.replaceOpenValue.set(false);
    this.clearKeyDraft();
    this.replaceKeyDraftValue.set('');
    this.liveStatusValue.set('Access changed. Provider data was cleared. Ask an Owner or Admin.');
  }

  /** Remove protected data before explaining the role required to change provider settings. */
  clearForbiddenData(): void
  {
    this.clearProtectedData();
    this.loadStateValue.set(LoadState.Forbidden);
    this.liveStatusValue.set('Provider settings need the Owner or Admin role.');
  }

  /** Keep the current dialog in place until the changed provider has been read again. */
  async refreshOne(providerIdValue: string): Promise<void>
  {
    // Keep the dialog in place until the updated provider has been read.
    this.busyValue.set(true);
    const result = await readProvider(providerIdValue, this.request.signal);
    this.busyValue.set(false);
    if (this.request.signal.aborted)
    {
      return;
    }
    if (result.kind === ProviderResult.Access)
    {
      this.clearProtectedData();
      return;
    }
    if (result.kind === ProviderResult.Forbidden)
    {
      this.clearForbiddenData();
      return;
    }
    if (result.kind !== ProviderResult.Ok)
    {
      return;
    }
    const updatedProviders = replaceProvider(this.providers(), result.value);
    this.providersValue.set(updatedProviders);
    this.restoreUnfinishedChecks(updatedProviders);
    if (this.providerIdDraft() === providerIdValue)
    {
      this.selectedProviderValue.set(result.value);
    }
  }
}
