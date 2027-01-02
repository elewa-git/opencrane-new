/** @file Keep the current provider and model choices with their setup step. */
import { signal } from '@angular/core';
import { ProviderKind, type ProviderRow } from '../requests/provider.types';
import { SetupStep, type ProviderDraft } from '../setup/provider-setup.types';

/** Keep unsaved choices distinct from established connections and confirmed model revisions. */
export class ProviderSelectionStore
{
  private readonly draftValue = signal<ProviderDraft>({ provider: ProviderKind.openai, name: '' });
  private readonly stepValue = signal<SetupStep>(SetupStep.Provider);
  private readonly providerIdDraftValue = signal('');
  private readonly selectedProviderValue = signal<ProviderRow | undefined>(undefined);
  private readonly selectedModelsValue = signal<string[]>([]);
  private readonly confirmedModelsValue = signal<Record<string, number>>({});
  private readonly pendingAccessModelsValue = signal<string[]>([]);
  private readonly setupOpenValue = signal(false);

  /** Keep the chosen provider and connection name until creation succeeds. */
  readonly draft = this.draftValue.asReadonly();
  /** Show the selected part of provider setup. */
  readonly step = this.stepValue.asReadonly();
  /** Identify the connection being configured before the next saved read. */
  readonly providerIdDraft = this.providerIdDraftValue.asReadonly();
  /** Show the saved connection selected for review. */
  readonly selectedProvider = this.selectedProviderValue.asReadonly();
  /** List the models the administrator wants to make available. */
  readonly selectedModels = this.selectedModelsValue.asReadonly();
  /** Keep the saved revision for each model whose setup is confirmed. */
  readonly confirmedModels = this.confirmedModelsValue.asReadonly();
  /** Indicate which selected models still need an access decision. */
  readonly pendingAccessModels = this.pendingAccessModelsValue.asReadonly();
  /** Show setup controls only during a visit to the setup dialog. */
  readonly setupOpen = this.setupOpenValue.asReadonly();

  /** Begin setup at the provider step without carrying over a previous connection. */
  start(draft: ProviderDraft): void
  {
    this.draftValue.set(draft);
    this.stepValue.set(SetupStep.Provider);
    this.providerIdDraftValue.set('');
  }

  /** Drop private selections before closing setup after an access change. */
  forgetSelection(): void
  {
    this.selectedProviderValue.set(undefined);
    this.selectedModelsValue.set([]);
    this.providerIdDraftValue.set('');
  }

  /** Drop grants awaiting confirmation and their saved revisions together. */
  forgetAccess(): void
  {
    this.confirmedModelsValue.set({});
    this.pendingAccessModelsValue.set([]);
  }

  /** Use the saved connection for the next setup action. */
  chooseProvider(provider: ProviderRow | undefined): void
  {
    this.selectedProviderValue.set(provider);
  }

  /** Resume setup for an existing or newly requested provider. */
  identify(id: string): void
  {
    this.providerIdDraftValue.set(id);
  }

  /** Keep the provider choice with the name entered in setup. */
  edit(draft: ProviderDraft): void
  {
    this.draftValue.set(draft);
  }

  /** Move the form to the part the member can complete now. */
  showStep(step: SetupStep): void
  {
    this.stepValue.set(step);
  }

  /** Keep the models the member has selected for this connection. */
  chooseModels(models: string[]): void
  {
    this.selectedModelsValue.set(models);
  }

  /** Match confirmed choices to their saved model revisions. */
  confirmModels(revisions: Record<string, number>): void
  {
    this.confirmedModelsValue.set(revisions);
  }

  /** Record the models still waiting for an access decision. */
  awaitAccess(models: string[]): void
  {
    this.pendingAccessModelsValue.set(models);
  }

  /** Show the setup dialog after preparing its current step. */
  open(): void
  {
    this.setupOpenValue.set(true);
  }

  /** Remove the setup dialog without forgetting unresolved commands. */
  close(): void
  {
    this.setupOpenValue.set(false);
  }
}
