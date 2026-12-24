/** @file Share the directory tabs, membership sources and notices across the People screens. */

import { sharedStateKindSchema } from '@opencrane/protocol';
import { groupRowSchema } from '@opencrane/protocol-people-groups';

/** Track a member or group read, including missing records and lost access. */
export const ScreenState = {
  /** Wait for the first read before showing private details. */
  Loading: 'loading',
  /** The service supplied a checked record. */
  Ready: 'ready',
  /** Offer another read after a temporary failure. */
  Failed: 'failed',
  /** Clear details when the selected record is missing. */
  Missing: 'missing',
  /** Remove protected results when the session or permission changes. */
  Access: 'access',
} as const;

/** Select the current outcome for a directory detail page. */
export type ScreenState = typeof ScreenState[keyof typeof ScreenState];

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

/** Keep status messages consistent across the lists and invitation drawer. */
export const PeopleNotice = {
  /** Check the current account's directory access. */
  Checking: sharedStateKindSchema.enum.checking,
  /** Explain why results disappeared when access ended. */
  AccessChanged: sharedStateKindSchema.enum.access_changed,
  /** Offer a retry after a temporary read failure. */
  Failed: sharedStateKindSchema.enum.failed,
  /** Explain an empty group or unavailable invitation list. */
  NotConfigured: sharedStateKindSchema.enum.not_configured,
  /** Offer a status read for an invitation without a confirmed result. */
  Unconfirmed: sharedStateKindSchema.enum.unknown,
  /** Give the account time to receive access. */
  Waiting: 'waiting',
  /** Explain why Server did not issue a link. */
  Refused: 'refused',
} as const;

/** Describe a directory row or candidate with no other group. */
export const noGroupsLabel = 'No groups';
