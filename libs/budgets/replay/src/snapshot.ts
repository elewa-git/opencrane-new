/** @file Check a saved budget or supply the empty state before any limit has been set. */
import { z } from 'zod';

import { reservationSchema } from '@opencrane/budgets-reservations';
import { budgetCallDispatchAdmittedDataSchema } from '@opencrane/events/budget-reservations';
import { centsSchema } from '@opencrane/events-fields';
import { BudgetScope } from '@opencrane/events-fields/budget';
import { budgetStopReasonSchema } from '@opencrane/events-budgets/limits';
import {
  budgetRootAllowanceSetDataSchema,
  budgetRootStoppedDataSchema,
} from '@opencrane/events-budgets/roots';

import type { BudgetState } from './state.types.ts';

const position = z.int();
const savedPosition = position.nonnegative();
const payerKinds = [BudgetScope.PayingGroup, BudgetScope.Assistant] as const;
const text = z.string();
const optionalText = text.optional();
const ceilingSchema = z.object({
  scope: z.enum(payerKinds),
  scopeId: z.string(),
  ceilingCents: centsSchema,
});
/** Keep group and assistant limits separate from the silo ceiling. */
export const ceilingsSchema = z.array(ceilingSchema);
const stopSchema = z.object({
  id: z.string(),
  position: savedPosition,
  reasons: z.array(budgetStopReasonSchema),
});
const stoppedWorkSchema = z.object({
  conversationId: z.string(),
  turnId: z.string(),
  stopId: z.string(),
});
const rootSchema = budgetRootAllowanceSetDataSchema.extend({
  position: savedPosition,
  stop: budgetRootStoppedDataSchema.optional(),
});
const roots = z.array(rootSchema);
const limits = z.array(budgetStopReasonSchema);
const dispatches = z.array(budgetCallDispatchAdmittedDataSchema);
const stops = z.array(stopSchema);
const stoppedWork = z.array(stoppedWorkSchema);

/** Check the saved spending position and all unsettled holds before replay continues. */
export const stateSchema = z.object({
  dailyCeilingCents: centsSchema,
  ceilingCents: centsSchema,
  periodStart: optionalText,
  defaultPayingGroupId: optionalText,
  ceilings: ceilingsSchema.default([]),
  sequence: savedPosition.default(0),
  roots: roots.default([]),
  reservations: z.array(reservationSchema),
  limits: limits.default([]),
  dispatches: dispatches.default([]),
  stops: stops.default([]),
  stoppedWork: stoppedWork.default([]),
});

/** Start replay with no spending authority until a saved limit grants it. */
export function emptyBudget(): BudgetState
{
  return {
    dailyCeilingCents: 0,
    ceilingCents: 0,
    ceilings: [],
    sequence: 0,
    roots: [],
    reservations: [],
    dispatches: [],
    limits: [],
    stops: [],
    stoppedWork: [],
  };
}
