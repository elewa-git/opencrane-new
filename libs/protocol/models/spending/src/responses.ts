/** @file Return only public charge details and the positions used to read the next page. */

import { z } from 'zod';

import { ObservationOutcome } from '@opencrane/events-effects/values';

import { maximumReportRows } from './queries.ts';
import { EffectState } from './spending.types.ts';

const text = z.string();
const reference = text.min(1);
const integer = z.int();
const position = integer.nonnegative();
const recordedPosition = integer.positive();
const cents = integer.nonnegative();
const time = z.iso.datetime({ offset: true });
const payer = {
  payingGroupId: reference.nullable(),
  assistantId: reference.nullable(),
  reservedAt: time,
};
const amounts = {
  heldCents: cents,
  settledCents: cents.nullable(),
};
const progress = {
  sequence: position,
  generation: position,
};

/** Apply the page bound without relaxing the report's row check. */
function reportRows<Row extends z.ZodObject>(row: Row)
{
  const rows = z.array(row);
  return rows.max(maximumReportRows);
}

/** Explain how far a reserved call progressed, including an unconfirmed charge. */
const CallEvidence = {
  Held: 'held',
  Settled: 'settled',
  Unknown: 'unknown',
  NotDispatched: 'not_dispatched',
} as const;

const call = z.strictObject({
  reservationId: reference,
  permitId: reference,
  position,
  ...payer,
  day: z.iso.date(),
  month: text.regex(/^\d{4}-\d{2}$/u),
  ...amounts,
  evidence: z.enum(Object.values(CallEvidence)),
});

/** Keep reservation dates with the call even if a later report changes the charge. */
export const spendingCallsResponseSchema = z.strictObject({
  rows: reportRows(call),
  ...progress,
  next: text.nullable(),
});

/** List the saved events that can change the known cost of a permit. */
const EffectEvent = {
  Observed: 'effect.observed',
  Uncertain: 'effect.uncertain',
  Resolved: 'effect.resolved',
} as const;

const outcome = z.enum([
  ObservationOutcome.Success, ObservationOutcome.Error, EffectState.Settled, EffectState.Released,
]);
const change = z.strictObject({
  eventId: reference,
  permitId: reference,
  position: recordedPosition,
  time,
  type: z.enum(Object.values(EffectEvent)),
  outcome: outcome.nullable(),
  costCents: cents.nullable(),
  settledCents: amounts.settledCents,
  resolvedBy: reference.nullable(),
  changeRef: reference.nullable(),
});

/** Return each observed cost or administrative resolution in its recorded order. */
export const spendingEffectsResponseSchema = z.strictObject({
  rows: reportRows(change),
  ...progress,
  next: reference.nullable(),
});

const current = z.strictObject({
  permitId: reference,
  position: recordedPosition,
  ...payer,
  ...amounts,
  state: z.enum([
    EffectState.OutcomeUnknown,
    EffectState.ResolutionPending,
    EffectState.Released,
    EffectState.Settled,
  ]),
  conflict: z.boolean(),
  budgetPosition: position,
  effectPosition: position,
});

/** Show the current charge and whether the available evidence conflicts. */
export const currentEffectsResponseSchema = z.strictObject({
  rows: reportRows(current),
  ...progress,
  next: reference.nullable(),
});
