/** @file Combine one member's recorded role with appointments, confirmations and step-downs. */
import { memberStateTypes } from '@opencrane/authz-checks/member-state-types';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { data } from '@opencrane/events-envelope/fields';
import { MemberRole } from '@opencrane/events-people-membership';
import { legacyMemberRole, noMembership } from '@opencrane/events-people-membership/records';
import {
  OwnershipEventType,
  ownershipConfirmedSchema,
  ownershipSeededSchema,
  ownershipTransferredSchema,
} from '@opencrane/events-people-ownership';

/** Order records from different streams by their saved position. */
export function byPosition(left: StoredEvent, right: StoredEvent)
{
  return left.sequence - right.sequence;
}

/** Keep appointments awaiting confirmation out of the active owner set. */
export function recordAppointment(transfer: ReturnType<typeof ownershipTransferredSchema.parse>,
  appointmentId: string, owners: Set<string>, pending: Map<string, string>)
{
  if (transfer.awaitingConfirmation) {
    pending.set(appointmentId, transfer.memberId);
  } else {
    owners.add(transfer.memberId);
  }
}

/** Require the exact pending appointment on the appointed member’s own stream. */
export function confirmOwner(event: StoredEvent['event'], pending: Map<string, string>,
  owners: Set<string>)
{
  const confirmed = ownershipConfirmedSchema.parse(event.data);
  if (event.subject !== `member-${confirmed.memberId}`
    || pending.get(confirmed.appointmentId) !== confirmed.memberId) {
    throw new Error('Confirmation requires a saved appointment');
  }
  pending.delete(confirmed.appointmentId);
  owners.add(confirmed.memberId);
}

/** Select a membership change that can affect the recorded role. */
export function isMemberState(row: StoredEvent)
{
  return memberStateTypes.includes(row.event.type);
}
/** Include the initial list and changes concerning this member. */
function relevantOwnership(row: StoredEvent, memberId: string)
{
  if (row.event.type === OwnershipEventType.Seeded) {
    return true;
  }
  return data(row.event)['memberId'] === memberId;
}
/** Keep confirmed ownership consistent with the current membership. */
function roleWithOwnership(state: StoredEvent | undefined, changes: StoredEvent[],
  owners: Set<string>, memberId: string)
{
  const memberRole = state ? legacyMemberRole(state.event) : undefined;
  if (owners.has(memberId)) {
    if (!memberRole) {
      throw new Error('Confirmed owner must remain an active member');
    }
    return MemberRole.Owner;
  }
  const lastChange = changes.at(-1);
  if (lastChange?.event.type === OwnershipEventType.SteppedDown &&
      (!state || lastChange.sequence > state.sequence)) {
    return MemberRole.Admin;
  }
  if (changes.length && memberRole === MemberRole.Owner) {
    return MemberRole.Admin;
  }
  return memberRole ?? noMembership;
}

/** Apply the same appointment and step-down rules to full and incremental reads. */
export function membershipRole(latest: StoredEvent | undefined, ownership: StoredEvent[],
  confirmations: StoredEvent[], memberId: string)
{
  /** Select the initial owners and later changes that concern this member. */
  function concernsMember(row: StoredEvent)
  {
    return relevantOwnership(row, memberId);
  }
  /** Check whether an appointment made this member an owner. One awaiting confirmation does not. */
  function grantsOwnership(row: StoredEvent)
  {
    if (row.event.type !== OwnershipEventType.Transferred)
      return concernsMember(row);
    const transfer = ownershipTransferredSchema.parse(row.event.data);
    return !transfer.awaitingConfirmation && concernsMember(row);
  }
  const relevant = ownership.filter(concernsMember);
  const owners = memberOwnership(relevant, confirmations, memberId);
  const ownershipFacts = ownership.filter(grantsOwnership);
  const role = roleWithOwnership(latest, ownershipFacts, owners, memberId);
  return { role, ownershipFacts };
}

/** Select confirmation events from the member stream. */
export function isConfirmation(row: StoredEvent)
{
  return row.event.type === OwnershipEventType.Confirmed;
}

/** Combine the member’s appointments and confirmations in log order. */
function memberOwnership(rows: StoredEvent[], confirmations: StoredEvent[], memberId: string)
{
  const ordered = [...rows, ...confirmations];
  ordered.sort(byPosition);
  const owners = new Set<string>();
  const pending = new Map<string, string>();
  for (const row of ordered) {
    const event = row.event;
    if (event.type === OwnershipEventType.Seeded) {
      const seed = ownershipSeededSchema.parse(event.data);
      if (seed.ownerIds.includes(memberId))
        owners.add(memberId);
    } else if (event.type === OwnershipEventType.Transferred) {
      const transfer = ownershipTransferredSchema.parse(event.data);
      recordAppointment(transfer, event.id, owners, pending);
    } else if (event.type === OwnershipEventType.Confirmed) {
      confirmOwner(event, pending, owners);
    } else if (event.type === OwnershipEventType.SteppedDown) {
      owners.delete(memberId);
    }
  }
  return owners;
}
