/** @file Describe the confirmation and cleanup of a single Memory removal. */
import {
  MemoryChangeOutcome,
  MemoryCleanupStatus,
} from '@opencrane/protocol-memory-receipts/values';

import type { MemoryRevision } from '../requests/memory-change.types';

/** The review is tied to a single fact, even when another fact opens in the panel. */
export interface ForgetActions
{
  /** Hide the reviewed fact when the matching change is accepted. */
  accepted(): void;
  /** Discard protected data when reading or changing the fact is refused. */
  accessLost(): void;
}

/** Keep removal of visible text separate from cleanup of the previous revision. */
export const ForgetState = {
  /** Ask the person to confirm this fact and revision. */
  Review: 'review',
  /** Wait for the removal or its first confirmed status. */
  Sending: 'sending',
  /** Check the original command because its outcome is uncertain. */
  Unconfirmed: 'unconfirmed',
  /** Show the updated fact before requesting a new decision. */
  Conflict: MemoryChangeOutcome.Conflict,
  /** The fact is hidden while cleanup continues. */
  Pending: MemoryCleanupStatus.Pending,
  /** The service has confirmed that cleanup finished. */
  Forgotten: MemoryCleanupStatus.Forgotten,
  /** The fact stays hidden even though cleanup could not be confirmed. */
  Unavailable: MemoryCleanupStatus.Unavailable,
} as const;

/** Limit the review to the supported removal and cleanup states. */
export type ForgetState = typeof ForgetState[keyof typeof ForgetState];

/** Keep only the references needed to confirm a removal after the dialog changes. */
export interface ForgetReview
{
  /** Use the same id for every check of the removal. */
  commandId: string;
  /** Remember the reviewed revision without retaining its text. */
  target: MemoryRevision;
}
