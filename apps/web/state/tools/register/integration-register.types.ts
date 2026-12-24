/** @file Match each integration filter to the tab shown above the register. */

/** Choose the subset of the organisation register to search. */
export const Tab = {
  /** Show every integration available to the administrator. */
  All: 'all',
  /** Include unavailable integrations and those needing a decision. */
  Attention: 'attention',
  /** Show only integrations whose tool list awaits review. */
  Review: 'review',
} as const;

/** Identify the filter applied before the search text. */
export type Tab = typeof Tab[keyof typeof Tab];

/** Keep visible progress and screen reader announcements consistent. */
export const RegisterMessage = {
  /** Wait for the initial list. */
  Loading: 'Loading integrations…',
  /** Keep a dated list available while refreshing. */
  Refreshing: 'Refreshing the integrations list…',
  /** Tell the reader the previous results can still be used. */
  Retained: 'The list below stays usable.',
  /** Wait for a retry with no previous list. */
  Waiting: 'Waiting for the list to load.',
  /** Explain why the first read returned no usable list. */
  Unavailable: 'The organisation register is unavailable.',
} as const;

/** Keep the visible label with the filter selected by keyboard or pointer. */
export type RegisterTab = {
  /** Use the same filter in the store and the labelled panel. */
  id: Tab;
  /** Identify the choice for the person browsing the register. */
  label: string;
};
