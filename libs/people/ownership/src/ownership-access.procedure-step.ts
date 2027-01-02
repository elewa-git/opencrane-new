/** @file Confirm that a person may change ownership or follow a change in progress. */
import { OwnershipEventType } from '@opencrane/events-people-ownership';
import { memberAuthorisation } from '@opencrane/authz/members';
import type { Binding } from '@opencrane/authz/client';
import type { ownershipWriteAccess } from '@opencrane/authz-checks/authority';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { MemberRole } from '@opencrane/events-people-membership';
import { PermissionStatus } from '@opencrane/authz/models/permission-status';
import { currentMembership } from './ownership.ts';

/**
 * Refuse someone who may not make or follow this ownership change. The message is the reason code.
 */
export class OwnershipRefused extends Error {}

type FreshAuthority = Awaited<ReturnType<typeof ownershipWriteAccess>>;
/** Require a saved owner or admin role and its applied permissions. */
export async function ownershipAccess(store: EventStore, binding: Binding, memberId: string,
  fresh?: FreshAuthority)
{
  const membership = await readableMembership(store, binding, memberId, fresh);
  await checkReceipts(binding, memberId, membership.facts, MemberRole.Admin);
  return membership;
}
/** Let either party check progress after an owner steps down. */
export async function ownershipStatusAccess(store: EventStore, binding: Binding, memberId: string,
  fresh?: FreshAuthority)
{
  const membership = await readableMembership(store, binding, memberId, fresh);
  // Skip step-down events when checking saved permissions, so either side can
  // still read status after a step-down. Adding an owner still needs OpenFGA's
  // permission record.
  const facts = membership.facts.filter(isStatusAuthority);
  await checkReceipts(binding, memberId, facts, MemberRole.Admin);
  return membership;
}
/** Recognise the two roles that may change ownership. */
function isAdministrator(role: string): boolean
{
  return role === MemberRole.Owner || role === MemberRole.Admin;
}
/** Check the saved role within the existing access deadline. */
async function readableMembership(store: EventStore, binding: Binding, memberId: string,
  fresh?: FreshAuthority)
{
  const membership = await currentMembership(store, binding.silo, memberId, fresh,
    fresh?.deadline ?? performance.now() + 10_000);
  if (!isAdministrator(membership.role)) {
    throw new OwnershipRefused('owner_or_admin_required');
  }
  return membership;
}
/** Keep appointment receipts mandatory when checking progress. */
function isStatusAuthority(row: StoredEvent)
{
  return row.event.type !== OwnershipEventType.SteppedDown;
}
/** Confirm the permission and the events on which it depends. */
export async function checkReceipts(binding: Binding, memberId: string, facts: StoredEvent[],
  relation: typeof MemberRole.Admin | typeof MemberRole.Member)
{
  const auth = memberAuthorisation(binding);
  const permission = await auth.check(memberId, relation);
  if (permission.status === PermissionStatus.Unavailable) {
    throw new Error('IAM unavailable');
  }
  if (!permission.allowed) {
    throw new OwnershipRefused('access_changed');
  }
  for (const row of facts) {
    if (!await auth.applied(row.event.id)) {
      throw new Error('IAM projection behind');
    }
  }
}
