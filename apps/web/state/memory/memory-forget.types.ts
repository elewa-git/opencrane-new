import type { MemoryRevision } from './memory-change.types';

/** The review is tied to a single fact, even when another fact opens in the panel. */
export interface ForgetActions
{
  accepted(): void;
  accessLost(): void;
}

export const ForgetState = {
  Review: 'review',
  Sending: 'sending',
  Unconfirmed: 'unconfirmed',
  Conflict: 'conflict',
  Pending: 'pending',
  Forgotten: 'forgotten',
  Unavailable: 'unavailable',
} as const;

export type ForgetState = typeof ForgetState[keyof typeof ForgetState];

export interface ForgetReview
{
  commandId: string;
  target: MemoryRevision;
}
