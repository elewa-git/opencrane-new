import { z } from 'zod';
import { budgetSummarySchema } from './budgets.ts';

const cents = budgetSummarySchema.shape.ceilingCents;
export const memberBudgetSchema = z.object({
  limitCents: cents.nullable(),
  usedCents: cents,
  leftCents: cents.nullable(),
  resetAt: z.iso.datetime({ offset: true }),
  models: z.array(z.object({ model: z.string().min(1), usedCents: cents }).strict()),
}).strict();
export type MemberBudget = z.infer<typeof memberBudgetSchema>;
