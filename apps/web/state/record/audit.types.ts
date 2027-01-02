/** @file Describe the history screen's states, filters and links to the page around it. */
import type { Signal } from '@angular/core';

/** Track list and detail reads independently throughout this visit. */
export const LoadState = {
  /** Wait for the requested entries. */
  Loading: 'loading',
  /** Show the latest authorised results. */
  Ready: 'ready',
  /** Offer another read and mark earlier results as stale. */
  Unavailable: 'unavailable',
  /** Forget protected results when the server refuses access. */
  Access: 'access',
} as const;

/** Restrict the list and detail to states supported by the screen. */
export type LoadState = typeof LoadState[keyof typeof LoadState];

/** Offer these windows for organisation history, measured in whole days. */
export const HistoryDays = {
  /** Look back one day from the current time. */
  Day: 1,
  /** Start each visit with the previous week. */
  Week: 7,
  /** Offer a wider window for older decisions. */
  Month: 30,
} as const;

/** Send neither a family nor an outcome for a filter set to All. */
export const noFilter = '';

/** Connect one visit to the conversation input, the menu and the selected button. */
export interface AuditControls
{
  /** Use the member's action history when a conversation ID is present. */
  conversationId: Signal<string | undefined>;
  /** Remove the organisation menu once either read is refused. */
  accessLost(): void;
  /** Return focus only while the selected button is still available. */
  closed(restoreFocus: boolean): void;
}
