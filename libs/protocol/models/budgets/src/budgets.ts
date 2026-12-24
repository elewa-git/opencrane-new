/** @file Check limit changes, payer choices and the explanation for a stopped turn. */

import { BudgetScope } from '@opencrane/events-fields/budget';
import { teamCreatedDataSchema } from '@opencrane/events-people-membership';
import { recordIdSchema } from '@opencrane/events/ids';
import { z } from 'zod';
import {
  BudgetStopCallState, BudgetStopExecution, BudgetStopRemedy, BudgetStopState,
} from '@opencrane/protocol-models-spending/values';

const id = recordIdSchema;
const cents = z.int().nonnegative();
const fields = { commandId: id, expectedSequence: z.int().nonnegative(), ceilingCents: cents };
// Only named budgets require a second identifier.
const namedScope = z.enum([BudgetScope.PayingGroup, BudgetScope.Assistant]);
/** Check a requested limit and require an identifier for a named payer. */
export const budgetCommandSchema = z.discriminatedUnion('scope', [
  z.object({
    ...fields,
    scope: z.literal(BudgetScope.Organisation),
    dailyCeilingCents: cents.optional(),
    defaultPayingGroupId: id.optional(),
  }).strict(),
  z.object({ ...fields, scope: z.literal(BudgetScope.PayingGroup), scopeId: id }).strict(),
  z.object({ ...fields, scope: z.literal(BudgetScope.Assistant), scopeId: id }).strict(),
]);
const totals = { monthlyLimitReached: z.boolean().optional(), todayCents: cents, monthCents: cents, reservedCents: cents, ceilingCents: cents };
/** Read saved limits and current charges for the organisation and its payers. */
export const budgetSummarySchema = z.object({
  sequence: z.int().nonnegative(), defaultPayingGroupId: id.nullable(), periodStart: z.string().nullable(),
  ...totals, dailyCeilingCents: cents, dailyLimitReached: z.boolean().optional(),
  ceilings: z.array(z.object({ scope: namedScope, scopeId: id, ...totals })),
});
/** Give the spending editor the saved amounts and sequence for its next change. */
export type BudgetSummary = z.infer<typeof budgetSummarySchema>;

/** Read the saved limits and usage without trusting other account settings in this reply. */
export const budgetResponseSchema = z.object({ budget: budgetSummarySchema });

/** Let the editor offer a different choice only after this precise refusal. */
export const spendingChoiceRefusalSchema = z.object({
  status: z.literal('refused'),
  reason: z.literal('spending_choice_unavailable'),
}).strict();

// Accept saved resource ids, including older ids outside the command API's format.
const storedChoiceId = teamCreatedDataSchema.shape.teamId.regex(/^[^.*>\s]+$/u);
const storedChoiceName = teamCreatedDataSchema.shape.name;
/** Check which groups or assistants to offer and where to resume the list. */
export const budgetChoicesQuerySchema = z.object({
  kind: namedScope,
  after: storedChoiceId.optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
}).strict();
const budgetChoiceCap = z.discriminatedUnion('status', [
  z.object({ status: z.literal('set'), ceilingCents: cents }).strict(),
  z.object({ status: z.literal('not_configured') }).strict(),
  z.object({ status: z.literal('unavailable') }).strict(),
]);
/** Show each possible payer and whether the current limit is available. */
export const budgetChoicesResponseSchema = z.object({
  status: z.enum(['current', 'applying']),
  rows: z.array(z.object({
    id: storedChoiceId, displayName: storedChoiceName,
    sequence: z.int().positive(), cap: budgetChoiceCap,
  }).strict()).max(50),
  next: storedChoiceId.nullable(),
}).strict();

const stopReason = z.object({
  scope: z.enum(Object.values(BudgetScope)),
  period: z.enum(['daily', 'monthly']),
  cause: z.enum(['limit_reached', 'bound_refused', 'zero_ceiling', 'ceiling_lowered', 'legacy_exhaustion']),
  resetAt: z.iso.datetime({ offset: true }),
  remedy: z.enum(Object.values(BudgetStopRemedy)),
  limitCents: cents.optional(),
}).strict();
const stoppedWork = z.object({
  turnId: id, execution: z.enum(Object.values(BudgetStopExecution)),
}).strict();
const stoppedCall = z.discriminatedUnion('status', [
  z.object({ reference: id,
    status: z.enum([BudgetStopCallState.Held, BudgetStopCallState.PossiblySent]),
    heldCents: cents.optional() }).strict(),
  z.object({ reference: id, status: z.literal(BudgetStopCallState.Charged),
    chargedCents: cents.optional() }).strict(),
  z.object({ reference: id, status: z.literal(BudgetStopCallState.Released) }).strict(),
]);
const position = z.int().nonnegative();
/** Explain a stopped turn without requiring amounts a reader may not see. */
export const budgetStopStatusSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal(BudgetStopState.NotStopped) }).strict(),
  z.object({ status: z.literal(BudgetStopState.Stopped), stopId: id,
    reasons: z.array(stopReason).min(1), work: z.array(stoppedWork), calls: z.array(stoppedCall),
    positions: z.object({ stop: position, turn: position.nullable(), conversation: position,
      computer: position, budget: position }).strict(),
  }).strict(),
]);
/** Describe the stop reply available to a participant in this conversation. */
export type BudgetStopStatus = z.infer<typeof budgetStopStatusSchema>;
