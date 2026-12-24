/** @file Check provider reachability and record consent before sending a priced model test. */

import {
  ProviderResult,
} from './requests/provider-api.types';
import {
  CheckAction, type VerificationCommand,
} from './requests/provider-command.types';
import { ProviderKeyChangesStore } from './provider-key-changes.store';
import { mayForgetSetupCommand, sendProviderCommand } from './requests/provider-api';
import type { ProviderRow } from './requests/provider.types';
import { without } from './setup/provider-list';
import { CheckOutcome, SetupProgress, type ModelTestConsent, type PendingChange } from './setup/provider-setup.types';
import { isSettledOutcome, outcomeKind, outcomeText } from './setup/provider-display';

/** Require fresh consent for every paid test and keep its first reference after a lost reply. */
export abstract class ProviderChecksStore extends ProviderKeyChangesStore
{
  /** Check the original attempt before retrying, keeping uncertain paid requests pending. */
  async checkVerificationStatus(providerIdValue: string): Promise<void>
  {
    const pending = this.pendingChecks()[providerIdValue];
    if (!pending || this.busy())
    {
      return;
    }
    const result = await this.readChangeStatus(providerIdValue, pending);
    if (!result)
    {
      return;
    }
    if (result.kind === ProviderResult.NotFound && pending.operation !== CheckAction.Test)
    {
      const notRecorded = { ...pending, notRecorded: true };
      this.pendingChecksValue.set({ ...this.pendingChecks(), [providerIdValue]: notRecorded });
      this.commandReferenceValue.set(pending.commandId);
      this.resultTextValue.set('This free check was not recorded. Start over to try again.');
      this.liveStatusValue.set(this.resultText());
      this.resultKindValue.set(SetupProgress.Refused);
      return;
    }
    const outcome = result.kind === ProviderResult.Ok
      ? result.value.outcome ?? CheckOutcome.Unconfirmed : CheckOutcome.Unconfirmed;
    this.applyCheckOutcome(providerIdValue, pending, outcome);
    if (isSettledOutcome(outcome, pending.operation))
    {
      await this.refreshOne(providerIdValue);
    }
  }

  /** Let an admin check the saved key before consenting to a priced model request. */
  async runReachability(): Promise<void>
  {
    await this.runCheck(CheckAction.Reachability);
  }

  /**
   * Require consent for the current provider, model and price table before making a paid request.
   */
  async runModelTest(): Promise<void>
  {
    if (!this.canRunModelTest())
    {
      return;
    }
    await this.runCheck(CheckAction.Test, this.modelTestConsent());
  }

  /** Record the decision to skip testing separately from a successful model answer. */
  async skipModelTest(): Promise<void>
  {
    await this.runCheck(CheckAction.Skip);
  }

  /** Keep the command reference and provider revision so a lost reply can be checked safely. */
  private async runCheck(
    action: CheckAction, consent?: ModelTestConsent,
  ): Promise<void>
  {
    const providerIdValue = this.providerIdDraft();
    const provider = this.providerFor(providerIdValue);
    if (!provider || this.busy() || this.hasPendingFor(providerIdValue))
    {
      return;
    }
    const pending = {
      commandId: crypto.randomUUID(), expectedRevision: provider.revision, operation: action,
    };
    const pendingChanges = { ...this.pendingChecks(), [providerIdValue]: pending };
    this.pendingChecksValue.set(pendingChanges);
    const body = verificationBody(action, pending, consent);
    // Consume consent before sending so a quick second click cannot pay twice.
    this.modelTestConsentValue.set(undefined);
    this.testingAgainValue.set(false);
    this.busyValue.set(true);
    this.resultTextValue.set('Sending provider check.');
    const url = `/api/org/providers/${encodeURIComponent(providerIdValue)}/verify`;
    const result = await sendProviderCommand(url, body, this.request.signal);
    this.busyValue.set(false);
    if (this.request.signal.aborted)
    {
      return;
    }
    if (result.kind !== ProviderResult.Ok)
    {
      await this.showCommandFailure(result.kind, pending.commandId, 'Provider check');
      if (mayForgetSetupCommand(result.kind))
      {
        const remainingChanges = without(this.pendingChecks(), providerIdValue);
        this.pendingChecksValue.set(remainingChanges);
      }
      return;
    }
    this.commandReferenceValue.set(result.value.changeId ?? pending.commandId);
    this.resultTextValue.set(action === CheckAction.Skip ? 'Connected, not tested.' : 'Check requested.');
    this.resultKindValue.set(SetupProgress.Applying);
    this.liveStatusValue.set(action === CheckAction.Skip ? 'Connected, not tested.' : 'Provider check requested.');
    await this.readCheckResult(providerIdValue, pending);
  }

