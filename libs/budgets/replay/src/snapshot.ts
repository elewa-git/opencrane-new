/** @file Check a saved budget or supply the empty state before any limit has been set. */
import { z } from 'zod';

import { reservationSchema } from '@opencrane/budgets-reservations';
import { budgetCallDispatchAdmittedDataSchema } from '@opencrane/events/budget-reservations';
import { budgetStopReasonSchema } from '@opencrane/events-budgets/limits';
import {
  budgetRootAllowanceSetDataSchema,
  budgetRootStoppedDataSchema,
} from '@opencrane/events-budgets/roots';

import type { BudgetState } from './state.types.ts';

/** Validate the list of separate limits for groups and assistants. */
export const ceilingsSchema = z.array(z.object({ scope: z.enum(['paying_group', 'assistant']), scopeId: z.string(), ceilingCents: z.int().nonnegative() }));
const stopSchema = z.object({ id: z.string(), position: z.int().nonnegative(),
  reasons: z.array(budgetStopReasonSchema) });
const stoppedWorkSchema = z.object({ conversationId: z.string(), turnId: z.string(),
  stopId: z.string() });
const rootSchema = budgetRootAllowanceSetDataSchema.extend({
  position: z.int().nonnegative(), stop: budgetRootStoppedDataSchema.optional(),
});
/** Check the saved spending position and all unsettled holds before replay continues. */
export const stateSchema = z.object({ dailyCeilingCents: z.int().nonnegative(), ceilingCents: z.int().nonnegative(),
  periodStart: z.string().optional(), defaultPayingGroupId: z.string().optional(), ceilings: ceilingsSchema.default([]), sequence: z.int().nonnegative().default(0),
  roots: z.array(rootSchema).default([]), reservations: z.array(reservationSchema), limits: z.array(budgetStopReasonSchema).default([]),
  dispatches: z.array(budgetCallDispatchAdmittedDataSchema).default([]),
  stops: z.array(stopSchema).default([]), stoppedWork: z.array(stoppedWorkSchema).default([]) });

/** Start replay with no spending authority until a saved limit grants it. */
export const emptyBudget = (): BudgetState => ({ dailyCeilingCents: 0, ceilingCents: 0, ceilings: [], sequence: 0, roots: [], reservations: [], dispatches: [], limits: [], stops: [], stoppedWork: [] });
