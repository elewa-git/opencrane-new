/** @file Label setup steps and explain the current connection and its most recent checks. */

import { CheckAction } from '@opencrane/protocol-models-verification/command.types';
import { ProviderStatus, providerTestStatus } from '@opencrane/protocol-models-providers/settings';
import { knownLabel } from '../../../presentation';
import { money } from '../../spending-money';
import type { ProviderRow } from '../requests/provider.types';
import { SetupProgress, CheckOutcome, SetupStep } from './provider-setup.types';
import type { IntegrationFact } from '../../../tools/details/facts/integration-facts.types';

/** Present the setup steps in the order the admin follows them. */
export const steps: readonly SetupStep[] = Object.values(SetupStep);
/** Give each step a readable heading. */
export const stepLabels: Record<SetupStep, string> = {
  [SetupStep.Provider]: 'Provider',
  [SetupStep.Key]: 'Key',
  [SetupStep.Verify]: 'Verify',
  [SetupStep.Models]: 'Models',
  [SetupStep.Access]: 'Access',
  [SetupStep.Done]: 'Summary',
};

/** Use the same titles for the progress indicator and the active heading. */
function stepName(step: SetupStep): string
{
  return stepLabels[step].toLowerCase();
}

/** Provide the headings in the same order as the progress indicator. */
export const stepNames: readonly string[] = steps.map(stepName);

/** Show the same outcome on the connection list and the last skipped test. */
const connectedWithoutTest = 'Connected, not tested';

/** Confirm the answer even when the receipt omits the model name. */
const modelAnswered = 'Model answered';

/** Describe the saved connection separately from the outcome of a single check. */
const statusLabels: Record<string, string> = {
  [ProviderStatus.NeedsKey]: 'Needs a key',
  [ProviderStatus.Saved]: 'Saved, not verified',
  [ProviderStatus.Connected]: connectedWithoutTest,
  [ProviderStatus.Ready]: modelAnswered,
  [providerTestStatus(CheckOutcome.Failed)]: 'Model test failed',
  [providerTestStatus(CheckOutcome.Unknown)]: 'Model test outcome unknown',
  [providerTestStatus(CheckOutcome.Unconfirmed)]: 'Model test outcome unknown',
  [providerTestStatus(CheckOutcome.BudgetRefused)]: 'Model test refused by budget',
};

/** Give an explicit fallback when the connection has no recognised status. */
export function providerStatus(provider: ProviderRow): string
{
  return knownLabel(statusLabels, provider.status, 'Status not supplied');
}

/** Distinguish an absent receipt from a recorded provider check time. */
export function formatTime(value: string | undefined): string
{
  if (!value)
  {
    return 'No receipt yet';
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime()))
  {
    return 'Time not supplied';
  }
  const options: Intl.DateTimeFormatOptions = {
    dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC',
  };
  return date.toLocaleString('en-GB', options) + ' UTC';
}

/** Allow an inconclusive free check to finish while keeping an uncertain paid test pending. */
export function isSettledOutcome(outcome: string, operation?: string): boolean
{
  // A second test could charge for the same request twice.
  if (operation === CheckAction.Reachability && outcome === CheckOutcome.Unknown)
  {
    return true;
  }
  return outcome === CheckOutcome.Passed || outcome === CheckOutcome.Failed
    || outcome === CheckOutcome.Skipped || outcome === CheckOutcome.BudgetRefused;
}

/** Choose a status style that preserves uncertainty and budget refusals. */
export function outcomeKind(outcome: string): SetupProgress
{
  if (outcome === CheckOutcome.Passed || outcome === CheckOutcome.Skipped)
  {
    return SetupProgress.Confirmed;
  }
  if (outcome === CheckOutcome.Failed)
  {
    return SetupProgress.Failed;
  }
  if (outcome === CheckOutcome.BudgetRefused)
  {
    return SetupProgress.Blocked;
  }
  return SetupProgress.Uncertain;
}

/** Explain the result in terms of what the check proved about the connection or model. */
export function outcomeText(outcome: string, action: string): string
{
  if (outcome === CheckOutcome.Passed)
  {
    if (action === CheckAction.Reachability)
    {
      return 'The provider is reachable.';
    }
    return 'The model answered.';
  }
  if (outcome === CheckOutcome.Skipped)
  {
    return connectedWithoutTest + '.';
  }
  if (outcome === CheckOutcome.Failed)
  {
    return 'The test failed. Nothing else changed.';
  }
  if (outcome === CheckOutcome.BudgetRefused)
  {
    return 'The test was refused by the budget. Nothing was charged.';
  }
  if (action === CheckAction.Test)
  {
    return 'We could not tell whether the test ran. Usage is still unconfirmed. '
      + 'Check status before sending another test.';
  }
  if (action === CheckAction.Reachability && isSettledOutcome(outcome, action))
  {
    return 'The free check finished without confirming reachability. Check provider reachability again.';
  }
  return 'We could not tell whether this check finished. '
    + 'Check status before sending another check.';
}

/** Present key storage, reachability and model verification as three separate facts. */
export function providerFacts(provider: ProviderRow): IntegrationFact[]
{
  return [keyFact(provider), reachabilityFact(provider), modelAnswerFact(provider)];
}

/** Confirm that a key was stored without revealing its contents. */
function keyFact(provider: ProviderRow): IntegrationFact
{
  const label = 'Key saved';
  if (!provider.saved)
  {
    return {
      label, kind: SetupProgress.NotConfigured, value: 'No key saved',
      evidence: 'A key is never read back.',
    };
  }
  return {
    label, kind: SetupProgress.Confirmed, value: 'Stored',
    evidence: formatTime(provider.saved.time) + ' · metadata only; never shown',
  };
}

/** Show whether the provider responded independently of whether a key was saved. */
function reachabilityFact(provider: ProviderRow): IntegrationFact
{
  const fact = provider.reachable;
  if (!fact)
  {
    return {
      label: 'Provider reachable', kind: SetupProgress.NotConfigured, value: 'Not checked',
      evidence: 'A saved key alone does not prove the provider can be reached.',
    };
  }
  return {
    label: 'Provider reachable', kind: outcomeKind(fact.outcome),
    value: outcomeText(fact.outcome, CheckAction.Reachability), evidence: formatTime(fact.time),
  };
}

/** Distinguish skipped testing from a model that actually answered. */
function modelAnswerFact(provider: ProviderRow): IntegrationFact
{
  const label = 'Model answer';
  const fact = provider.modelAnswer;
  if (!fact)
  {
    return {
      label, kind: SetupProgress.NotConfigured, value: 'Not tested',
      evidence: 'A model answer needs a separate priced test.',
    };
  }
  let evidence = formatTime(fact.time);
  if (fact.outcome === CheckOutcome.Skipped)
  {
    return { label, kind: SetupProgress.NotConfigured, value: connectedWithoutTest, evidence };
  }
  if (fact.settledCents !== undefined)
  {
    evidence += ` · ${money(fact.settledCents)} settled`;
  }
  if (fact.outcome === CheckOutcome.Passed)
  {
    let value = modelAnswered;
    if (fact.model)
      value = `${fact.model} answered`;
    return { label, kind: SetupProgress.Confirmed, value, evidence };
  }
  const value = outcomeText(fact.outcome, CheckAction.Test);
  return { label, kind: outcomeKind(fact.outcome), value, evidence };
}
