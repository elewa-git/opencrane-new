/** @file Describe the edits and save progress Web keeps while a member reviews tool access. */

import type { ToolPolicy } from '@opencrane/protocol';

/** Keep the saved mode and revision with the tool shown on the policy page. */
export type PolicyTool = ToolPolicy['tools'][number];

/** Use the modes accepted by the checked policy reply. */
export type ToolPolicyMode = PolicyTool['mode'];

/** Keep a local edit only while the tool revision still matches. */
export type ToolChoice = Pick<PolicyTool, 'mode' | 'revision'>;

/** Identify the exact definition covered by the administrator’s review. */
export type ToolReviewChoice = ToolChoice & {
  /** Match the saved choice to the tool in the reviewed catalogue. */
  name: string;
  /** Identify the exact declaration the administrator checked before saving. */
  reviewDigest: string;
};

/** Confirm the account choice when reviewing a connection. */
export interface AccountReviewChoice {
  /** Choose whether each member must connect a personal account. */
  accountMode: 'none' | 'personal';
  /** Name the free, read-only tool that confirms which account a member connected. */
  identityTool?: string;
}

/** Distinguish a pending save from one whose outcome is still uncertain. */
export type ToolPolicyState = 'loading' | 'ready' | 'saving' | 'checking' | 'conflict'
  | 'unknown' | 'failed' | 'access';

/** Ask the policy page to move focus when a save or an access check finishes. */
export type ToolPolicyFocus = {
  /** Move focus to the message reporting the outcome of a save. */
  status: () => void;
  /** Offer a status check when a save reply did not arrive. */
  action: () => void;
  /** Move focus to the access warning after permission is lost. */
  access: () => void;
};
