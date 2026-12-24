/** @file Match each integration filter to the tab shown above the register. */

/** Choose the full register, integrations needing attention or those awaiting review. */
export type Tab = 'all' | 'attention' | 'review';

/** Keep the visible label with the filter selected by keyboard or pointer. */
export type RegisterTab = {
  /** Use the same filter in the store and the labelled panel. */
  id: Tab;
  /** Identify the choice for the person browsing the register. */
  label: string;
};
