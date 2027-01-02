/** @file Describe the edits and save progress Web keeps while a member reviews tool access. */

import { toolPolicySchema } from '@opencrane/protocol-tools-policy';
import type { ToolPolicy } from '@opencrane/protocol-tools-policy/types';

import { PresentationState } from '../../../src/app/core/presentation.types';

/** Choose a connection type from the modes the server accepts for a policy. */
export const ToolAccount = toolPolicySchema.shape.accountMode.unwrap().enum;

/** Keep the saved mode and revision with the tool shown on the policy page. */
export type PolicyTool = ToolPolicy['tools'][number];

/** Use the modes accepted by the checked policy reply. */
export type ToolPolicyMode = PolicyTool['mode'];

/** Keep a local edit only while the tool revision still matches. */
export type ToolChoice = {
  /** Apply the rule the administrator chose for this tool. */
  mode: ToolPolicyMode;
  /** Discard a local choice if the saved tool has changed since the edit. */
  revision: PolicyTool['revision'];
};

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
  accountMode: typeof ToolAccount.none | typeof ToolAccount.personal;
  /** Name the free, read-only tool that confirms which account a member connected. */
  identityTool?: string;
}

/**
 * Distinguish a pending save from one whose outcome is uncertain.
 * Only a ready policy accepts an edit.
 */
export const ToolPolicyState = {
  /** Wait for the server to return the current policy. */
  Loading: 'loading',
  /** Show the current rules and allow changes when the audience is ready. */
  Ready: PresentationState.Ready,
  /** Keep the proposed modes visible while submitting the change. */
  Saving: 'saving',
  /** Look up the original command before offering another save. */
  Checking: PresentationState.Checking,
  /** Ask the administrator to review a newer policy revision. */
  Conflict: 'conflict',
  /** Keep the original command when its effect cannot yet be confirmed. */
  Unknown: PresentationState.Unknown,
  /** Offer another read when no usable result is available. */
  Failed: PresentationState.Failed,
  /** Clear private policy data when a read or save is refused. */
  Access: 'access',
} as const;

/** Limit a policy editor to one stage of its current read or save. */
export type ToolPolicyState = typeof ToolPolicyState[keyof typeof ToolPolicyState];

/** Ask the policy page to move focus when a save or an access check finishes. */
export type ToolPolicyFocus = {
  /** Move focus to the message reporting the outcome of a save. */
  status: () => void;
  /** Offer a status check when a save reply did not arrive. */
  action: () => void;
  /** Move focus to the access warning after permission is lost. */
  access: () => void;
};
