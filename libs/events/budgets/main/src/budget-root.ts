/** @file Check the allowance and stop records shared by calls within one turn. */

import { z } from 'zod';

import { centsSchema, id } from '@opencrane/events-fields';

const integer = z.int();
const nonNegativeInteger = integer.nonnegative();
const minimumAllowanceCents = 1;
const maximumAllowanceCents = 1_000;
const positiveAllowance = integer.min(minimumAllowanceCents);
const allowance = positiveAllowance.max(maximumAllowanceCents);

// Preserve the original error text for malformed digests on allowances and retries.
const text = z.string();
const rootDigest = text.regex(/^[a-f0-9]{64}$/u);
const optionalDigest = rootDigest.optional();

/** Identify the only model task that can spend a nightly maintenance allowance. */
export const maintenanceBudgetTask = 'frequent_automation';

/** Limit a single run of nightly Memory maintenance to one euro. */
export const nightlyAllowanceCents = 100;

const maintenance = z.strictObject({
  scopeId: id,
  nightId: id,
  batchKey: id,
  inputRevision: id,
  task: z.literal(maintenanceBudgetTask),
  model: id,
  providerId: id,
  bindingSequence: integer.positive(),
  priceTableId: id,
});

/** Bind the spending allowance for a turn to the requester, assistant and paying group. */
export const budgetRootAllowanceSetDataSchema = z.strictObject({
  rootId: id,
  requesterId: id,
  conversationId: id,
  turnId: id,
  threadId: id,
  assistantId: id,
  computerId: id,
  generation: nonNegativeInteger,
  payingGroupId: id,
  allowanceCents: allowance,
  preparationDigest: optionalDigest,
  maintenance: maintenance.optional(),
});

/** Identify the event that ended a turn's permission to spend. */
export const BudgetSourceStopReason = {
  /** Honour the requester's instruction to stop. */
  RequesterStop: 'requester_stop',
  /** Close the allowance when the turn finishes. */
  TurnEnded: 'turn_ended',
  /** Close the allowance when the requester loses access. */
  AccessRevoked: 'access_revoked',
  /** Close the allowance when the routine stops. */
  RoutineStop: 'routine_stop',
} as const;

/** Explain why the budget writer itself stopped a turn. */
export const BudgetRootStopReason = {
  /** Refuse a call whose cost could exceed the remaining allowance. */
  AllowanceExhausted: 'allowance_exhausted',
  /** Refer to the spending limit that prevents the next call. */
  CeilingStop: 'ceiling_stop',
  /** Refer to the reservation whose final charge exceeded the amount held. */
  ReservationExceeded: 'budget_reservation_exceeded',
} as const;

const sourceStopSchema = z.strictObject({
  rootId: id,
  reason: z.enum(Object.values(BudgetSourceStopReason)),
  sourceSubject: id,
  sourcePosition: integer.positive(),
  sourceEventId: id,
});

const allowanceStop = z.strictObject({
  rootId: id,
  reason: z.literal(BudgetRootStopReason.AllowanceExhausted),
  attemptedBoundCents: integer.positive(),
  availableCents: centsSchema,
});

const ceilingStop = z.strictObject({
  rootId: id,
  reason: z.literal(BudgetRootStopReason.CeilingStop),
  stopId: id,
});

const reservationStop = z.strictObject({
  rootId: id,
  reason: z.literal(BudgetRootStopReason.ReservationExceeded),
  reservationId: id,
});

/** Require evidence of why the writer stopped accepting reservations for this root. */
export const budgetRootStoppedDataSchema = z.discriminatedUnion('reason', [
  sourceStopSchema,
  allowanceStop,
  ceilingStop,
  reservationStop,
]);

const dispatchGate = z.literal(1);

/** Accept older holds without the dispatch, expiry and retry evidence saved on newer calls. */
export const budgetCallRetrySchema = z.object({
  dispatchGate: dispatchGate.optional(),
  // Keep the original native access expiry in Unix milliseconds through writer restarts.
  accessExpiresAt: nonNegativeInteger.optional(),
  retryDigest: optionalDigest,
  bodyDigest: optionalDigest,
});
