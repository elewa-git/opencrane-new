/**
 * @file Remove a member after an administrator has reviewed what they have access to.
 *
 * A removal is refused when that review is incomplete or out of date. Cleanup of the member's
 * grants follows separately, and its progress is reported here.
 */
import { serverEvent } from '@opencrane/event-store-commands/server-event';
import { memberRemovalCommandSchema as removalBody } from '@opencrane/protocol-people-removal';
import { z } from 'zod';
import { departureCleanupCompletedSchema } from '@opencrane/events-people-membership/records';
import { memberRemovedDataSchema } from '@opencrane/events-people-membership';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { activeMember, readActiveMember } from '@opencrane/people-access/member-authority';
import { currentMembership } from '@opencrane/people-ownership/state';
import { ownershipWriteAccess } from '@opencrane/authz-checks/authority';
import { history } from '@opencrane/event-store/event-history';
import type { GroupOptions } from '@opencrane/people-groups/options';
import { memberInventory, reviewedRevision } from '@opencrane/people-inventory';
import { projectionProgress } from './roles.ts';

type Input = z.infer<typeof removalBody>;
/**
 * Refuse a removal that no longer fits the member or the review. The message is the reason code.
 */
export class RemovalConflict extends Error {}

// Allow longer than cleanup-departure's six 60-second attempts plus backoff in
// libs/handlers/queue/src/queue.ts. Elapsed time never proves that cleanup finished.
/** Check the retry schedule in libs/handlers/queue/src/queue.ts before changing this limit. */
const cleanupApplyingMs = 15 * 60_000;
const cleanupReadMs = 2_000;
type Cleanup = { state: 'applying' | 'unknown' }
  | { state: 'complete'; completedAt: string;
    sections: z.infer<typeof departureCleanupCompletedSchema>['sections'] };

/** Return the saved removal and the review on which it was based. */
function receipt(row: StoredEvent) {
  const data = memberRemovedDataSchema.parse(row.event.data);
  return { status: 'recorded' as const, commandId: row.event.commandId,
    changeId: row.event.id, type: row.event.type, sequence: row.sequence,
    recordedAt: row.event.time, removedAt: row.event.time, memberId: data.memberId,
    reviewRevision: data.reviewRevision, access: 'revoked' as const };
}
/** Recover a retry only for the same actor, review and expected position. */
function previous(rows: StoredEvent[], actor: string, input: Input) {
  /** Identify the saved change requested by the caller. */
  function matches(row: StoredEvent) {
    return row.event.commandId === input.commandId;
  }
  const index = rows.findIndex(matches);
  const row = rows[index];
  if (!row) return undefined;
  if (row.event.type !== 'member.removed') throw new RemovalConflict('command_id_reused');
  const data = memberRemovedDataSchema.parse(row.event.data);
  if (row.event.principal?.kind !== 'human' || row.event.principal.id !== actor
    || data.removedBy !== actor || data.reviewRevision !== input.reviewRevision
    || (rows[index - 1]?.sequence ?? 0) !== input.expectedSequence) {
    throw new RemovalConflict('command_id_reused');
  }
  return receipt(row);
}
/** Check that the reviewed access is still current before removing the member. */
export async function removalCommand(options: GroupOptions, actor: string,
  memberId: string, raw: unknown) {
  const input = removalBody.parse(raw);
  const { store, binding, silo } = options;
  await readActiveMember(store, binding, actor, 'admin');
  const deadline = performance.now() + 10_000;
  const subject = `member-${memberId}`;
  const rows = await history(store, subject, silo, deadline);
  const saved = previous(rows, actor, input);
  if (saved) return saved;
  const target = await currentMembership(store, silo, memberId, undefined, deadline);
  if (target.role === 'owner') throw new RemovalConflict('ownership_stream_required');
  if (!target.role) throw new RemovalConflict('active_target_required');
  if ((rows.at(-1)?.sequence ?? 0) !== input.expectedSequence) {
    throw new RemovalConflict('concurrent_change');
  }
  const inventory = await memberInventory(options, memberId, deadline);
  if (!inventory.complete || inventory.ownedSharedWork.length) {
    throw new RemovalConflict('incomplete_review');
  }
  const ownershipSequence = target.ownership.at(-1)?.sequence ?? 0;
  const revision = reviewedRevision(inventory.reviewRevision, input.expectedSequence,
    ownershipSequence);
  if (revision !== input.reviewRevision) throw new RemovalConflict('stale_review');
  const membership = await currentMembership(store, silo, actor, undefined, deadline);
  const positions = new Map([...target.positions, ...membership.positions]);
  // Finish the inventory and histories before starting the short write access check.
  const fresh = await ownershipWriteAccess(store, positions);
  const authority = { requiredRole: 'admin' as const, fresh, membership };
  await activeMember(store, binding, actor, authority);
  const data = { memberId, removedBy: actor, reviewRevision: input.reviewRevision };
  const event = serverEvent({ commandId: input.commandId, subject, silo,
    type: 'member.removed',
    principal: { kind: 'human' as const, id: actor }, data });
  await fresh();
  // Check only the reviewed inventory inputs. Chat messages do not change these positions.
  await requireCurrentInventory(inventory, fresh.deadline);
  await fresh();
  const command = { event, expectedSequence: input.expectedSequence,
    deadline: fresh.deadline, historyChecked: true as const };
  const result = await store.append(command);
  if (result.status === 'unavailable' || result.status === 'rejected') {
    throw new Error('Removal append unavailable');
  }
  const updated = await history(store, subject, silo, performance.now() + 10_000);
  const completed = previous(updated, actor, input);
  if (completed) return completed;
  throw new RemovalConflict('concurrent_change');
}
/** Recheck the review without reading pending chat history during the write. */
async function requireCurrentInventory(inventory: Awaited<ReturnType<typeof memberInventory>>,
  deadline: number) {
  if (!await inventory.checkCurrent(deadline, false)) {
    throw new RemovalConflict('stale_review');
  }
}

