import type { PresentationState } from '../../../src/app/core/presentation.types';
import type { ProviderRow } from './provider.types';

/** Keep the order shown in the setup dialog. */
export const SetupStep = {
  /** Choose a provider and name the connection. */
  Provider: 'provider',
  /** Supply a key for this connection. */
  Key: 'key',
  /** Check reachability and choose whether to test a model. */
  Verify: 'verify',
  /** Select the models this connection can use. */
  Models: 'models',
  /** Set up grants for each model. */
  Access: 'access',
  /** Review the saved facts and any outstanding changes. */
  Done: 'done',
} as const;

export type SetupStep = typeof SetupStep[keyof typeof SetupStep];

/** Consent applies to exactly one model, provider revision and set of prices. */
export type ModelTestConsent = {
  providerId: string; revision: number; model: string; priceTableId: string;
};
/** Keep the request id until the server can confirm the outcome. */
export type PendingChange = {
  commandId: string; expectedRevision: number; operation: string; notRecorded?: boolean;
};
/** Track pending commands independently for each connection. */
export type PendingChanges = Record<string, PendingChange>;
/** Keep the provider choice and the entered name together. */
export type ProviderDraft = { provider: ProviderRow['provider']; name: string };
/** Keep a stale read separate from a refusal of access. */
export const LoadState = {
  /** Wait for the first provider list. */
  Loading: 'loading',
  /** The provider data can be displayed. */
  Ready: 'ready',
  /** The provider list was unavailable. */
  Failed: 'failed',
  /** Keep the previous rows visible during a refresh. */
  Retrying: 'retrying',
  /** The session needs to be checked again. */
  Access: 'access',
  /** This session cannot manage providers. */
  Forbidden: 'forbidden',
} as const;

export type LoadState = typeof LoadState[keyof typeof LoadState];

/** Use the same progress labels on a receipt and the setup summary. */
export const SetupProgress = {
  /** Read the latest state before offering an action. */
  Checking: 'checking',
  /** Wait for a recorded change to take effect. */
  Applying: 'applying',
  /** A saved fact confirms the step. */
  Confirmed: 'confirmed',
  /** The check ended unsuccessfully. */
  Failed: 'failed',
  /** Keep the original reference for an uncertain result. */
  Uncertain: 'unknown',
  /** The budget stopped this check. */
  Blocked: 'blocked',
  /** The current request cannot proceed. */
  Refused: 'refused',
  /** No check or stored key is available. */
  NotConfigured: 'not_configured',
} as const satisfies Record<string, PresentationState>;

export type SetupProgress = typeof SetupProgress[keyof typeof SetupProgress];

/** Interpret provider answers without treating an uncertain paid test as settled. */
export const CheckOutcome = {
  /** The provider or model responded. */
  Passed: 'pass',
  /** The attempt finished without a successful answer. */
  Failed: 'fail',
  /** The admin chose to continue without testing a model. */
  Skipped: 'skipped',
  /** The budget prevented the test from being sent. */
  BudgetRefused: 'budget_refused',
  /** A free check may finish without confirming reachability. */
  Unknown: 'unknown',
  /** The original attempt still needs checking. */
  Unconfirmed: 'outcome_unknown',
} as const;

/** Let provider commands request focus and navigation without holding page elements. */
export interface ProviderView
{
  /** Read the provider requested by the current overview link. */
  requestedId: () => string | null;
  /** Keep a new connection visible when the address names an earlier provider. */
  showProvider: (providerId: string) => void;
  /** Wait for the next step to appear before announcing its heading. */
  focusStep: () => void;
  /** Forget the original button after the dialog closes. */
  clearOpener: () => void;
  /** Put focus on the chosen connection’s chat controls after setup. */
  focusChat: (providerId: string) => void;
}
