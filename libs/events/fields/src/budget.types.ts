/** @file Name the saved budget events and the payers their limits cover. */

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

/** Identify budget changes during replay, including old event types that still advance the position. */
export const budgetEventPrefix = 'budget.';

/** Match the names written by the budget writer with the names registered for replay. */
export const BudgetEventType = {
  /** Set the maximum cost of work arising from a turn. */
  RootAllowanceSet: 'budget.root_allowance_set',
  /** Prevent later calls from spending that allowance. */
  RootStopped: 'budget.root_stopped',
  /** Change a spending limit or the default paying group. */
  CeilingSet: 'budget.ceiling_set',
  /** Hold funds for an intended call. */
  Reserved: 'budget.reserved',
  /** Withdraw permission to send while allowing a late settlement. */
  ReservationExpired: 'budget.reservation_expired',
  /** Record permission to send the exact call the writer checked. */
  CallDispatchAdmitted: 'budget.call_dispatch_admitted',
  /** Record the cost and known outcome of the call. */
  Settled: 'budget.settled',
  /** Record the start of the next spending period. */
  PeriodStarted: 'budget.period_started',
  /** Record why further work must stop. */
  Exhausted: 'budget.exhausted',
} as const;
