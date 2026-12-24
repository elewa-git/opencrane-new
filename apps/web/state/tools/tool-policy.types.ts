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
  name: string;
  reviewDigest: string;
};

/** Confirm the account choice when reviewing a connection. */
export interface AccountReviewChoice {
  accountMode: 'none' | 'personal';
  identityTool?: string;
}

/** Distinguish a pending save from one whose outcome is still uncertain. */
export type ToolPolicyState = 'loading' | 'ready' | 'saving' | 'checking' | 'conflict'
  | 'unknown' | 'failed' | 'access';

/** Ask the policy page to move focus when a save or an access check finishes. */
export type ToolPolicyFocus = {
  status: () => void;
  action: () => void;
  access: () => void;
};
