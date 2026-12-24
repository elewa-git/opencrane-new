/** @file Give the setup screens a common vocabulary for saved results and access changes. */

import { SurveySaveStatus } from '@opencrane/protocol-agents-survey/choices';

/** Distinguish a failed check from a change whose result is still uncertain. */
export const RequestState = {
  /** Wait for Server to return a checked result. */
  Loading: 'loading',
  /** Show the current data and allow the next action. */
  Ready: 'ready',
  /** Wait for a change the member has already submitted. */
  Saving: 'saving',
  /** Check the original id because the change may already be saved. */
  Unconfirmed: SurveySaveStatus.Unconfirmed,
  /** Report that Server could not complete the request. */
  Unavailable: 'unavailable',
} as const;

/** Keep the sign-in and access messages consistent on every welcome screen. */
export const SetupState = {
  ...RequestState,
  /** Ask the member to sign in before continuing. */
  SignedOut: 'signed_out',
  /** Clear private words when access has been withdrawn. */
  Refused: 'refused',
} as const;

/** Identify which welcome record Server has returned. */
export const WelcomeStatus = {
  /** Read the assignment and any missing survey or review steps. */
  NotStarted: 'not_started',
  /** Resume the saved question without starting a second welcome. */
  Active: 'welcome_active',
  /** Wait for Server to record completion after an answer. */
  Pending: 'completion_pending',
  /** Display the saved completion without a composer. */
  Completed: 'completed',
} as const;

/** Count the four saved survey answers before offering review or welcome. */
export const surveyStepCount = 4;

/** Bound a work description, custom task, edited persona or welcome answer in UTF-8 bytes. */
export const maximumAnswerBytes = 4_096;

/** Display a blank field when optional text is missing. */
export const emptyDraft = '';
