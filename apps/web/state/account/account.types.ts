/** @file Derive account display choices and membership details from the checked reply. */

import { sharedStateKindSchema } from '@opencrane/protocol-status';
import { accountResponseSchema } from '@opencrane/protocol-people-members';
import type { AccountResponse } from '@opencrane/protocol-people-members/types';

/** Keep profile and budget notices in step with the shared status component. */
export const AccountNotice = {
  /** Wait for fresh account details before displaying private information. */
  Checking: sharedStateKindSchema.enum.checking,
  /** Hide information the current account can no longer read. */
  AccessChanged: sharedStateKindSchema.enum.access_changed,
  /** Offer another check after a temporary problem. */
  Failed: sharedStateKindSchema.enum.failed,
} as const;

/** Distinguish a missing session from lost access or a temporary failure. */
export const AccountStage = {
  /** Hide details until this visit has a fresh reply. */
  Loading: 'loading',
  /** Offer sign-in again when the current session has ended. */
  SignedOut: 'signed-out',
  /** Hide the account when the server no longer admits this member. */
  Refused: 'refused',
  /** Offer a fresh account check after a temporary problem. */
  Failed: AccountNotice.Failed,
  /** Open the budget and plan controls for this member. */
  Ready: 'ready',
} as const;

/** Describe how much of the account can be shown at this point. */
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

/** Distinguish a new visit from a check prompted by a refused card. */
export type AccountRead = typeof AccountRead[keyof typeof AccountRead];

/** Show private details only when this visit has a checked reply. */
export type AccountState =
  | {
    /** Keep private details hidden while loading or when the check failed. */
    kind: Exclude<AccountStage, typeof AccountStage.Ready>;
  }
  | {
    /** Allow the page to show the checked account and open the live cards. */
    kind: typeof AccountStage.Ready;
    /** Supply the organisation, memberships and assistant for this member. */
    details: AccountResponse;
  };

/** Use the assignment status reported by the account check. */
export const Assignment = accountResponseSchema.shape.assistant.enum;

/** Offer only the next step identified by Server. */
export const NextStep = accountResponseSchema.shape.next.unwrap().enum;

/** Tell a local assignment from membership supplied by the identity provider. */
export const MembershipSource =
  accountResponseSchema.shape.groups.unwrap().element.shape.membershipSource.enum;
