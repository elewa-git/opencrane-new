/** @file Summarise joining and ownership changes for repeated admission checks. */
import type { StoredEvent } from '@opencrane/event-store/contract';
import type { SummaryKind } from '@opencrane/event-store-reads-summary';
import { MemberEvent } from '@opencrane/events-people-membership/records';
import {
  OwnershipEventType,
  ownershipSeededSchema,
  ownershipSteppedDownSchema,
  ownershipTransferredSchema,
} from '@opencrane/events-people-ownership';

import { isConfirmation, isMemberState } from './member-role.logic.ts';
import type { Admission } from './models/admission.model.ts';
import type { OwnershipChanges } from './models/ownership-changes.model.ts';

/** Keep the latest admission separately because later role changes omit sign-in details. */
function saveAdmission(state: Admission, row: StoredEvent)
{
  if (!isMemberState(row))
    return;
  if (row.event.type === MemberEvent.Joined || row.event.type === MemberEvent.OwnerBootstrapped) {
    state.joined = row;
  }
  if (isConfirmation(row))
    state.confirmations.push(row);
  state.latest = row;
}

/** Index appointments once per silo so one person never has to replay other appointments. */
function saveOwnership(state: OwnershipChanges, row: StoredEvent)
{
  const event = row.event;
  if (event.type === OwnershipEventType.Seeded) {
    ownershipSeededSchema.parse(event.data);
    state.seed = row;
    return;
  }
  const change = event.type === OwnershipEventType.Transferred
    ? ownershipTransferredSchema.parse(event.data) : ownershipSteppedDownSchema.parse(event.data);
  const rows = state.byMember.get(change.memberId) ?? [];
  rows.push(row);
  state.byMember.set(change.memberId, rows);
  state.size += 1;
}

/** Start a member without an admission or a confirmed appointment. */
function emptyAdmission(): Admission
{
  return { confirmations: [] };
}

/** Start the ownership index before its first seed. */
function emptyOwnership(): OwnershipChanges
{
  return { byMember: new Map<string, StoredEvent[]>(), size: 0 };
}

/** Count confirmations separately from the two fixed member records. */
function confirmationCount(state: Admission)
{
  return state.confirmations.length;
}

/** Limit all cached appointments together, including former owners. */
function changeCount(state: OwnershipChanges)
{
  return state.size;
}

/** Cache how each member joined and their latest role. */
export const admissions: SummaryKind<Admission> = {
  name: 'member-admission', keep: 256, empty: emptyAdmission, add: saveAdmission,
  budget: { limit: 8192, size: confirmationCount },
};
/** Cache the ownership changes of each silo. */
export const appointments: SummaryKind<OwnershipChanges> = {
  name: 'member-appointments', keep: 8, empty: emptyOwnership, add: saveOwnership,
  budget: { limit: 16384, size: changeCount },
};

/** Copy the confirmation list before the next read can add another appointment. */
export function copyAdmission(state: Admission)
{
  return { ...state, confirmations: [...state.confirmations] };
}
