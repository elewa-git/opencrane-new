/** @file Describe spending reads and decisions that can outlive the open evidence drawer. */

import type { EffectDetail } from '@opencrane/protocol-models-effects/types';
import { EffectState } from '@opencrane/protocol-models-spending/values';

/** Identify what a completed budget or evidence request returned. */
export const ReadStatus = {
  /** Use the checked data for this request. */
  Ready: 'ready',
  /** Explain a failed or unreadable response. */
  Failed: 'failed',
  /** Keep a temporary outage distinct from missing information. */
  Unavailable: 'unavailable',
  /** Hide both budget and evidence when access ends. */
  AccessChanged: 'access_changed',
  /** Tell the person this particular call cannot be found. */
  NotFound: 'not_found',
} as const;

/** Preserve the exact outcome until the page decides how to report it. */
export type ReadStatus = typeof ReadStatus[keyof typeof ReadStatus];

/** Discard any earlier reply when access changes. Report other failures in the active drawer. */
export type DetailReadFailure = Exclude<ReadStatus,
  typeof ReadStatus.Ready | typeof ReadStatus.AccessChanged>;

/** Only a successful read may replace the saved budget or evidence. */
export type ReadResult<T> =
  | {
    /** Confirm that this request returned a checked result. */
    state: typeof ReadStatus.Ready;
    /** Supply the requested budget or evidence to the page. */
    value: T;
  }
  | {
    /** Explain why the result cannot be shown or access needs to be cleared. */
    state: DetailReadFailure | typeof ReadStatus.AccessChanged;
  };

/** Report the latest read for the budget or the list of calls. */
export const SpendingReadState = {
  /** Wait for the first spending read. */
  Loading: 'loading',
  /** Use the checked data for this request. */
  Ready: ReadStatus.Ready,
  /** Explain a failed or unreadable response. */
  Failed: ReadStatus.Failed,
  /** Keep a temporary outage distinct from missing information. */
  Unavailable: ReadStatus.Unavailable,
} as const;

/** Keep a pending read distinct from one that cannot be completed. */
export type SpendingReadState = typeof SpendingReadState[keyof typeof SpendingReadState];

/** Show whether the selected call’s evidence can be reviewed. */
export const DrawerReadState = {
  /** Keep the drawer closed until a call is selected. */
  Idle: 'idle',
  /** Wait for the selected call or a refresh of its evidence. */
  Reading: 'reading',
  /** Use the checked data for this request. */
  Ready: ReadStatus.Ready,
  /** Explain a failed or unreadable response. */
  Failed: ReadStatus.Failed,
  /** Tell the person this particular call cannot be found. */
  NotFound: ReadStatus.NotFound,
} as const;

/** Only the active drawer can receive these updates. */
export type DrawerReadState = typeof DrawerReadState[keyof typeof DrawerReadState];

/** Save one decision against the evidence the admin saw when opening the call. */
export interface ResolutionCommand
{
  /** Identify the decision across submissions and later checks. */
  commandId: string;
  /** Reject a decision when the evidence has changed since the review. */
  expectedSequence: number;
  /** Record what the admin concluded about the call. */
  outcome: NonNullable<EffectDetail['resolution']>['outcome'];
  /** Specify the amount to charge in whole euro cents. */
  settledCents: number;
  /** Explain what the admin used to reach this decision. */
  evidence: NonNullable<EffectDetail['resolution']>['evidence'];
}

/** Keep the submitted command for later checks even if its reply is lost. */
export interface SentResolution
{
  /** Identify the call whose charge was disputed. */
  permitId: string;
  /** Compare later evidence against the version the admin reviewed. */
  expectedSequence: number;
  /** Keep the exact decision sent so the page can recognise a matching result. */
  command: ResolutionCommand;
}

/** A call can still be saving after its drawer closes. */
export interface PendingResolution extends SentResolution
{
  /** Prevent a second submission while the first request is running. */
  inFlight: boolean;
  /** Avoid repeating a notice the admin has already seen. */
  noticeShown: boolean;
  /** Cancel the active request when it can no longer update this page. */
  controller: AbortController;
  /** Explain the outstanding decision even after the drawer closes. */
  noticeMessage: string;
}

/** Leave the request controller and evidence private when listing unresolved decisions. */
export interface PendingNotice
{
  /** Identify the call to reopen for another check. */
  readonly permitId: string;
  /** Explain why this call still needs attention. */
  readonly noticeMessage: string;
}

/** Compare the latest evidence to the decision under review. */
export const ResolutionViewState = {
  /** Wait for a final charge after a matching decision. */
  Matching: 'matching',
  /** Report that a different decision was saved first. */
  Already: 'already',
  /** Charge the recorded amount, which can be zero. */
  Settled: EffectState.Settled,
  /** Release the reservation for a call that was never sent. */
  Released: EffectState.Released,
  /** Wait for a recorded decision to affect the budget. */
  Pending: 'pending',
  /** The evidence has not changed and this decision was not saved. */
  NotRecorded: 'not_recorded',
  /** Ask for a fresh review when the evidence changes. */
  Changed: 'changed',
  /** No decision needs to be checked against the latest evidence. */
  Idle: 'idle',
} as const;

/** Include the result of a completed charge in the review. */
export type ResolutionViewState = typeof ResolutionViewState[keyof typeof ResolutionViewState];

/** Tell the page when the evidence now accounts for the submitted decision. */
export interface ResolutionView
{
  /** Report how the current evidence compares with the submitted decision. */
  state: ResolutionViewState;
  /** Explain the result and any action still needed. */
  message: string;
  /** Indicate when the original command no longer needs to be checked. */
  clearSentCommand: boolean;
}

/** Track a submission as well as the result of any further check. */
export const DrawerSubmitState = {
  ...ResolutionViewState,
  /** Keep the form closed to further submissions during a save. */
  Saving: 'saving',
  /** Let the admin correct a rejected decision. */
  Invalid: 'invalid',
  /** Report a call that could not be found when saving. */
  Unavailable: 'unavailable',
  /** Keep the charge reserved while the evidence is in dispute. */
  Held: 'held',
  /** Check the original command before attempting a further save. */
  Lost: 'lost',
} as const;

/** Keep an uncertain result separate from a refusal. */
export type DrawerSubmitState = typeof DrawerSubmitState[keyof typeof DrawerSubmitState];
