/** @file Name the notices that Web screens and stores can display to a member. */

import { sharedStateKindSchema } from '@opencrane/protocol-status';

const shared = sharedStateKindSchema.enum;

/** Combine checked server values with messages used only while displaying a change. */
export const PresentationState = {
  /** Show what must be set up before the feature is available. */
  NotConfigured: shared.not_configured,
  /** Keep an unfinished change separate from a saved change. */
  Draft: shared.draft,
  /** Wait for fresh evidence before offering a decision. */
  Checking: shared.checking,
  /** Ask the person for the missing information. */
  NeedsInput: shared.needs_input,
  /** Allow use after the latest successful check. */
  Ready: shared.ready,
  /** Explain a failure and offer a retry only when the caller permits it. */
  Failed: shared.failed,
  /** Offer to check an uncertain outcome before repeating a change. */
  Unknown: shared.unknown,
  /** Hide private details when the current person loses permission. */
  AccessChanged: shared.access_changed,
  /** Explain why a control has been switched off. */
  Disabled: shared.disabled,
  /** Wait for a submitted change to take effect. */
  Applying: 'applying',
  /** Show the evidence that the action completed. */
  Confirmed: 'confirmed',
  /** Keep work on hold until its conditions are met. */
  Paused: 'paused',
  /** Explain what is preventing an action. */
  Blocked: 'blocked',
  /** Explain why the request was declined. */
  Refused: 'refused',
  /** Show when a former connection is no longer active. */
  Removed: 'removed',
  /** Tell the person when the next check is due. */
  Waiting: 'waiting',
  /** Give the time a future action is due to start. */
  Scheduled: 'scheduled',
  /** Identify an action that can no longer be taken. */
  Expired: 'expired',
} as const;

/** Describe a browser notice without changing the status saved by Server. */
export type PresentationState = typeof PresentationState[keyof typeof PresentationState];
