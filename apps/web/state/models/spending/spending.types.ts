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
  | { state: typeof ReadStatus.Ready; value: T }
  | { state: DetailReadFailure | typeof ReadStatus.AccessChanged };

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
  commandId: string;
  expectedSequence: number;
  outcome: NonNullable<EffectDetail['resolution']>['outcome'];
  settledCents: number;
  evidence: NonNullable<EffectDetail['resolution']>['evidence'];
}

/** Keep the submitted command for later checks even if its reply is lost. */
export interface SentResolution
{
  permitId: string;
  expectedSequence: number;
  command: ResolutionCommand;
}

/** A call can still be saving after its drawer closes. */
export interface PendingResolution extends SentResolution
{
  inFlight: boolean;
  noticeShown: boolean;
  controller: AbortController;
  noticeMessage: string;
}

/** Leave the request controller and evidence private when listing unresolved decisions. */
export interface PendingNotice
{
  readonly permitId: string;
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
  state: ResolutionViewState;
  message: string;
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
