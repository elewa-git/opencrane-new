/** @file Check the optional personal budget sent with a member’s chat context. */

import { z } from 'zod';
import { budgetSummarySchema } from './budgets.ts';

const cents = budgetSummarySchema.shape.ceilingCents;
/** Read the private monthly summary without revealing other payers or reservations. */
export const memberBudgetSchema = z.object({
  limitCents: cents.nullable(),
  usedCents: cents,
  leftCents: cents.nullable(),
  resetAt: z.iso.datetime({ offset: true }),
  models: z.array(z.object({ model: z.string().min(1), usedCents: cents }).strict()),
}).strict();
/** Give the account page only the spending details its member may see. */
export type MemberBudget = z.infer<typeof memberBudgetSchema>;
