/** @file Share the budget and charge choices used by Web and the spending contracts. */

import { z } from 'zod';

import {
  EffectEvidenceKind as RecordedEvidence,
  EffectReason as RecordedReason,
  EffectResolution,
  ObservationOutcome as RecordedOutcome,
} from '@opencrane/events-effects/values';

/** Explain how far a reserved call progressed, including an unconfirmed charge. */
export const CallEvidence = {
  /** The reservation has no final charge yet. */
  Held: 'held',
  /** A final charge is recorded, including a confirmed zero. */
  Settled: 'settled',
  /** The outcome is uncertain or reported amounts disagree. */
  Unknown: 'unknown',
  /** The provider never received the request. */
  NotDispatched: 'not_dispatched',
} as const;

/** Name the two possible replies to a budget stop lookup. */
export const BudgetStopState = {
  /** This turn has no saved stop details. */
  NotStopped: 'not_stopped',
  /** The reply identifies the limit and the affected work. */
  Stopped: 'stopped',
} as const;

/** Explain the next step for one limit that stopped the work. */
export const BudgetStopRemedy = {
  /** The limit needs an admin to change it. */
  AskAdmin: 'ask_admin',
  /** The next period can also restore available funds. */
  AskAdminOrWait: 'ask_admin_or_wait',
} as const;

/** Describe how far this turn ran before the stop. */
export const BudgetStopExecution = {
  /** The limit prevented the turn from starting. */
  NotStarted: 'not_started',
  /** The turn is still stopping. */
  Stopping: 'stopping',
  /** The turn has ended. */
  Ended: 'ended',
} as const;

/** Distinguish a possible cost from a recorded charge on a stopped turn. */
export const BudgetStopCallState = {
  /** The budget has reserved an amount for the call. */
  Held: 'held',
  /** The call may have reached the provider. */
  PossiblySent: 'possibly_sent',
  /** The final charge is known. */
  Charged: 'charged',
  /** The budget has released the reservation. */
  Released: 'released',
} as const;

/** Identify the current state of the reserved cost of one model call. */
export const EffectState = {
  /** Wait for usage or review missing and conflicting evidence. */
  OutcomeUnknown: 'outcome_unknown',
  /** Wait for the budget to apply a recorded decision. */
  ResolutionPending: 'resolution_pending',
  ...EffectResolution,
} as const;

const evidence = z.enum(RecordedEvidence);
const outcomes = z.enum(RecordedOutcome);
const reasons = z.enum(RecordedReason);

/** Offer administrators only evidence kinds that a saved resolution can contain. */
export const EffectEvidenceKind = evidence.enum;

/** Give the spending page the available results for one observed attempt. */
export const ObservationOutcome = outcomes.enum;

/** Name the reasons a charge can require review on the spending page. */
export const EffectReason = reasons.enum;
