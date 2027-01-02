/** @file Keep the visible provider catalogue with its prices, routing and refresh status. */
import { signal } from '@angular/core';
import type { ProviderRow, TaskRouting } from '../requests/provider.types';
import { LoadState } from '../setup/provider-setup.types';

/** Distinguish a failed refresh from a failed initial read and discard inaccessible data. */
export class ProviderCatalogueStore
{
  private readonly providersValue = signal<ProviderRow[]>([]);
  private readonly registryValue = signal<string[]>([]);
  private readonly priceTableIdValue = signal('');
  private readonly routingValue = signal<TaskRouting>({});
  private readonly loadedAtValue = signal<string | undefined>(undefined);
  private readonly refreshErrorValue = signal(false);
  private readonly loadStateValue = signal<LoadState>(LoadState.Loading);

  /** List the provider connections visible to the current administrator. */
  readonly providers = this.providersValue.asReadonly();
  /** Show the model identifiers available to this organisation. */
  readonly registry = this.registryValue.asReadonly();
  /** Associate the model test with the prices shown to the member. */
  readonly priceTableId = this.priceTableIdValue.asReadonly();
  /** Identify which tasks use each model before changing its access. */
  readonly routing = this.routingValue.asReadonly();
  /** Tell the member when the displayed list was read. */
  readonly loadedAt = this.loadedAtValue.asReadonly();
  /** Explain a failed refresh while showing the last usable list. */
  readonly refreshError = this.refreshErrorValue.asReadonly();
  /** Distinguish a delayed registry read from a refusal of access. */
  readonly loadState = this.loadStateValue.asReadonly();

  /** Forget all visible connections, prices and routing when permission ends. */
  loseAccess(): void
  {
    this.providersValue.set([]);
    this.registryValue.set([]);
    this.priceTableIdValue.set('');
    this.routingValue.set({});
    this.loadedAtValue.set(undefined);
    this.loadStateValue.set(LoadState.Access);
  }

  /** Accept the checked routing and timestamp once the new prices are visible. */
  finishRefresh(routing: TaskRouting, time: string): void
  {
    this.routingValue.set(routing);
    this.loadedAtValue.set(time);
    this.refreshErrorValue.set(false);
    this.loadStateValue.set(LoadState.Ready);
  }

  /** Preserve an existing list after a failed refresh and mark the read state. */
  readFailed(hadRows: boolean, state: LoadState): void
  {
    this.refreshErrorValue.set(hadRows);
    this.loadStateValue.set(state);
  }

  /** Use the registry and price table returned by the same read. */
  showModels(models: string[], priceTableId: string): void
  {
    this.registryValue.set(models);
    this.priceTableIdValue.set(priceTableId);
  }

  /** Display the connections the current viewer has permission to read. */
  showProviders(providers: ProviderRow[]): void
  {
    this.providersValue.set(providers);
  }

  /** Limit the Spending check to the available models for this connection. */
  offerModels(models: string[]): void
  {
    this.registryValue.set(models);
  }

  /** Retain the quoted price table for the selected Spending check. */
  usePrices(id: string): void
  {
    this.priceTableIdValue.set(id);
  }

  /** Describe the read in progress or the permission needed to retry it. */
  markRead(state: LoadState): void
  {
    this.loadStateValue.set(state);
  }

  /** Remove an old refresh warning after access ends. */
  clearError(): void
  {
    this.refreshErrorValue.set(false);
  }
}
