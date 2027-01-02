/** @file Share a turn's saved spending stop and the inputs needed to explain it. */

import type { z } from 'zod';

import type { budgetStopId } from '@opencrane/budgets-replay/active-stops';
import type { TurnStopReason } from '@opencrane/events-conversations-turns/fields';
import type {
  agentTurnStopRequestedDataSchema,
} from '@opencrane/events-conversations-turns/lifecycle';

/** Identify a saved stop that the Server bridge must deliver for spending reasons. */
export type BudgetStop = Extract<z.infer<typeof agentTurnStopRequestedDataSchema>, {
  /** Select a spending restriction and exclude a stop requested by a person. */
  reason: typeof TurnStopReason.Budget;
}>;

/** Bind a spending enquiry to the turn, the original message and any stop already recorded. */
export interface BudgetStopQuery
{
  /** Match the conversation, turn, assistant and payer that were admitted together. */
  work: Parameters<typeof budgetStopId>[1];
  /** Distinguish restrictions already in force when the message was saved from later stops. */
  admittedAt: number;
  /** Prefer this saved stop to a newer restriction when explaining the same turn again. */
  recordedStopId?: string | undefined;
}
