/** @file Describe why a limit stopped spending and whose work the limit covers. */
import type { z } from 'zod';
import type { budgetStopReasonSchema } from '@opencrane/events-budgets/limits';

import type { ModelCall } from '../state.types.ts';

/** Describe one limit and the spending recorded against it when a stop was saved. */
export type StopReason = z.infer<typeof budgetStopReasonSchema>;

/** Name the turn a call belongs to and the payer whose limits it must respect. */
export type BudgetWork = Pick<ModelCall, 'conversationId' | 'turnId' | 'assistantId' | 'payingGroupId'>;

/** Name only the assistant and paying group, for checks that do not concern a single turn. */
export type BudgetPayer = Pick<ModelCall, 'assistantId' | 'payingGroupId'>;
