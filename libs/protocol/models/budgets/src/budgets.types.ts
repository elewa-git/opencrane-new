/** @file Give budget readers the exact details allowed in each public or private reply. */

import type { z } from 'zod';

import type { budgetSummarySchema, budgetStopStatusSchema } from './budgets.ts';
import type { memberBudgetSchema } from './member-budget.ts';

/** Give the spending editor the saved amounts and sequence for its next change. */
export type BudgetSummary = z.infer<typeof budgetSummarySchema>;

/** Describe the stop reply available to a participant in this conversation. */
export type BudgetStopStatus = z.infer<typeof budgetStopStatusSchema>;

/** Give the account page only the spending details its member may see. */
export type MemberBudget = z.infer<typeof memberBudgetSchema>;
