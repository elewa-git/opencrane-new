/** @file Keep the provider draft, consent and pending changes separate throughout setup. */

import { unconfirmedProviderCheck } from '@opencrane/protocol-models-providers/settings';
import type { PresentationState } from '../../../../src/app/core/presentation.types';
import type { ProviderRow } from '../requests/provider.types';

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

/** Limit the selected step to one of the available setup pages. */
export type SetupStep = typeof SetupStep[keyof typeof SetupStep];

/** Consent applies to exactly one model, provider revision and set of prices. */
export type ModelTestConsent = {
  /** Test only the connection the member approved. */
  providerId: string;
  /** Expire consent if the saved connection changes. */
  revision: number;
  /** Limit the test to the selected model. */
  model: string;
  /** Request fresh consent if the quoted prices change. */
  priceTableId: string;
};
/** Keep the request id until the server can confirm the outcome. */
export type PendingChange = {
  /** Check the original request instead of creating a second change. */
  commandId: string;
  /** Reject an edit to a connection that has since changed. */
  expectedRevision: number;
  /** Tell the member which action is waiting for confirmation. */
  operation: string;
  /** Offer another submission only after confirming the change was not recorded. */
  notRecorded?: boolean;
};
/** Track pending commands independently for each connection. */
export type PendingChanges = Record<string, PendingChange>;
/** Keep the provider choice and the entered name together. */
export type ProviderDraft = {
  /** Choose the provider for the new connection. */
  provider: ProviderRow['provider'];
  /** Show a recognisable name for this connection. */
  name: string;
};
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

/** Identify the outcome of the latest provider read. */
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

/** Choose the progress message for a provider change. */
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
  Unconfirmed: unconfirmedProviderCheck,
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
