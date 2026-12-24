/** @file Share the directory tabs, membership sources and notices across the People screens. */

import { sharedAssistantListSchema } from '@opencrane/protocol-agents-shared';
import { groupRowSchema } from '@opencrane/protocol-people-groups';
import type { CreateGroup } from './groups/requests/groups.types';
import { PresentationState } from '../../src/app/core/presentation.types';

/** Track a member or group read, including missing records and lost access. */
export const ScreenState = {
  /** Wait for the first read before showing private details. */
  Loading: 'loading',
  /** The service supplied a checked record. */
  Ready: PresentationState.Ready,
  /** Offer another read after a temporary failure. */
  Failed: PresentationState.Failed,
  /** Clear details when the selected record is missing. */
  Missing: 'missing',
  /** Remove protected results when the session or permission changes. */
  Access: 'access',
} as const;

/** Select the current outcome for a directory detail page. */
export type ScreenState = typeof ScreenState[keyof typeof ScreenState];

/**
 * Keep the original identifiers and name on a retry. A saved request
 * only needs a status read, even if its result cannot be shown yet.
 */
export type PendingCreate = CreateGroup & {
  /** Prevent the directory from repeating a recorded command. */
  receiptSeen: boolean
};

/** Keep a failed refresh separate from the initial read in the group list. */
export const LoadState = {
  /** Wait for the first checked list. */
  Loading: ScreenState.Loading,
  /** Allow a change against the current list. */
  Ready: ScreenState.Ready,
  /** Display the retry action if the latest read failed. */
  Failed: ScreenState.Failed,
  /** Keep the previous rows on screen during a refresh. */
  Retrying: 'retrying',
  /** Withdraw private rows when the account loses access. */
  Access: ScreenState.Access,
} as const;

/** Identify the list state independently of a pending command. */
export type LoadState = typeof LoadState[keyof typeof LoadState];

/** Choose the directory view for members, groups or invitations. */
export const Tab = {
  /** Search the organisation for a person. */
  Members: 'members',
  /** Review the groups in this organisation. */
  Groups: 'groups',
  /** Recover a pending invitation without sending it again. */
  Invitations: 'invitations',
} as const;

/** Identify the tab selected for this directory visit. */
export type Tab = typeof Tab[keyof typeof Tab];

/** Show which service controls a group's membership. */
export const MembershipSource = groupRowSchema.shape.membershipSource.enum;

/** Distinguish use of a resource from permission to act for a group. */
export const GrantRelation = groupRowSchema.shape.access.shape.grants.element.shape.relation.enum;

const assistantGrants = sharedAssistantListSchema.shape.rows.element.shape.grants.unwrap();
const resources = assistantGrants.element.shape.resourceType.enum;

/** Translate recognised resource types while retaining older grants in access reviews. */
export const GrantResource = {
  /** A group may use a model offered by a provider. */
  Model: resources.model,
  /** A tool server appears as an integration in the directory. */
  ToolServer: resources.mcp_server,
  /** An assistant may act for the group named on the grant. */
  Assistant: 'assistant',
} as const;

/** Keep status messages consistent across the lists and invitation drawer. */
export const PeopleNotice = {
  /** Check the current account's directory access. */
  Checking: PresentationState.Checking,
  /** Explain why results disappeared when access ended. */
  AccessChanged: PresentationState.AccessChanged,
  /** Offer a retry after a temporary read failure. */
  Failed: PresentationState.Failed,
  /** Explain an empty group or unavailable invitation list. */
  NotConfigured: PresentationState.NotConfigured,
  /** Offer a status read for an invitation without a confirmed result. */
  Unconfirmed: PresentationState.Unknown,
  /** Give the account time to receive access. */
  Waiting: PresentationState.Waiting,
  /** Explain why Server did not issue a link. */
  Refused: PresentationState.Refused,
  /** Show a saved change that still needs directory or permission updates. */
  Applying: PresentationState.Applying,
  /** Both checks confirm the change. */
  Confirmed: PresentationState.Confirmed,
  /** The member or group is no longer available. */
  Removed: PresentationState.Removed,
} as const;

/** The directory reports list reads and changes, with no invitation waiting state. */
export type DirectoryNotice = Exclude<
  typeof PeopleNotice[keyof typeof PeopleNotice], typeof PeopleNotice.Waiting
>;

/** Tell viewers why their previously visible details were removed. */
export const accessChangedMessage = 'Your access changed';

/** Preserve an unresolved command when no result is on record yet. */
export const noGroupRecord = 'No record of this change yet. It may still arrive.';

/** Show the list read in progress before the directory can offer commands. */
export const loadingGroups = 'Loading groups…';

/** Use the same retry message for a failed group list and a failed detail read. */
export const groupsUnavailable = 'Groups are unavailable right now';

/** Describe a directory row or candidate with no other group. */
export const noGroupsLabel = 'No groups';
