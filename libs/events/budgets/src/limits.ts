/** @file Check limits, spending periods and the reasons that stop further work. */
import { z } from 'zod';

import { centsSchema, id } from '@opencrane/events-fields';

// A ceiling or exhaustion applies to one scope: the whole silo ("global",
// no scopeId), one paying group, or one assistant (those two must name
// which one). Three strict shapes keyed on `scope` make "assistant with no
// scopeId" and "global with a scopeId" invalid instead of silently legal.
const ceilingFields = { ceilingCents: centsSchema, dailyCeilingCents: centsSchema.optional(), setBy: id };
/** Check the spending limit for the silo, a paying group or an assistant. */
export const budgetCeilingSetDataSchema = z.discriminatedUnion('scope', [
  z.object({ scope: z.literal('global'), ...ceilingFields, defaultPayingGroupId: id.optional() }).strict(),
  z.object({ scope: z.literal('paying_group'), scopeId: id, ...ceilingFields }).strict(),
  z.object({ scope: z.literal('assistant'), scopeId: id, ...ceilingFields }).strict(),
]);

/** Record the start of the new spending period with its time zone. */
export const budgetPeriodStartedDataSchema = z
  .object({ periodStart: z.iso.datetime({ offset: true }) })
  .strict();

const stopFields = {
  kind: z.enum(['daily', 'monthly']),
  reason: z.enum(['limit_reached', 'bound_refused', 'zero_ceiling', 'ceiling_lowered', 'legacy_exhaustion']),
  periodStart: z.iso.datetime({ offset: true }), resetAt: z.iso.datetime({ offset: true }),
  ceilingCents: centsSchema, settledCents: centsSchema, reservedCents: centsSchema,
  attemptedBoundCents: centsSchema, configurationId: id,
};
/** Explain the limit that prevented spending and when its period ends. */
export const budgetStopReasonSchema = z.discriminatedUnion('scope', [
  z.object({ scope: z.literal('global'), ...stopFields }).strict(),
  z.object({ scope: z.literal('paying_group'), scopeId: id, ...stopFields,
    kind: z.literal('monthly') }).strict(),
  z.object({ scope: z.literal('assistant'), scopeId: id, ...stopFields,
    kind: z.literal('monthly') }).strict(),
]);
const legacyBudgetExhaustedSchema = z.discriminatedUnion('scope', [
  z.object({ scope: z.literal('global') }).strict(),
  z.object({ scope: z.literal('paying_group'), scopeId: id }).strict(),
  z.object({ scope: z.literal('assistant'), scopeId: id }).strict(),
]);
const budgetStoppedWorkSchema = z.object({ conversationId: id, turnId: id }).strict();
/** Read earlier exhaustion records, current reasons and references to an existing stop. */
export const budgetExhaustedDataSchema = z.union([
  legacyBudgetExhaustedSchema,
  z.object({ reasons: z.array(budgetStopReasonSchema).min(1).max(4),
    work: budgetStoppedWorkSchema.optional() }).strict(),
  z.object({ stopId: id, work: budgetStoppedWorkSchema }).strict(),
]);
