import { accountResponseSchema, type AccountResponse } from '@opencrane/protocol';

/** Distinguish a missing session from lost access or a temporary failure. */
export const AccountStage = {
  /** Hide details until this visit has a fresh reply. */
  Loading: 'loading',
  /** Offer sign-in again when the current session has ended. */
  SignedOut: 'signed-out',
  /** Hide the account when the server no longer admits this member. */
  Refused: 'refused',
  /** Offer a fresh account check after a temporary problem. */
  Failed: 'failed',
  /** Open the budget and plan controls for this member. */
  Ready: 'ready',
} as const;

export type AccountStage = typeof AccountStage[keyof typeof AccountStage];

/** Decide how a new read affects the controls already open. */
export const AccountRead = {
  /** Start with a fresh check on opening the account or returning to the tab. */
  Open: 'open',
  /** Keep the failed plan card while rechecking membership. */
  PlanRefused: 'chatgpt-refused',
  /** Remove the refused socket and never reopen it automatically. */
  BudgetRefused: 'budget-refused',
} as const;

export type AccountRead = typeof AccountRead[keyof typeof AccountRead];

/** Show private details only when this visit has a checked reply. */
export type AccountState =
  | { kind: Exclude<AccountStage, typeof AccountStage.Ready> }
  | { kind: typeof AccountStage.Ready; details: AccountResponse };

/** Use the assignment status reported by the account check. */
export const Assignment = accountResponseSchema.shape.assistant.enum;

/** Offer only the next step identified by Server. */
export const NextStep = accountResponseSchema.shape.next.unwrap().enum;

/** Tell a local assignment from membership supplied by the identity provider. */
export const MembershipSource =
  accountResponseSchema.shape.groups.unwrap().element.shape.membershipSource.enum;