/** Report revocation and cleanup separately after checking the administrator. */
export async function removalStatus(options: GroupOptions, actor: string,
  memberId: string, commandId: string, now = new Date()) {
  const rows = await history(options.store, `member-${memberId}`, options.silo,
    performance.now() + 10_000);
  /** Identify the saved change requested by the caller. */
  function matches(row: StoredEvent) {
    return row.event.type === 'member.removed' && row.event.commandId === commandId;
  }
  const row = rows.find(matches);
  if (!row) return undefined;
  const cleanup = await cleanupStatus(options, memberId, row, now);
  await readActiveMember(options.store, options.binding, actor, 'admin');
  const projection = await projectionProgress(options, row, undefined);
  return { ...receipt(row), projection, cleanup };
}

/** Require a matching completion before reporting that departure cleanup finished. */
async function cleanupStatus(options: GroupOptions, memberId: string,
  removal: StoredEvent, now: Date): Promise<Cleanup> {
  const removed = memberRemovedDataSchema.parse(removal.event.data);
  if (!removed.reviewRevision) return { state: 'unknown' };
  const subject = `memberaudit-${memberId}`;
  const deadline = performance.now() + cleanupReadMs;
  let completed: Cleanup | undefined;
  let count = 0;
  try {
    for await (const row of options.store.readStream(subject, 1, deadline)) {
      count += 1;
      if (row.event.silo !== options.silo || row.event.subject !== subject || count > 10_000) {
        return { state: 'unknown' };
      }
      if (row.event.type !== 'member.departure_cleanup_completed') continue;
      const data = departureCleanupCompletedSchema.parse(row.event.data);
      if (data.memberId !== memberId) return { state: 'unknown' };
      if (data.removalId === removal.event.id && !completed) {
        completed = { state: 'complete', completedAt: row.event.time, sections: data.sections };
      }
    }
  } catch {
    // Preserve revoked access and projection progress when cleanup cannot be read safely.
    return { state: 'unknown' };
  }
  // Check every row before trusting the first matching completion.
  if (completed) return completed;
  if (now.getTime() - Date.parse(removal.event.time) >= cleanupApplyingMs) {
    return { state: 'unknown' };
  }
  return { state: 'applying' };
}
