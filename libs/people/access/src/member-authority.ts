/** @file Check a member’s saved role and current permissions before reading or writing. */
import { AuthorityFailure } from '@opencrane/authz/models/permission-status';
import { memberAuthorisation } from '@opencrane/authz/members';
import type { Binding } from '@opencrane/authz/client';
import { authorityFence } from '@opencrane/authz-checks/authority';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { memberRoleChangedDataSchema } from '@opencrane/events-people-membership';

import { AuthorityApplying } from './paying-group.ts';
import { currentMembership } from '@opencrane/people-ownership/state';
import { RequiredMemberPermission, unavailableMemberCheck } from './member-authority.types.ts';
import type { ActiveMemberOptions, AppliedMembershipFact, RecordedMembership } from './member-authority.types.ts';

/** Refuse access when either the saved role or the current permission is missing. */
export class MemberAccessRefused extends Error
{
}

/** Let group commands recognise a membership refusal by the same error constructor. */
export { MemberAccessRefused as GroupRefused };

/** Read role names from the format used to save changes. */
const recordedRole = memberRoleChangedDataSchema.shape.newRole.enum;

/** Require one of these roles before asking OpenFGA for admin permission. */
const administrativeRoles: readonly string[] = [recordedRole.owner, recordedRole.admin];

/** Deny access until the access system has applied ownership, role changes and removals. */
export async function activeMember(
  store: Parameters<typeof authorityFence>[0], binding: Binding, memberId: string,
  options: ActiveMemberOptions,
)
{
  // Keep an existing write deadline when the caller has already started its access check.
  const historyDeadline = options.fresh?.deadline ?? performance.now() + 10_000;
  const membership = options.membership ?? await currentMembership(
    store, binding.silo, memberId, options.fresh, historyDeadline);
  // Preserve a saved refusal before position reads can fail.
  requireSavedRole(membership.role, options.requiredRole === RequiredMemberPermission.Admin);
  const subjects = [...membership.positions.keys()];
  const fresh = options.fresh ?? await authorityFence(store, performance.now(), subjects);
  for (const [subject, position] of membership.positions)
  {
    fresh.include(subject);
    if (await store.head(subject, fresh.deadline) !== position)
    {
      throw new Error(AuthorityFailure.Changed);
    }
  }
  await requireMember(binding, memberId,
    options.requiredRole === RequiredMemberPermission.Admin, membership);
  await fresh();
}

/** Check the saved membership and current permission for a read. */
export async function readActiveMember(
  store: Pick<EventStore, 'readStream'>, binding: Binding, memberId: string,
  requiredRole: RequiredMemberPermission = RequiredMemberPermission.Member,
  applied?: AppliedMembershipFact,
)
{
  const membership = await currentMembership(store, binding.silo, memberId,
    undefined, performance.now() + 10_000);
  requireSavedRole(membership.role, requiredRole === RequiredMemberPermission.Admin);
  await requireMember(binding, memberId,
    requiredRole === RequiredMemberPermission.Admin, membership, applied);
  return membership.role;
}

/** Require a saved role before checking permissions or accepting an admin. */
function requireSavedRole(role: string, admin: boolean)
{
  if (!role)
  {
    throw new MemberAccessRefused('Active silo membership required');
  }
  if (admin && !administrativeRoles.includes(role))
  {
    throw new MemberAccessRefused('Owner or Admin required');
  }
}

/** Confirm that the permission service has applied the relevant changes. */
async function requireMember(
  binding: Binding, memberId: string, admin: boolean,
  membership: RecordedMembership,
  applied?: AppliedMembershipFact,
)
{
  const auth = memberAuthorisation(binding);
  const checkApplied: AppliedMembershipFact = applied ?? auth.applied.bind(auth);
  const relation = admin ? RequiredMemberPermission.Admin : RequiredMemberPermission.Member;
  const permission = await auth.check(memberId, relation);
  if (permission.status === unavailableMemberCheck)
  {
    throw new Error('IAM unavailable');
  }
  if (!permission.allowed)
  {
    throw new MemberAccessRefused('Membership unavailable');
  }
  for (const row of membership.facts)
  {
    if (!await checkApplied(row.event.id, row.event.type))
    {
      throw new AuthorityApplying('Membership is still being applied');
    }
  }
}
