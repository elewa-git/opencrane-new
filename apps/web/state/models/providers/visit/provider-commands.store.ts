/** @file Keep outstanding provider commands separate from consent to run a paid test. */
import { signal } from '@angular/core';
import type { ModelTestConsent, PendingChanges } from '../setup/provider-setup.types';

/** Retain each request for a status check and require fresh consent for another paid test. */
export class ProviderCommandsStore
{
  private readonly pendingCreatesValue = signal<PendingChanges>({});
  private readonly pendingKeysValue = signal<PendingChanges>({});
  private readonly pendingModelsValue = signal<PendingChanges>({});
  private readonly pendingChecksValue = signal<PendingChanges>({});
  private readonly modelTestConsentValue = signal<ModelTestConsent | undefined>(undefined);
  private readonly testingAgainValue = signal(false);

  /** Check for a saved connection before submitting another creation request. */
  readonly pendingCreates = this.pendingCreatesValue.asReadonly();
  /** Retain the change references needed to check pending key updates. */
  readonly pendingKeys = this.pendingKeysValue.asReadonly();
  /** Track unconfirmed model selections for each provider. */
  readonly pendingModels = this.pendingModelsValue.asReadonly();
  /** Find the outcome of earlier verification requests. */
  readonly pendingChecks = this.pendingChecksValue.asReadonly();
  /** Check that the member agreed to this model, connection and price table. */
  readonly modelTestConsent = this.modelTestConsentValue.asReadonly();
  /** Distinguish a repeat test from the first connection check. */
  readonly testingAgain = this.testingAgainValue.asReadonly();

  /** Discard pending changes to names, keys and models after a loss of access. */
  forgetChanges(): void
  {
    this.pendingCreatesValue.set({});
    this.pendingKeysValue.set({});
    this.pendingModelsValue.set({});
  }

  /** Require new consent before the next attempt. */
  beginRetest(): void
  {
    this.modelTestConsentValue.set(undefined);
    this.testingAgainValue.set(true);
  }

  /** Consume the prior consent and clear the repeat-test indicator. */
  endTest(): void
  {
    this.modelTestConsentValue.set(undefined);
    this.testingAgainValue.set(false);
  }

  /** Invalidate the quote when the model, connection or price changes. */
  clearConsent(): void
  {
    this.modelTestConsentValue.set(undefined);
  }

  /** Remember the connection revision and price the member approved. */
  recordConsent(consent: ModelTestConsent): void
  {
    this.modelTestConsentValue.set(consent);
  }

  /** Keep unresolved provider names available for a status check. */
  trackCreations(pending: PendingChanges): void
  {
    this.pendingCreatesValue.set(pending);
  }

  /** Keep the reference to each key save until its outcome is known. */
  trackKeys(pending: PendingChanges): void
  {
    this.pendingKeysValue.set(pending);
  }

  /** Keep unresolved model choices separate for each provider. */
  trackModels(pending: PendingChanges): void
  {
    this.pendingModelsValue.set(pending);
  }

  /** Keep unresolved tests available for status reads without resubmitting them. */
  trackChecks(pending: PendingChanges): void
  {
    this.pendingChecksValue.set(pending);
  }
}
