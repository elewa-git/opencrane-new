/**
 * @file Remove a member after an administrator has reviewed what they have access to.
 *
 * A removal is refused when that review is incomplete or out of date. Cleanup of the member's
 * grants follows separately, and its progress is reported here.
 */
import type { z } from 'zod';

import { ownershipWriteAccess } from '@opencrane/authz-checks/authority';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { history } from '@opencrane/event-store/event-history';
import { serverEvent } from '@opencrane/event-store-commands/server-event';
import { AppendStatus } from '@opencrane/event-store-receipts';
import { PrincipalKind } from '@opencrane/events-envelope';
import { memberRemovedDataSchema } from '@opencrane/events-people-membership';
import {
  departureCleanupCompletedSchema, MemberEvent, MemberRefusal,
} from '@opencrane/events-people-membership/records';
import { activeMember, readActiveMember } from '@opencrane/people-access/member-authority';
import { RequiredMemberPermission } from '@opencrane/people-access/member-permissions';
import type { GroupOptions } from '@opencrane/people-groups/options';
import { memberInventory } from '@opencrane/people-inventory';
import { currentMembership } from '@opencrane/people-ownership/state';
import { memberRemovalCommandSchema } from '@opencrane/protocol-people-removal';

import { type Cleanup, CleanupState } from '../models/removal-cleanup.model.ts';
import {
  previousRemoval, RemovalConflict, removalReceipt, RemovalRefusal,
  requireRemovalReview, requireRemovalTarget,
} from './removal-review.logic.ts';
import { projectionProgress } from './roles.ts';

/** Allow enough time for the departure worker's retries in the handler queue. */
const cleanupApplyingMs = 15 * 60_000;
/** Bound the time spent waiting for a cleanup record. */
const cleanupReadMs = 2_000;
/** Treat an audit log beyond this limit as incomplete. */
const maximumAuditEvents = 10_000;
/** Bound each read of membership and access before a write or after an append. */
const membershipReadMs = 10_000;

/** Check that the reviewed access is still current before removing the member. */
export async function removalCommand(options: GroupOptions, actor: string,
  memberId: string, raw: z.core.util.JSONType | undefined)
{
  const input = memberRemovalCommandSchema.parse(raw);
  const { store, binding, silo } = options;
  await readActiveMember(store, binding, actor, RequiredMemberPermission.Admin);
  const deadline = performance.now() + membershipReadMs;
  const subject = `member-${memberId}`;
  const rows = await history(store, subject, silo, deadline);
  const saved = previousRemoval(rows, actor, input);
  if (saved)
    return saved;
  const target = await currentMembership(store, silo, memberId, undefined, deadline);
  requireRemovalTarget(target.role, rows, input);
  const inventory = await memberInventory(options, memberId, deadline);
  requireRemovalReview(inventory, target.ownership, input);
  const membership = await currentMembership(store, silo, actor, undefined, deadline);
  const positions = new Map([...target.positions, ...membership.positions]);
  // Finish the inventory and histories before starting the short write access check.
  const fresh = await ownershipWriteAccess(store, positions);
  const requiredRole = RequiredMemberPermission.Admin;
  const authority = { requiredRole, fresh, membership } as const;
  await activeMember(store, binding, actor, authority);
  const data = { memberId, removedBy: actor, reviewRevision: input.reviewRevision };
  const principal = { kind: PrincipalKind.Human, id: actor } as const;
  const proposal = { commandId: input.commandId, subject, silo, type: MemberEvent.Removed,
    principal, data };
  const event = serverEvent(proposal);
  await fresh();
  // Check only the reviewed inventory inputs. Chat messages do not change these positions.
  await requireCurrentInventory(inventory, fresh.deadline);
  await fresh();
  const command = { event, expectedSequence: input.expectedSequence,
    deadline: fresh.deadline, historyChecked: true as const };
  const result = await store.append(command);
  if (result.status === AppendStatus.Unavailable)
    throw new Error('Removal append unavailable', { cause: result.cause });
  if (result.status === AppendStatus.Rejected)
    throw new Error('Removal append unavailable', { cause: result.reason });
  const updated = await history(store, subject, silo, performance.now() + membershipReadMs);
  const completed = previousRemoval(updated, actor, input);
  if (completed)
    return completed;
  throw new RemovalConflict(MemberRefusal.ConcurrentChange);
}
/** Recheck the review without reading pending chat history during the write. */
async function requireCurrentInventory(inventory: Awaited<ReturnType<typeof memberInventory>>,
  deadline: number)
{
  if (!await inventory.checkCurrent(deadline, false)) {
    throw new RemovalConflict(RemovalRefusal.StaleReview);
  }
}

/** Report revocation and cleanup separately after checking the administrator. */
export async function removalStatus(options: GroupOptions, actor: string,
  memberId: string, commandId: string, now = new Date())
{
  const rows = await history(options.store, `member-${memberId}`, options.silo,
    performance.now() + membershipReadMs);
  /** Identify the saved change requested by the caller. */
  function matches(row: StoredEvent)
  {
    return row.event.type === MemberEvent.Removed && row.event.commandId === commandId;
  }
  const row = rows.find(matches);
  if (!row)
    return undefined;
  const cleanup = await cleanupStatus(options, memberId, row, now);
  await readActiveMember(options.store, options.binding, actor, RequiredMemberPermission.Admin);
  const projection = await projectionProgress(options, row, undefined);
  return { ...removalReceipt(row), projection, cleanup };
}

/** Require a matching completion before reporting that departure cleanup finished. */
async function cleanupStatus(options: GroupOptions, memberId: string,
  removal: StoredEvent, now: Date): Promise<Cleanup>
{
  const removed = memberRemovedDataSchema.parse(removal.event.data);
  if (!removed.reviewRevision)
    return { state: CleanupState.Unknown };
  const subject = `memberaudit-${memberId}`;
  const deadline = performance.now() + cleanupReadMs;
  let completed: Cleanup | undefined;
  let count = 0;
  try {
    for await (const row of options.store.readStream(subject, 1, deadline)) {
      count += 1;
      if (row.event.silo !== options.silo || row.event.subject !== subject ||
          count > maximumAuditEvents) {
        return { state: CleanupState.Unknown };
      }
      if (row.event.type !== MemberEvent.DepartureCompleted)
        continue;
      const data = departureCleanupCompletedSchema.parse(row.event.data);
      if (data.memberId !== memberId)
        return { state: CleanupState.Unknown };
      if (data.removalId === removal.event.id && !completed) {
        completed = { state: CleanupState.Complete, completedAt: row.event.time,
          sections: data.sections };
      }
    }
  } catch {
    // Preserve revoked access and projection progress when cleanup cannot be read safely.
    return { state: CleanupState.Unknown };
  }
  // Check every row before trusting the first matching completion.
  if (completed)
    return completed;
  if (now.getTime() - Date.parse(removal.event.time) >= cleanupApplyingMs) {
    return { state: CleanupState.Unknown };
  }
  return { state: CleanupState.Applying };
}
