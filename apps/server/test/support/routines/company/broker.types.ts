/** @file Describe one saved company connection and optional changes to its approval evidence. */

import type {
  ApprovalActor,
  ApprovalField,
  ApprovalState,
  CompanyTool,
  CompanyToolMode,
} from './examples.ts';

/** Use the same identity for the owner, company selection and occurrence throughout setup. */
export type BrokerOccurrence = {
  /** Select the original owner of the routine. */
  userId: string;
  /** Identify the registered tool server. */
  serverId: string;
  /** Link the saved profile to the account selected by the owner. */
  profileId: string;
  /** Identify the routine whose tool use was approved. */
  routineId: string;
  /** Keep the request bound to its scheduled occurrence. */
  occurrenceId: string;
};

/** Keep the default request valid while testing one refusal or recovery condition. */
export type FixtureOptions = {
  /** Omit the recorded account when the owner has yet to select one. */
  ready?: boolean;
  /** Pick a tool from the test catalogue. */
  toolName?: typeof CompanyTool[keyof typeof CompanyTool];
  /** Record a policy change before attempting the call. */
  toolMode?: typeof CompanyToolMode[keyof typeof CompanyToolMode];
  /** Refresh the catalogue without changing its reviewed content. */
  unchangedCatalogue?: boolean;
  /** Set the scopes verified by the provider. */
  accountScopes?: string[];
  /** Limit the scopes recorded when this routine was approved. */
  frozenScopes?: string[];
  /** Remove the mapping between the write tool and its required scope. */
  missingToolMapping?: boolean;
  /** Leave the release without any supporting approval request. */
  missingApproval?: boolean;
  /** Alter one of the owner's approved fields. */
  changedApproval?: typeof ApprovalField[keyof typeof ApprovalField];
  /** Leave the approval without exactly one authorised use. */
  approvalState?: typeof ApprovalState[keyof typeof ApprovalState];
  /** Omit information about the effect of the requested action. */
  missingFields?: boolean;
  /** Save an Allow decision that did not consume the owner's approval. */
  wrongDecision?: boolean;
  /** Apply a decision from someone other than the original owner. */
  decisionActor?: typeof ApprovalActor[keyof typeof ApprovalActor];
  /** Match the request to the receipt used to prove successful completion. */
  successRequestId?: string;
};
