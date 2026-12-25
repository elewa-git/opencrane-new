/** @file Name the replies the spending editor can receive when choosing a payer. */

/** Show whether the directory includes all saved changes needed for this lookup. */
export const BudgetChoicesStatus = {
  /** All required tables include the changes observed when the lookup began. */
  Current: 'current',
  /** At least one table has more saved changes to apply. */
  Applying: 'applying',
} as const;

/** Distinguish a saved limit of zero from a missing or unreadable limit. */
export const BudgetCapStatus = {
  /** Use the saved amount, including zero. */
  Set: 'set',
  /** The payer has no limit of its own. */
  NotConfigured: 'not_configured',
  /** The latest setting could not be confirmed. */
  Unavailable: 'unavailable',
} as const;

/** Identify the precise refusal that lets an administrator replace a stale payer. */
export const BudgetChoiceRefusal = {
  /** The requested change was refused. */
  Refused: 'refused',
  /** The selected group or assistant is no longer available. */
  PayerUnavailable: 'spending_choice_unavailable',
} as const;