  /** Accept a result only when its attempt reference matches the check this page started. */
  private async readCheckResult(providerIdValue: string, pending: PendingChange): Promise<void>
  {
    await this.refreshOne(providerIdValue);
    const updatedProvider = this.providerFor(providerIdValue);
    const observedFact = pending.operation === CheckAction.Reachability ? updatedProvider?.reachable
      : updatedProvider?.modelAnswer;
    if (observedFact?.attemptId === pending.commandId)
    {
      this.applyCheckOutcome(providerIdValue, pending, observedFact.outcome);
    }
    else
    {
      this.applyCheckOutcome(providerIdValue, pending, CheckOutcome.Unconfirmed);
    }
    if (pending.operation === CheckAction.Reachability && observedFact?.outcome === CheckOutcome.Passed)
    {
      this.focusStepHeadingAfterRender();
    }
  }

  /** Invalidate permission to charge when the provider revision, model or price table changes. */
  canRunModelTest(): boolean
  {
    const consent = this.modelTestConsent();
    const provider = this.activeProvider();
    if (!consent || !provider || this.busy() || this.hasPendingFor(provider.providerId))
    {
      return false;
    }
    return consent.providerId === provider.providerId && consent.revision === provider.revision
      && consent.model === this.firstEnabledModel(provider)
      && consent.priceTableId === this.priceTableId();
  }
  /** Capture exactly which connection, model and prices the admin agreed to test. */
  modelConsentChanged(checked: boolean): void
  {
    const provider = this.activeProvider();
    const model = this.firstEnabledModel(provider);
    if (!checked || !provider || !model)
    {
      this.modelTestConsentValue.set(undefined);
      return;
    }
    const consent = { providerId: provider.providerId, revision: provider.revision,
      model, priceTableId: this.priceTableId() };
    this.modelTestConsentValue.set(consent);
  }
  /** Prefer the provider’s first enabled model and otherwise use the first registry entry. */
  firstEnabledModel(provider: ProviderRow | undefined): string | undefined
  {
    return provider?.enabledModels[0] ?? this.registry()[0];
  }
  /** Consume the test consent and keep an unresolved attempt available for a status check. */
  private applyCheckOutcome(id: string, pending: PendingChange, outcome: string): void
  {
    if (isSettledOutcome(outcome, pending.operation))
    {
      this.pendingChecksValue.set(without(this.pendingChecks(), id));
    }
    this.modelTestConsentValue.set(undefined);
    this.commandReferenceValue.set(pending.commandId);
    this.resultTextValue.set(outcomeText(outcome, pending.operation));
    this.resultKindValue.set(outcomeKind(outcome));
    this.liveStatusValue.set(this.resultText());
  }
}

/** Include the agreed model and price details only when submitting a priced test. */
function verificationBody(action: CheckAction, pending: PendingChange,
  consent: ModelTestConsent | undefined): VerificationCommand
{
  const body: VerificationCommand = {
    action, commandId: pending.commandId, expectedRevision: pending.expectedRevision,
  };
  if (action === CheckAction.Test && consent)
  {
    body.model = consent.model;
    body.priceTableId = consent.priceTableId;
    body.consent = true;
  }
  return body;
}
