/** @file Restrict budget operations to the changes the budget writer can save. */
import type { EventPayload } from '@opencrane/events-definitions/types';
import type { BudgetEventType } from '@opencrane/events-fields/budget';

/** Accept only a registered budget event name and its plain fields before catalogue validation. */
export type AppendBudgetChange = (
  type: typeof BudgetEventType[keyof typeof BudgetEventType],
  payload: EventPayload,
) => Promise<void>;
