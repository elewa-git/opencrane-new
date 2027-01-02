/** @file Match a removal request to its saved receipt or to a current review of access. */
import type { StoredEvent } from '@opencrane/event-store/contract';
import { PrincipalKind } from '@opencrane/events-envelope';
import { MemberRole, memberRemovedDataSchema } from '@opencrane/events-people-membership';
import { MemberEvent, MemberRefusal } from '@opencrane/events-people-membership/records';
import { type memberInventory, reviewedRevision } from '@opencrane/people-inventory';
import {
  MemberChangeResult, memberRemovalReceiptSchema,
} from '@opencrane/protocol-people-members';
import type { MemberRemovalCommand } from '@opencrane/protocol-people-removal/types';

/** Explain why this review or command cannot authorise a removal. */
export const RemovalRefusal = {
  /** A different request already used this command ID. */
  CommandIdReused: 'command_id_reused',
  /** Only an active member can be removed. */
  ActiveTargetRequired: 'active_target_required',
  /** The review omitted a resource or left shared work without another owner. */
  IncompleteReview: 'incomplete_review',
  /** Access changed after the administrator reviewed it. */
  StaleReview: 'stale_review',
} as const;

/** Refuse a removal that no longer fits the member or review. Return the reason in the message. */
export class RemovalConflict extends Error
{
}

/** Return the saved removal and the review on which it was based. */
export function removalReceipt(row: StoredEvent)
{
  const data = memberRemovedDataSchema.parse(row.event.data);
  return {
    status: MemberChangeResult.Recorded, commandId: row.event.commandId,
    changeId: row.event.id, type: row.event.type, sequence: row.sequence,
    recordedAt: row.event.time, removedAt: row.event.time, memberId: data.memberId,
    reviewRevision: data.reviewRevision, access: memberRemovalReceiptSchema.shape.access.value,
  } as const;
}

/** Recover a retry only for the same actor, review and expected position. */
export function previousRemoval(rows: StoredEvent[], actor: string, input: MemberRemovalCommand)
{
  /** Identify the saved change requested by the caller. */
  function matches(row: StoredEvent)
  {
    return row.event.commandId === input.commandId;
  }
  const index = rows.findIndex(matches);
  const row = rows[index];
  if (!row)
    return undefined;
  if (row.event.type !== MemberEvent.Removed)
    throw new RemovalConflict(RemovalRefusal.CommandIdReused);
  const data = memberRemovedDataSchema.parse(row.event.data);
  if (row.event.principal?.kind !== PrincipalKind.Human || row.event.principal.id !== actor
    || data.removedBy !== actor || data.reviewRevision !== input.reviewRevision
    || (rows[index - 1]?.sequence ?? 0) !== input.expectedSequence) {
    throw new RemovalConflict(RemovalRefusal.CommandIdReused);
  }
  return removalReceipt(row);
}

/** Refuse to remove an owner, an inactive member or someone whose membership has changed. */
export function requireRemovalTarget(role: string, rows: StoredEvent[], input: MemberRemovalCommand)
{
  if (role === MemberRole.Owner)
    throw new RemovalConflict(MemberRefusal.OwnershipStreamRequired);
  if (!role)
    throw new RemovalConflict(RemovalRefusal.ActiveTargetRequired);
  if ((rows.at(-1)?.sequence ?? 0) !== input.expectedSequence)
    throw new RemovalConflict(MemberRefusal.ConcurrentChange);
}

/** Match the whole review, including the ownership position seen by the administrator. */
export function requireRemovalReview(inventory: Awaited<ReturnType<typeof memberInventory>>,
  ownership: StoredEvent[], input: MemberRemovalCommand)
{
  if (!inventory.complete || inventory.ownedSharedWork.length)
    throw new RemovalConflict(RemovalRefusal.IncompleteReview);
  const ownershipSequence = ownership.at(-1)?.sequence ?? 0;
  const revision = reviewedRevision(inventory.reviewRevision, input.expectedSequence,
    ownershipSequence);
  if (revision !== input.reviewRevision)
    throw new RemovalConflict(RemovalRefusal.StaleReview);
}
