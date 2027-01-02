/** @file Name the permissions and carried evidence used when checking a member or paying group. */
import type { Binding } from '@opencrane/authz/client';
import type { authorityFence } from '@opencrane/authz-checks/authority';
import type { memberAuthorisation } from '@opencrane/authz/members';

import type { currentMembership } from '@opencrane/people-ownership/state';

/** Keep the permission names and response status in step with Authz. */
type MemberCheck = ReturnType<typeof memberAuthorisation>['check'];

/**
 * Send these exact relation names to OpenFGA through Authz.
 * An owner can meet the admin requirement without a separate owner check.
 */
export const RequiredMemberPermission = {
  /** Require active membership before using the silo. */
  Member: 'member',
  /** Require administrative access before managing the silo. */
  Admin: 'admin',
} as const satisfies Record<string, Parameters<MemberCheck>[1]>;

/** Limit the caller to the two permissions that People checks for a member. */
export type RequiredMemberPermission =
  typeof RequiredMemberPermission[keyof typeof RequiredMemberPermission];

/** Treat a failed permission service as an outage instead of refusing a member. */
export const unavailableMemberCheck =
  'unavailable' as const satisfies Awaited<ReturnType<MemberCheck>>['status'];

/** Keep the saved role, stream positions and membership changes together. */
export type RecordedMembership = Awaited<ReturnType<typeof currentMembership>>;

/** Report whether the permission service has applied one saved change. */
export type AppliedMembershipFact = (eventId: string, eventType: string) => Promise<boolean>;

/** Carry the caller's existing deadline and membership evidence into a write check. */
export interface ActiveMemberOptions
{
  /** Require this permission as well as the matching saved role. */
  requiredRole: RequiredMemberPermission;
  /** Reuse the original access check so no extra time is granted. */
  fresh?: Awaited<ReturnType<typeof authorityFence>>;
  /** Recheck these saved stream positions if the caller already read the membership. */
  membership?: RecordedMembership;
}

/** Keep the caller's time limit when confirming every change to a paying group. */
export interface PayingGroupAuthorityOptions
{
  /** Check OpenFGA as well as saved membership when the caller supplies a binding. */
  binding?: Binding | undefined;
  /** Never let a group check extend the caller's earlier deadline. */
  deadline?: number | undefined;
}

/** Check a particular member while unrelated group changes are still being applied. */
export interface GroupMembershipOptions extends PayingGroupAuthorityOptions
{
  /** Require the permission service for this silo. */
  binding: Binding;
  /** Reuse the caller's check for a saved permission change when available. */
  applied?: ((eventId: string) => Promise<boolean>) | undefined;
}
