/** @file Keep provider commands distinct from the evidence available after dispatch. */
import type { z } from 'zod';

import type { ProviderCheckOutcome } from '@opencrane/events-models-providers/choices';
import type { UnverifiedCommand } from '@opencrane/models-decision-request/types';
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

/** Preserve the exact signed JSON beside the member whose token was verified. */
export interface ProviderCommand
{
  /** Identify the member checked against the current connection. */
  memberId: string;
  /** Use the original value for the signature and the reservation digest. */
  raw: UnverifiedCommand;
}

/** Match the gateway request to one saved attempt before releasing credentials. */
export interface ProviderDispatch
{
  /** Include the provider and selected operation from the incoming route. */
  path: string;
  /** Require the exact model test body, or an empty body for reachability. */
  body: string;
  /** Require an unsettled reservation only for the paid test. */
  reservationId: string | undefined;
}

/** Carry the validated check and its permission together until the gateway responds. */
export interface ApprovedCheck
{
  /** Recheck this member's authority immediately before sending. */
  memberId: string;
  /** Include the reviewed provider revision and agreed test terms. */
  input: Verification;
  /** Forward the signed permission for this attempt. */
  authorization: string;
  /** Send the matching reservation with a paid request. */
  reservationId: string | undefined;
}

/** Record the result and any confirmed charge without assuming that missing usage is free. */
export interface CheckResult
{
  /** Preserve the outcome even when the connection settings change later. */
  outcome: AttemptOutcome;
  /** Link a paid attempt to the writer's record. */
  reservationId?: string | undefined;
  /** Omit the amount until the charge is known. Zero means a confirmed free result. */
  settledCents?: number | undefined;
}
