/** @file Check current group membership and permissions before charging work to the group. */

import {
  TeamMembershipEvent,
  changesTeamMembership,
  teamCreated,
} from '@opencrane/events-people-membership';
import { MemberEvent } from '@opencrane/events-people-membership/records';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { memberAuthorisation } from '@opencrane/authz/members';
import type { Binding } from '@opencrane/authz/client';
import { history } from '@opencrane/event-store/event-history';
import { data } from '@opencrane/events-envelope/fields';

/** Refuse a group operation when the person is no longer a member of the silo. */
export const activeSiloMembershipRequiredMessage = 'Active silo membership required';

/** Reject a group operation that lacks the required membership or spending authority. */
export class PayingGroupRefused extends Error
{
}

/** Ask callers to wait until the permission service has applied a saved change. */
export class AuthorityApplying extends Error
{
}

/** Include changes that decide whether the payer is an active member. */
function isMemberState(row: StoredEvent) {
  const memberStateTypes = [
    'silo.owner_bootstrapped', 'member.joined', 'member.role_changed', 'member.removed',
  ];
  return memberStateTypes.includes(row.event.type);
}
/** Find the original group record before checking who can use it. */
function isCreated(row: StoredEvent) {
  return row.event.type === teamCreated;
}
/** Exclude invitations because they do not grant access. */
function needsReceipt(row: StoredEvent) {
  return row.event.type !== 'member.invited';
}
/** Read both histories within the caller’s deadline. */
async function readMembership(store: EventStore, silo: string, requesterId: string,
  groupId: string, deadline: number) {
  const groupRead = history(store, `team-${groupId}`, silo, deadline);
  const memberRead = history(store, `member-${requesterId}`, silo, deadline);
  const [groupRows, memberRows] = await Promise.all([groupRead, memberRead]);
  return { groupRows, memberRows };
}
/** Require current membership in both the silo and the selected group. */
function requireMembership(groupRows: StoredEvent[], memberRows: StoredEvent[],
  requesterId: string, groupId: string)
{
  const live = memberRows.findLast(isMemberState);
  if (!live || live.event.type === MemberEvent.Removed) {
    throw new PayingGroupRefused(activeSiloMembershipRequiredMessage);
  }
  const created = groupRows.find(isCreated);
  /** Select changes concerning this member of the paying group. */
  function matchesMembership(row: StoredEvent)
  {
    const membershipEvent = changesTeamMembership(row.event.type);
    return membershipEvent && data(row.event)['memberId'] === requesterId;
  }
  const membership = groupRows.findLast(matchesMembership);
  if (!created || data(created.event)['teamId'] !== groupId ||
      membership?.event.type !== TeamMembershipEvent.Added) {
    throw new PayingGroupRefused('Paying group unavailable or spending permission refused');
  }
}
/** Wait for membership and group changes to reach the permission service. */
async function requireApplied(binding: Binding, silo: string, requesterId: string,
  groupId: string, groupReceipts: StoredEvent[], memberRows: StoredEvent[],
  applied?: (eventId: string) => Promise<boolean>) {
  if (binding.silo !== silo) throw new PayingGroupRefused('Wrong silo');
  const auth = memberAuthorisation(binding);
  const checkApplied = applied ?? auth.applied.bind(auth);
  const memberReceipts = memberRows.filter(needsReceipt);
  const receiptRows = [...groupReceipts, ...memberReceipts];
  for (const row of receiptRows) {
    if (!await checkApplied(row.event.id)) {
      throw new AuthorityApplying('Group membership is still being applied; try again shortly');
    }
  }
  const memberPermission = await auth.check(requesterId, 'member');
  const groupPermission = await auth.team(requesterId, groupId);
  if (memberPermission.status === 'unavailable') throw memberPermission.error;
  if (groupPermission.status === 'unavailable') throw groupPermission.error;
  if (!memberPermission.allowed || !groupPermission.allowed) {
    throw new PayingGroupRefused('Paying group unavailable or spending permission refused');
  }
}

/** Check this person’s access while unrelated changes are being applied. */
export async function groupMembership(store: EventStore, silo: string, requesterId: string,
  groupId: string, binding: Binding, deadline = Infinity,
  applied?: (eventId: string) => Promise<boolean>) {
  const { groupRows, memberRows } = await readMembership(
    store, silo, requesterId, groupId, deadline);
  requireMembership(groupRows, memberRows, requesterId, groupId);
  /** Include group creation and changes concerning the requester. */
  function concernsRequester(row: StoredEvent) {
    return row.event.type === teamCreated || data(row.event)['memberId'] === requesterId;
  }
  // Check this requester while the access system applies other members' changes.
  const groupReceipts = groupRows.filter(concernsRequester);
  await requireApplied(binding, silo, requesterId, groupId, groupReceipts, memberRows, applied);
}

/** Require active silo and group membership before allowing shared spending. */
export async function payingGroupAuthority(store: EventStore, silo: string,
  requesterId: string, groupId: string, binding?: Binding, callerDeadline = Infinity) {
  const started = store.clock.now();
  const deadline = Math.min(started + 2000, callerDeadline);
  const { groupRows, memberRows } = await readMembership(
    store, silo, requesterId, groupId, deadline);
  requireMembership(groupRows, memberRows, requesterId, groupId);
  if (binding) {
    // Wait for every group change to reach the access system before spending or sharing the desktop.
    await requireApplied(binding, silo, requesterId, groupId, groupRows, memberRows);
  }
  /** Check both positions and the original deadline before spending. */
  async function fresh() {
    // Compare against the histories we authorised, so a concurrent removal fails closed.
    const groupHead = await store.head(`team-${groupId}`, deadline);
    const memberHead = await store.head(`member-${requesterId}`, deadline);
    const expired = store.clock.now() >= deadline;
    if (groupHead !== groupRows.at(-1)?.sequence || memberHead !== memberRows.at(-1)?.sequence ||
        expired) {
      throw new PayingGroupRefused('Paying group authority changed; try again');
    }
  }
  return fresh;
}
