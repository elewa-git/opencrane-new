import type { EventStore } from '@opencrane/event-store';
import { memberAuthorisation, type Binding, authorityFence } from '@opencrane/authz';
import { AuthorityApplying } from '../membership/paying-group.ts';
import { currentMembership } from '../membership/ownership/ownership.ts';

export class MemberAccessRefused extends Error {}

type AppliedMembershipFact = (eventId: string, eventType: string) => Promise<boolean>;

/** Deny access until the access system has applied ownership, role changes and removals. */
export async function activeMember(
  store: EventStore, binding: Binding, memberId: string,
  options: {
    requiredRole: 'member' | 'admin';
    fresh?: Awaited<ReturnType<typeof authorityFence>>;
    membership?: Awaited<ReturnType<typeof currentMembership>>;
  },
) {
  // Keep an existing write deadline when the caller has already started its access check.
  const historyDeadline = options.fresh?.deadline ?? performance.now() + 10_000;
  const membership = options.membership ?? await currentMembership(
    store, binding.silo, memberId, options.fresh, historyDeadline);
  // Preserve a saved refusal before position reads can fail.
  requireSavedRole(membership.role, options.requiredRole === 'admin');
  const subjects = [...membership.positions.keys()];
  const fresh = options.fresh ?? await authorityFence(store, performance.now(), subjects);
  for (const [subject, position] of membership.positions) {
    fresh.include(subject);
    if (await store.head(subject, fresh.deadline) !== position) {
      throw new Error('Authority changed');
    }
  }
  await requireMember(binding, memberId, options.requiredRole === 'admin', membership);
  await fresh();
}

/** Check the saved membership and current permission for a read. */
export async function readActiveMember(store: EventStore, binding: Binding, memberId: string,
  requiredRole: 'member' | 'admin' = 'member',
  applied?: AppliedMembershipFact,
) {
  const membership = await currentMembership(store, binding.silo, memberId,
    undefined, performance.now() + 10_000);
  requireSavedRole(membership.role, requiredRole === 'admin');
  await requireMember(binding, memberId, requiredRole === 'admin', membership, applied);
  return membership.role;
}

/** Require a saved role before checking permissions or accepting an admin. */
function requireSavedRole(role: string, admin: boolean) {
  if (!role) {
    throw new MemberAccessRefused('Active silo membership required');
  }
  if (admin && !['owner', 'admin'].includes(role)) {
    throw new MemberAccessRefused('Owner or Admin required');
  }
}

/** Confirm that the permission service has applied the relevant changes. */
async function requireMember(
  binding: Binding, memberId: string, admin: boolean,
  membership: Awaited<ReturnType<typeof currentMembership>>,
  applied?: AppliedMembershipFact,
) {
  const auth = memberAuthorisation(binding);
  const checkApplied: AppliedMembershipFact = applied ?? auth.applied.bind(auth);
  const relation = admin ? 'admin' : 'member';
  const permission = await auth.check(memberId, relation);
  if (permission.status === 'unavailable') {
    throw new Error('IAM unavailable');
  }
  if (!permission.allowed) {
    throw new MemberAccessRefused('Membership unavailable');
  }
  for (const row of membership.facts) {
    if (!await checkApplied(row.event.id, row.event.type)) {
      throw new AuthorityApplying('Membership is still being applied');
    }
  }
}
