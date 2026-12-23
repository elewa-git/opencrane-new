import {
  ProviderResult,
} from '../../../../../state/models/providers/provider-api.types';
import {
  CheckAction, type VerificationCommand,
} from '../../../../../state/models/providers/provider-command.types';
import { Directive } from '@angular/core';
import { ProviderKeyChanges } from './provider-key-changes';
import { sendProviderCommand, type ProviderRow } from '../../../../../state/models/providers/provider-api';
import { without, type ModelTestConsent, type PendingChange } from './provider-page-state';
import { isSettledOutcome, outcomeKind, outcomeText } from '../../../../../state/models/providers/provider-display';

@Directive()
export class ProviderChecks extends ProviderKeyChanges {
  /** Check the original attempt before retrying, keeping uncertain paid requests pending. */
  protected async checkVerificationStatus(providerIdValue: string): Promise<void> {
    const pending = this.pendingChecks()[providerIdValue];
    if (!pending || this.busy()) {
      return;
    }
    const result = await this.readChangeStatus(providerIdValue, pending);
    if (!result) {
      return;
    }
    if (result.kind === ProviderResult.NotFound && pending.operation !== CheckAction.Test) {
      const notRecorded = { ...pending, notRecorded: true };
      this.pendingChecks.set({ ...this.pendingChecks(), [providerIdValue]: notRecorded });
      this.commandReference.set(pending.commandId);
      this.resultText.set('This free check was not recorded. Start over to try again.');
      this.liveStatus.set(this.resultText());
      this.resultKind.set('refused');
      return;
    }
    const outcome = result.kind === ProviderResult.Ok
      ? result.value.outcome ?? 'outcome_unknown' : 'outcome_unknown';
    this.applyCheckOutcome(providerIdValue, pending, outcome);
    if (isSettledOutcome(outcome, pending.operation)) {
      await this.refreshOne(providerIdValue);
    }
  }

  /** Let an admin check the saved key before consenting to a priced model request. */
  protected async runReachability(): Promise<void> {
    await this.runCheck(CheckAction.Reachability);
  }

  /**
   * Require consent for the current provider, model and price table before making a paid request.
   */
  protected async runModelTest(): Promise<void> {
    if (!this.canRunModelTest()) {
      return;
    }
    await this.runCheck(CheckAction.Test, this.modelTestConsent());
  }

  /** Record the decision to skip testing separately from a successful model answer. */
  protected async skipModelTest(): Promise<void> {
    await this.runCheck(CheckAction.Skip);
  }

  /** Keep the command reference and provider revision so a lost reply can be checked safely. */
  private async runCheck(
    action: CheckAction, consent?: ModelTestConsent,
  ): Promise<void> {
    const providerIdValue = this.providerIdDraft();
    const provider = this.providerFor(providerIdValue);
    if (!provider || this.busy() || this.hasPendingFor(providerIdValue)) {
      return;
    }
    const pending = {
      commandId: crypto.randomUUID(), expectedRevision: provider.revision, operation: action,
    };
    const pendingChanges = { ...this.pendingChecks(), [providerIdValue]: pending };
    this.pendingChecks.set(pendingChanges);
    const body = verificationBody(action, pending, consent);
    // Consume consent before sending so a quick second click cannot pay twice.
    this.modelTestConsent.set(undefined);
    this.testingAgain.set(false);
    this.busy.set(true);
    this.resultText.set('Sending provider check.');
    const url = `/api/org/providers/${encodeURIComponent(providerIdValue)}/verify`;
    const result = await sendProviderCommand(url, body, this.request.signal);
    this.busy.set(false);
    if (this.request.signal.aborted) {
      return;
    }
    if (result.kind !== ProviderResult.Ok) {
      await this.showCommandFailure(result.kind, pending.commandId, 'Provider check');
      if (result.kind !== ProviderResult.Failed && result.kind !== ProviderResult.Access) {
        const remainingChanges = without(this.pendingChecks(), providerIdValue);
        this.pendingChecks.set(remainingChanges);
      }
      return;
    }
    this.commandReference.set(result.value.changeId ?? pending.commandId);
    this.resultText.set(action === CheckAction.Skip ? 'Connected, not tested.' : 'Check requested.');
    this.resultKind.set('applying');
    this.liveStatus.set(action === CheckAction.Skip ? 'Connected, not tested.' : 'Provider check requested.');
    await this.readCheckResult(providerIdValue, pending);
  }

  /** Accept a result only when its attempt reference matches the check this page started. */
  private async readCheckResult(providerIdValue: string, pending: PendingChange): Promise<void> {
    await this.refreshOne(providerIdValue);
    const updatedProvider = this.providerFor(providerIdValue);
    const observedFact = pending.operation === CheckAction.Reachability ? updatedProvider?.reachable
      : updatedProvider?.modelAnswer;
    if (observedFact?.attemptId === pending.commandId) {
      this.applyCheckOutcome(providerIdValue, pending, observedFact.outcome);
    } else {
      this.applyCheckOutcome(providerIdValue, pending, 'outcome_unknown');
    }
    if (pending.operation === CheckAction.Reachability && observedFact?.outcome === 'pass') {
      this.focusStepHeadingAfterRender();
    }
  }

  /** Invalidate permission to charge when the provider revision, model or price table changes. */
  protected canRunModelTest(): boolean {
    const consent = this.modelTestConsent();
    const provider = this.activeProvider();
    if (!consent || !provider || this.busy() || this.hasPendingFor(provider.providerId)) {
      return false;
    }
    return consent.providerId === provider.providerId && consent.revision === provider.revision
      && consent.model === this.firstEnabledModel(provider)
      && consent.priceTableId === this.priceTableId();
  }
  /** Capture exactly which connection, model and prices the admin agreed to test. */
  protected modelConsentChanged(event: Event): void {
    const target = event.target;
    const provider = this.activeProvider();
    const model = this.firstEnabledModel(provider);
    if (!(target instanceof HTMLInputElement) || !target.checked || !provider || !model) {
      this.modelTestConsent.set(undefined);
      return;
    }
    const consent = { providerId: provider.providerId, revision: provider.revision,
      model, priceTableId: this.priceTableId() };
    this.modelTestConsent.set(consent);
  }
  /** Prefer the provider’s first enabled model and otherwise use the first registry entry. */
  protected firstEnabledModel(provider: ProviderRow | undefined): string | undefined {
    return provider?.enabledModels[0] ?? this.registry()[0];
  }
  /** Consume the test consent and keep an unresolved attempt available for a status check. */
  private applyCheckOutcome(id: string, pending: PendingChange, outcome: string): void {
    if (isSettledOutcome(outcome, pending.operation)) {
      this.pendingChecks.set(without(this.pendingChecks(), id));
    }
    this.modelTestConsent.set(undefined);
    this.commandReference.set(pending.commandId);
    this.resultText.set(outcomeText(outcome, pending.operation));
    this.resultKind.set(outcomeKind(outcome));
    this.liveStatus.set(this.resultText());
  }
}

/** Include the agreed model and price details only when submitting a priced test. */
function verificationBody(action: CheckAction, pending: PendingChange,
  consent: ModelTestConsent | undefined): VerificationCommand
{
  const body: VerificationCommand = {
    action, commandId: pending.commandId, expectedRevision: pending.expectedRevision,
  };
  if (action === CheckAction.Test && consent) {
    body.model = consent.model;
    body.priceTableId = consent.priceTableId;
    body.consent = true;
  }
  return body;
}
