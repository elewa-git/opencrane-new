import type { authorityFence } from '@opencrane/authz';
import type { currentMembership } from '../membership/ownership/ownership.ts';

/** Distinguish ordinary silo access from permission to manage the silo. */
export type RequiredMemberPermission = 'member' | 'admin';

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
