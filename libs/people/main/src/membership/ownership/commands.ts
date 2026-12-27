import { serverEvent } from '@opencrane/event-store-commands/server-event';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { legacyMemberRole } from '@opencrane/events-people-membership/records';
import { z } from 'zod';
import { memberAuthorisation } from '@opencrane/authz/members';
import type { Binding } from '@opencrane/authz/client';
import { ownershipWriteAccess } from '@opencrane/authz/checks/authority';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { currentMembership, currentOwnershipMembership,
  ownershipSubject } from './ownership.ts';
import { history } from '@opencrane/event-store/event-history';

const identifier = recordIdSchema;
const common = { commandId: identifier, expectedSequence: z.int().nonnegative().safe() };
const commandSchema = z.discriminatedUnion('action', [
  z.object({ ...common, action: z.literal('transfer'), successorId: identifier }).strict(),
  z.object({ ...common, action: z.literal('step_down') }).strict(),
]);
type Command = z.infer<typeof commandSchema>;
export class OwnershipRefused extends Error {}
export class OwnershipConflict extends Error {}

type FreshAuthority = Awaited<ReturnType<typeof ownershipWriteAccess>>;
/** Require a saved owner or admin role and its applied permissions. */
export async function ownershipAccess(store: EventStore, binding: Binding, memberId: string,
  fresh?: FreshAuthority) {
  const membership = await readableMembership(store, binding, memberId, fresh);
  await checkReceipts(binding, memberId, membership.facts, 'admin');
  return membership;
}
/** Let either party check progress after an owner steps down. */
export async function ownershipStatusAccess(store: EventStore, binding: Binding, memberId: string,
  fresh?: FreshAuthority) {
  const membership = await readableMembership(store, binding, memberId, fresh);
  // Skip step-down events when checking saved permissions, so either side can
  // still read status after a step-down. Adding an owner still needs OpenFGA's
  // permission record.
  const facts = membership.facts.filter(isStatusAuthority);
  await checkReceipts(binding, memberId, facts, 'admin');
  return membership;
}
/** Check the saved role within the existing access deadline. */
async function readableMembership(store: EventStore, binding: Binding, memberId: string,
  fresh?: FreshAuthority) {
  const membership = await currentMembership(store, binding.silo, memberId, fresh,
    fresh?.deadline ?? performance.now() + 10_000);
  if (!['owner', 'admin'].includes(membership.role)) {
    throw new OwnershipRefused('owner_or_admin_required');
  }
  return membership;
}
/** Keep appointment receipts mandatory when checking progress. */
function isStatusAuthority(row: StoredEvent) {
  return row.event.type !== 'ownership.stepped_down';
}
/** Confirm the permission and the events on which it depends. */
async function checkReceipts(binding: Binding, memberId: string, facts: StoredEvent[],
  relation: 'admin' | 'member') {
  const auth = memberAuthorisation(binding);
  const permission = await auth.check(memberId, relation);
  if (permission.status === 'unavailable') {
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
/** Choose which ownership change to record for this request. */
function commandType(input: Command) {
  if (input.action === 'transfer') {
    return 'ownership.transferred';
  }
  return 'ownership.stepped_down';
}
/** Mark a transfer as pending until the appointment is confirmed. */
function payload(input: Command, actorId: string) {
  if (input.action === 'transfer') {
    return { memberId: input.successorId, transferredBy: actorId, awaitingConfirmation: true as const };
  }
  return { memberId: actorId };
}
/** Use the saved event to identify the actor and outcome. */
export function ownershipReceipt(row: StoredEvent) {
  return { status: 'appended' as const, commandId: row.event.commandId,
    changeId: row.event.id, sequence: row.sequence, recordedAt: row.event.time,
    actorId: row.event.principal?.id, type: row.event.type, data: row.event.data };
}
/** Recover a retry only for the original request, actor and expected position. */
function previous(rows: StoredEvent[], input: Command, actorId: string) {
  /** Find the earlier use of this command ID. */
  function hasCommand(row: StoredEvent) {
    return row.event.commandId === input.commandId;
  }
  const row = rows.find(hasCommand);
  if (!row) {
    return;
  }
  const fields = z.record(z.string(), z.unknown()).parse(row.event.data);
  const expected = payload(input, actorId);
  const precedingSequence = rows[rows.indexOf(row) - 1]?.sequence ?? 0;
  if (row.event.type !== commandType(input) || row.event.principal?.id !== actorId ||
      fields['memberId'] !== expected.memberId || precedingSequence !== input.expectedSequence) {
    throw new OwnershipConflict('command_id_reused');
  }
  return ownershipReceipt(row);
}

/** Save ownership requests; stepping down always makes the caller an Admin. */
export async function ownershipCommand(store: EventStore, binding: Binding,
  actorId: string, raw: unknown) {
  const input = commandSchema.parse(raw);
  const subject = ownershipSubject(binding.silo);
  const access = await ownershipAccess(store, binding, actorId);
  const membership = await currentOwnershipMembership(store, binding.silo, actorId,
    performance.now() + 10_000, access);
  const positions = membership.positions;
  const rows = membership.ownership;
  if (!rows.length) {
    throw new Error('Ownership migration required');
  }
  const retried = previous(rows, input, actorId);
  if (retried) {
    return retried;
  }
  if (!membership.owners.has(actorId)) {
    throw new OwnershipRefused('owner_required');
  }
  if ((rows.at(-1)?.sequence ?? 0) !== input.expectedSequence) {
    throw new OwnershipConflict('concurrent_change');
  }
  if (input.action === 'transfer') {
    const successor = await currentMembership(store, binding.silo, input.successorId,
      undefined, performance.now() + 10_000);
    includePositions(positions, successor.positions);
    if (!successor.role) {
      throw new OwnershipRefused('active_successor_required');
    }
    await checkReceipts(binding, input.successorId, successor.facts, 'member');
    if (membership.owners.has(input.successorId)) {
      throw new OwnershipConflict('already_owner');
    }
  } else {
    const anotherActiveOwner = await hasAnotherActiveOwner(
      store, binding.silo, actorId, membership.owners, positions);
    if (!anotherActiveOwner) throw new OwnershipConflict('last_owner');
  }
  const event = serverEvent({
    commandId: input.commandId, subject, silo: binding.silo,
    type: commandType(input), data: payload(input, actorId),
    principal: { kind: 'human' as const, id: actorId },
  });
  // Read histories first, then check only the streams that decide access.
  const fresh = await ownershipWriteAccess(store, positions);
  await fresh();
  const command = { event, expectedSequence: input.expectedSequence,
    deadline: fresh.deadline, historyChecked: true as const };
  const result = await store.append(command);
  if (result.status === 'unavailable') {
    throw new Error('Ownership append unavailable', { cause: result.cause });
  }
  if (result.status === 'rejected') {
    throw new Error('Ownership append rejected');
  }
  const updated = await history(store, subject, binding.silo, performance.now() + 10_000);
  const receipt = previous(updated, input, actorId);
  if (receipt) {
    return receipt;
  }
  throw new OwnershipConflict('concurrent_change');
}

/** Prevent the last active owner from stepping down. */
async function hasAnotherActiveOwner(store: EventStore, silo: string, actorId: string,
  owners: Set<string>, positions: Map<string, number>) {
  for (const ownerId of owners) {
    if (ownerId === actorId) continue;
    const subject = `member-${ownerId}`;
    const rows = await history(store, subject, silo, performance.now() + 10_000);
    if (!positions.has(subject)) positions.set(subject, rows.at(-1)?.sequence ?? 0);
    let active = false;
    for (const row of rows) {
      const role = legacyMemberRole(row.event);
      if (role !== undefined) active = role !== '';
    }
    if (active) return true;
  }
  return false;
}

/** Keep the earliest checked position of each stream for the final access check. */
function includePositions(positions: Map<string, number>, additional: ReadonlyMap<string, number>) {
  for (const [subject, position] of additional) {
    if (!positions.has(subject)) positions.set(subject, position);
  }
}
