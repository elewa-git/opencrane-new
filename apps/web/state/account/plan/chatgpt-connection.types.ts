/** @file Describe the actions and replies the personal ChatGPT card can display. */

import type { ChatGptCommand, ChatGptResult } from '@opencrane/protocol-models-chatgpt';

/** Use only the states supported by the personal connection contract. */
export const PlanStatus = {
  /** Show the verified account and any current limits. */
  Connected: 'connected',
  /** Explain why this installation cannot link a plan. */
  Unavailable: 'unavailable',
  /** Offer consent to a member with no saved connection. */
  Ready: 'ready',
  /** Let the member retry an interrupted sign-in. */
  Cancelled: 'cancelled',
  /** Offer another status check before relying on the link. */
  Failed: 'failed',
  /** Ask the member to approve access to their plan. */
  NeedsConsent: 'needs_consent',
  /** Allow a new sign-in or removal of the expired link. */
  Expired: 'expired',
  /** Navigate to the checked address only when starting consent. */
  Redirect: 'redirect',
} as const satisfies Record<string, ChatGptResult['status']>;

/** A redirect is a navigation instruction and never a state to display. */
export type Status = Exclude<ChatGptResult, {
  /** Keep the instruction to open consent out of the stored card details. */
  status: typeof PlanStatus.Redirect;
}>;

/** Keep personal checks distinct from requests that change the link. */
export const Action = {
  /** Check the saved connection without changing it. */
  Check: 'status',
  /** Start consent and return to the page that requested it. */
  Start: 'start',
  /** Remove the existing link after confirmation. */
  Disconnect: 'disconnect',
} as const satisfies Record<string, ChatGptCommand['action']>;

/** Name a request while the connection store waits for its response. */
export type Action = typeof Action[keyof typeof Action];

/** Return to the page where the member started consent. */
export const ReturnPage = {
  /** Return to the personal account page. */
  Account: 'account',
  /** Return to the spending controls for administrators. */
  Spending: 'spending',
} as const satisfies Record<string, Extract<ChatGptCommand, { action: typeof Action.Start }>['returnTo']>;

/** Restrict the consent return address to a page that can reopen the card. */
export type ReturnPage = typeof ReturnPage[keyof typeof ReturnPage];
