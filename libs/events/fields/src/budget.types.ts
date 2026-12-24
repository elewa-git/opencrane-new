/** @file Name the budget a member selects and a saved ceiling or stop identifies. */

/** Identify the budget whose monthly limit is being edited. */
export const BudgetScope = {
  /** Edit the organisation limits and the default paying group. */
  Organisation: 'global',
  /** Set a separate monthly limit for one group. */
  PayingGroup: 'paying_group',
  /** Set a separate monthly limit for one shared assistant. */
  Assistant: 'assistant',
} as const;

/** Limit editor selections to supported budget scopes. */
export type BudgetScope = typeof BudgetScope[keyof typeof BudgetScope];
