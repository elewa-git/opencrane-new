/** @file Check limits, spending periods and the reasons that stop further work. */

import { z } from 'zod';

import { centsSchema, id } from '@opencrane/events-fields';
import { BudgetScope } from '@opencrane/events-fields/budget';

const organisation = z.literal(BudgetScope.Organisation);
const group = z.literal(BudgetScope.PayingGroup);
const assistant = z.literal(BudgetScope.Assistant);
const ceilingFields = {
  ceilingCents: centsSchema,
  dailyCeilingCents: centsSchema.optional(),
  setBy: id,
};

/** Require a payer ID only for a group or assistant limit. */
export const budgetCeilingSetDataSchema = z.discriminatedUnion('scope', [
  z.strictObject({ scope: organisation, ...ceilingFields, defaultPayingGroupId: id.optional() }),
  z.strictObject({ scope: group, scopeId: id, ...ceilingFields }),
  z.strictObject({ scope: assistant, scopeId: id, ...ceilingFields }),
]);

const localTime = z.iso.datetime({ offset: true });

/** Record the start of the new spending period with its time zone. */
export const budgetPeriodStartedDataSchema = z.strictObject({ periodStart: localTime });

/** Distinguish the organisation's daily limit from a monthly limit on any payer. */
export const BudgetPeriod = {
  /** Apply the daily organisation limit. */
  Day: 'daily',
  /** Apply a monthly limit to the organisation, a group or an assistant. */
  Month: 'monthly',
} as const;

/** Explain which spending rule stopped the work when the budget writer refused a charge. */
export const BudgetStopCause = {
  /** Refuse the next paid call after measured spending reaches a limit. */
  LimitReached: 'limit_reached',
  /** Recognise an older refusal based on the estimated cost of the call. */
  BoundRefused: 'bound_refused',
  /** Block spending when an administrator sets the limit to zero. */
  ZeroCeiling: 'zero_ceiling',
  /** Explain a stop caused by a reduction in the allowed amount. */
  CeilingLowered: 'ceiling_lowered',
  /** Keep stops recorded before the writer saved a specific cause. */
  LegacyExhaustion: 'legacy_exhaustion',
} as const;

/** Check which period has reached its limit. Only the organisation can stop for a day. */
export const budgetStopPeriodSchema = z.enum(Object.values(BudgetPeriod));

/** Keep the cause on the saved stop and the explanation shown to a member in agreement. */
export const budgetStopCauseSchema = z.enum(Object.values(BudgetStopCause));

const stopFields = {
  kind: budgetStopPeriodSchema,
  reason: budgetStopCauseSchema,
  periodStart: localTime,
  resetAt: localTime,
  ceilingCents: centsSchema,
  settledCents: centsSchema,
  reservedCents: centsSchema,
  attemptedBoundCents: centsSchema,
  configurationId: id,
};

const monthly = z.literal(BudgetPeriod.Month);

/** Explain the limit that prevented spending and when its period ends. */
export const budgetStopReasonSchema = z.discriminatedUnion('scope', [
  z.strictObject({ scope: organisation, ...stopFields }),
  z.strictObject({ scope: group, scopeId: id, ...stopFields, kind: monthly }),
  z.strictObject({ scope: assistant, scopeId: id, ...stopFields, kind: monthly }),
]);

const legacyBudgetExhaustedSchema = z.discriminatedUnion('scope', [
  z.strictObject({ scope: organisation }),
  z.strictObject({ scope: group, scopeId: id }),
  z.strictObject({ scope: assistant, scopeId: id }),
]);

const budgetStoppedWorkSchema = z.strictObject({ conversationId: id, turnId: id });
const maximumStopReasons = 4;
const reasons = z.array(budgetStopReasonSchema);
const nonEmptyReasons = reasons.min(1);
const recordedStop = z.strictObject({
  reasons: nonEmptyReasons.max(maximumStopReasons),
  work: budgetStoppedWorkSchema.optional(),
});

/** Read earlier exhaustion records, current reasons and references to an existing stop. */
export const budgetExhaustedDataSchema = z.union([
  legacyBudgetExhaustedSchema,
  recordedStop,
  z.strictObject({ stopId: id, work: budgetStoppedWorkSchema }),
]);
