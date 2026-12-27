/** @file Carry the checked Computer and the original access deadline into native model calls. */

import type { parseTurnToken } from './admission/decision-turn-token.ts';

/** Identify the Computer that presented the signed turn. */
export interface Computer
{
  /** Select the assistant running on this Computer. */
  assistant: string;
  /** Match the Computer named by the saved delegation. */
  computer: string;
  /** Stop a replacement Computer from using a previous turn. */
  generation: number;
}

/** Use the claims verified by the turn token parser. */
export type SignedTurn = ReturnType<typeof parseTurnToken>;

/** Keep a caller's deadline even if loading the saved turn takes most of the available time. */
export interface DescendantTiming
{
  /** Stop all checks at this point on the monotonic clock. */
  deadline: number;
  /** Reuse the access check start time when the caller already began one. */
  started?: number | undefined;
}

/** Bind a verified native turn to one Computer record and the access check already in progress. */
export interface NativeTurn extends DescendantTiming
{
  /** Keep the start of the access check that authenticated the turn. */
  started: number;
  /** Check the identity supplied by the authenticated Computer. */
  computer: Computer;
  /** Compare the signed claims with the saved delegation. */
  turn: SignedTurn;
  /** Refuse a different Computer state before allowing the call. */
  computerSequence: number;
}

/** Reserve a permit for the exact request that an internal caller verified. */
export interface NativeReservation
{
  /** Preserve the submitted request for the original permit check. */
  raw: string;
  /** Recognise a retry of the same call. */
  callId: string;
  /** Save the decision for this reservation and return its reference. */
  allow: (reservationId: string, requestId: string) => Promise<string>;
}
