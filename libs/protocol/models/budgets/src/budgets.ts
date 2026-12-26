/** @file Check limit changes, payer choices and the explanation for a stopped turn. */

import { z } from 'zod';

import { recordIdSchema } from '@opencrane/events-fields/ids';
import { budgetStopCauseSchema, budgetStopPeriodSchema } from '@opencrane/events-budgets/limits';
import { centsSchema } from '@opencrane/events-fields';
import { BudgetScope } from '@opencrane/events-fields/budget';
import { teamCreatedDataSchema } from '@opencrane/events-people-membership';
import {
  BudgetStopCallState, BudgetStopExecution, BudgetStopRemedy, BudgetStopState,
} from '@opencrane/protocol-models-spending/values';

import { BudgetCapStatus, BudgetChoiceRefusal, BudgetChoicesStatus } from './choices.ts';

const integer = z.int();
const position = integer.nonnegative();
const nullablePosition = position.nullable();
const text = z.string();
const flag = z.boolean();

/** Recognise the three spending limits in both an editor selection and a stopped turn. */
export const budgetScopeSchema = z.enum(BudgetScope);

const namedScope = z.enum([BudgetScope.PayingGroup, BudgetScope.Assistant]);
const fields = {
  commandId: recordIdSchema,
  expectedSequence: position,
  ceilingCents: centsSchema,
};
const organisation = z.strictObject({
  ...fields,
  scope: z.literal(BudgetScope.Organisation),
  dailyCeilingCents: centsSchema.optional(),
  defaultPayingGroupId: recordIdSchema.optional(),
});
const group = z.strictObject({
  ...fields,
  scope: z.literal(BudgetScope.PayingGroup),
  scopeId: recordIdSchema,
});
const assistant = z.strictObject({
  ...fields,
  scope: z.literal(BudgetScope.Assistant),
  scopeId: recordIdSchema,
});

/** Accept signed spending changes on the private gateway command listener. */
export const budgetCommandPath = '/budgets';

/** Check a requested limit and require an identifier for a named payer. */
export const budgetCommandSchema = z.discriminatedUnion('scope', [organisation, group, assistant]);

const totals = {
  monthlyLimitReached: flag.optional(),
  todayCents: centsSchema,
  monthCents: centsSchema,
  reservedCents: centsSchema,
  ceilingCents: centsSchema,
};
const ceiling = z.object({ scope: namedScope, scopeId: recordIdSchema, ...totals });

/** Read saved limits and current charges for the organisation and its payers. */
export const budgetSummarySchema = z.object({
  sequence: position,
  defaultPayingGroupId: recordIdSchema.nullable(),
  periodStart: text.nullable(),
  ...totals,
  dailyCeilingCents: centsSchema,
  dailyLimitReached: flag.optional(),
  ceilings: z.array(ceiling),
});

/** Read the saved limits and usage without trusting other account settings in this reply. */
export const budgetResponseSchema = z.object({ budget: budgetSummarySchema });

/** Let the editor offer a different choice only after this precise refusal. */
export const spendingChoiceRefusalSchema = z.strictObject({
  status: z.literal(BudgetChoiceRefusal.Refused),
  reason: z.literal(BudgetChoiceRefusal.PayerUnavailable),
});

// Accept saved resource IDs, including older IDs outside the command API's format.
const storedChoiceId = teamCreatedDataSchema.shape.teamId.regex(/^[^.*>\s]+$/u);
const defaultChoices = 20;
const maximumChoices = 50;
const number = z.coerce.number();
const requested = number.int();
const positive = requested.min(1);
const limit = positive.max(maximumChoices);

/** Check which groups or assistants to offer and where to resume the list. */
export const budgetChoicesQuerySchema = z.strictObject({
  kind: namedScope,
  after: storedChoiceId.optional(),
  limit: limit.default(defaultChoices),
});

const cap = z.discriminatedUnion('status', [
  z.strictObject({ status: z.literal(BudgetCapStatus.Set), ceilingCents: centsSchema }),
  z.strictObject({ status: z.literal(BudgetCapStatus.NotConfigured) }),
  z.strictObject({ status: z.literal(BudgetCapStatus.Unavailable) }),
]);
const choice = z.strictObject({
  id: storedChoiceId,
  displayName: teamCreatedDataSchema.shape.name,
  sequence: integer.positive(),
  cap,
});
const choices = z.array(choice);

/** Show each possible payer and whether the current limit is available. */
export const budgetChoicesResponseSchema = z.strictObject({
  status: z.enum(Object.values(BudgetChoicesStatus)),
  rows: choices.max(maximumChoices),
  next: storedChoiceId.nullable(),
});

const stopReason = z.strictObject({
  scope: budgetScopeSchema,
  period: budgetStopPeriodSchema,
  cause: budgetStopCauseSchema,
  resetAt: z.iso.datetime({ offset: true }),
  remedy: z.enum(Object.values(BudgetStopRemedy)),
  limitCents: centsSchema.optional(),
});
const reasons = z.array(stopReason);
const stoppedWork = z.strictObject({
  turnId: recordIdSchema,
  execution: z.enum(Object.values(BudgetStopExecution)),
});
const held = z.strictObject({
  reference: recordIdSchema,
  status: z.enum([BudgetStopCallState.Held, BudgetStopCallState.PossiblySent]),
  heldCents: centsSchema.optional(),
});
const charged = z.strictObject({
  reference: recordIdSchema,
  status: z.literal(BudgetStopCallState.Charged),
  chargedCents: centsSchema.optional(),
});
const released = z.strictObject({
  reference: recordIdSchema,
  status: z.literal(BudgetStopCallState.Released),
});
const stoppedCall = z.discriminatedUnion('status', [held, charged, released]);
const positions = z.strictObject({
  stop: position,
  turn: nullablePosition,
  conversation: position,
  computer: position,
  budget: position,
});
const stopped = z.strictObject({
  status: z.literal(BudgetStopState.Stopped),
  stopId: recordIdSchema,
  reasons: reasons.min(1),
  work: z.array(stoppedWork),
  calls: z.array(stoppedCall),
  positions,
});
const notStopped = z.strictObject({ status: z.literal(BudgetStopState.NotStopped) });

/** Explain a stopped turn without requiring amounts a reader may not see. */
export const budgetStopStatusSchema = z.discriminatedUnion('status', [notStopped, stopped]);
