/** @file Carry the checked Computer and the original access deadline into native model calls. */

import type { z } from 'zod';

import type { ComputerSummary } from '@opencrane/auth-computers/models/computer-summary';
import type { StoredEvent } from '@opencrane/event-store/contract';
import type { nativeDelegationTask } from '@opencrane/events-computers/delegation';
import type { computerTurnStartedDataSchema } from '@opencrane/events-computers-turns';

import type { parseTurnToken } from '@opencrane/models-decisions-turn-claims/token';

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

/** Read the same saved start that supplied the original turn's authority. */
export type TurnStart = z.infer<typeof computerTurnStartedDataSchema>;

/** Require the delegation details specific to a native descendant. */
export type Descendant = Extract<TurnStart, {
  /** Select native turns delegated by another turn. */
  task: typeof nativeDelegationTask;
}>;

/** Keep the saved start and its verified delegation together until the turn closes. */
export type SavedDescendant = {
  /** Identify the exact start record for conflict checks. */
  start: StoredEvent;
  /** Match the assistant, generation and scope granted to the descendant. */
  binding: Descendant;
  /** Refuse a new call once this turn has closed. */
  closed: boolean;
};

/** Recheck native calls against the same Computer history used to admit each turn. */
export type AdmissionSummary = {
  /** Supply the current Computer identity and the original turns. */
  computer: ComputerSummary;
  /** Look up the saved start and closure state by delegation identifier. */
  descendants: Map<string, SavedDescendant>;
};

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
