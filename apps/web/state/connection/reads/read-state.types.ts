/** @file Track private list and detail reads through refresh, failure and access changes. */

import { PresentationState } from '../../../src/app/core/presentation.types';

/** Distinguish a missing record from a failure or loss of permission. */
export const ScreenState = {
  /** Wait for the first read before showing private details. */
  Loading: 'loading',
  /** The service supplied a checked record. */
  Ready: PresentationState.Ready,
  /** Offer another read after a temporary failure. */
  Failed: PresentationState.Failed,
  /** Clear details when the selected record is missing. */
  Missing: 'missing',
  /** Remove protected results when the session or permission changes. */
  Access: 'access',
} as const;

/** Select the current outcome for a private detail page. */
export type ScreenState = typeof ScreenState[keyof typeof ScreenState];

/** Keep a failed list refresh separate from the initial read. */
export const LoadState = {
  /** Wait for the first checked list. */
  Loading: ScreenState.Loading,
  /** Display the last successfully checked list. */
  Ready: ScreenState.Ready,
  /** Display the retry action if the latest read failed. */
  Failed: ScreenState.Failed,
  /** Keep the previous rows on screen during a refresh. */
  Retrying: 'retrying',
  /** Withdraw private rows when the account loses access. */
  Access: ScreenState.Access,
} as const;

/** Identify the list state independently of a pending command. */
export type LoadState = typeof LoadState[keyof typeof LoadState];
