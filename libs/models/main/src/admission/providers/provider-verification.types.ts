/** @file Keep provider commands distinct from the evidence available after dispatch. */
import type { z } from 'zod';

import type { ProviderCheckOutcome } from '@opencrane/events-models-providers/choices';
import type { CheckAction } from '@opencrane/protocol-models-verification/command.types';
import type { providerVerificationSchema } from '@opencrane/protocol-models-verification/request';

/** Describe a command only after its action, revision and consent fields pass validation. */
export type Verification = z.infer<typeof providerVerificationSchema>;

/** Require a model and price table before asking the budget writer for a reservation. */
export type PricedCheck = Extract<Verification, {
  /** Select only the action with explicit spending consent. */
  action: typeof CheckAction.Test;
}>;

/** Collect the outcomes the registry can accept on replay. */
type CheckOutcome = typeof ProviderCheckOutcome[keyof typeof ProviderCheckOutcome];

/** Exclude an explicit skip from any result that involved a provider check. */
export type AttemptOutcome = Exclude<CheckOutcome, typeof ProviderCheckOutcome.Skipped>;

/** Exclude a budget refusal after receiving a reply from the provider. */
export type PaidOutcome = Exclude<AttemptOutcome, typeof ProviderCheckOutcome.BudgetRefused>;

/** Keep a failed or interrupted dispatch distinct from a confirmed success. */
export type FailureOutcome = Exclude<AttemptOutcome, typeof ProviderCheckOutcome.Pass>;

/** Record an undispatched check as a budget stop only when the writer can prove it. */
export type UnsentOutcome = Exclude<FailureOutcome, typeof ProviderCheckOutcome.Fail>;
