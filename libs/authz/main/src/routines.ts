/**
 * @file Check whether a member may see or manage a Routine.
 *
 * OpenFGA alone is not enough here. A check also requires the saved Routine, the member's saved
 * role and receipts for the events behind both. The answer never allows a Routine to run.
 */
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { legacyMemberRole } from '@opencrane/events-people-membership/records';
import type { RoutineState } from '@opencrane/events-routines-state';
import { routineRecordIdentitySchema } from '@opencrane/events-routines-records';
import { handlerSubscriptions } from '@opencrane/events/handlers';
import { objectId, type TupleClient, type Binding } from './client.ts';
import { field, foldRoutineHistory } from './routine-history.ts';

type RoutineRelation = 'read_metadata' | 'manage';
/** Need only stream reads, so a rebuild can supply its own history. */
export type History = Pick<EventStore, 'readStream'>;
const permissionEvents = ['routine.created', 'routine.reassigned', 'routine.retired'];

/**
 * Replay a Routine, stopping after the named event when one is given. Return the event ids that the
 * permission service must have applied.
 */
export async function readRoutine(store: History, silo: string, routineId: string,
  throughEventId?: string) {
  let state: RoutineState | undefined;
  let modernCreation = false;
  const receipts: string[] = [];
  const rows: StoredEvent[] = [];
  const completedRuns = new Map<string, NonNullable<RoutineState['activeRun']>>();
  const deadline = performance.now() + 10_000;
  for await (const row of store.readStream(`routine-${routineId}`, 1, deadline)) {
    if (row.event.silo !== silo) {
      throw new Error('Routine silo mismatch');
    }
    state = foldRoutineHistory(state, row.event, completedRuns);
    rows.push(row);
    const identity = routineRecordIdentitySchema.parse(row.event.data);
    if (row.event.type === 'routine.created' && identity.version === 1) {
      modernCreation = true;
    }
    if (permissionEvents.includes(row.event.type)) {
      receipts.push(row.event.id);
    }
    if (row.event.id === throughEventId) {
      return { state, modernCreation, receipts, rows };
    }
  }
  if (throughEventId !== undefined) {
    throw new Error('Routine retirement was not found in saved history');
  }
  return { state, modernCreation, receipts, rows };
}

/** Read whether the person is an active member and which events their permissions depend on. */
async function accessReceipts(store: History, silo: string, memberId: string) {
  const receipts: string[] = [];
  const subjects = [`member-${memberId}`, `ownership-${silo}`];
  const positions = new Map<string, number>();
  const supported: readonly string[] = handlerSubscriptions['update-openfga'];
  const deadline = performance.now() + 10_000;
  let role = '';
  for (const subject of subjects) {
    positions.set(subject, 0);
    for await (const row of store.readStream(subject, 1, deadline)) {
      positions.set(subject, row.sequence);
      const event = row.event;
      if (event.silo !== silo || event.subject !== subject) {
        throw new Error('Routine access history mismatch');
      }
      if (!supported.includes(event.type)) {
        continue;
      }
      if (event.type !== 'ownership.seeded' && field(event, 'memberId') !== memberId) {
        continue;
      }
      const memberRole = legacyMemberRole(event);
      if (memberRole !== undefined) {
        role = memberRole;
      }
      receipts.push(event.id);
    }
    // Keep completed membership facts for check(); ownership cannot restore membership.
    // Skip that later read so its failure cannot replace a saved removal with unavailable.
    if (role === '') {
      break;
    }
  }
  return { active: role !== '', receipts, positions };
}

/** Load saved facts before a caller starts its short write check. */
export async function loadRoutineAccess(binding: Binding, client: TupleClient,
  store: History | undefined, memberId: string, routineId: string) {
  if (!store) {
    throw new Error('Routine history unavailable');
  }
  let saved: Awaited<ReturnType<typeof readRoutine>> | undefined;
  try {
    saved = await readRoutine(store, binding.silo, routineId);
  } catch {
    // Defer history failures until permission is checked, so non-readers learn nothing.
    saved = undefined;
  }
  const member = await accessReceipts(store, binding.silo, memberId);
  /**
   * Answer for one relationship. Report incomplete history only to people who may see the Routine.
   */
  async function check(relation: RoutineRelation) {
    try {
      if (!saved) {
        if (!member.active) {
          return { allowed: false, status: 'ok' as const };
        }
        const permission = await checkRoutinePermission(binding, client, memberId,
          routineId, relation);
        if (!permission.allowed) {
          return permission;
        }
        // Never authorise a read or write from incomplete history.
        return { allowed: false, status: 'unavailable' as const,
          reason: 'history_unavailable' as const };
      }
      return await checkSavedRoutine(binding, client, memberId, routineId, relation, saved, member);
    } catch {
      return { allowed: false, status: 'unavailable' as const };
    }
  }
  return { state: saved?.state, rows: saved?.rows ?? [], positions: member.positions, check };
}

/** Check saved facts before permissions; this result never authorises execution. */
export async function checkRoutine(binding: Binding, client: TupleClient,
  store: History | undefined, memberId: string, routineId: string, relation: RoutineRelation) {
  if (!store) {
    return { allowed: false, status: 'ok' as const };
  }
  try {
    const saved = await loadRoutineAccess(binding, client, store, memberId, routineId);
    const permission = await saved.check(relation);
    return { allowed: permission.allowed, status: permission.status };
  } catch {
    return { allowed: false, status: 'unavailable' as const };
  }
}

/** Require the saved role, owner and receipts before trusting the permission service. */
async function checkSavedRoutine(binding: Binding, client: TupleClient, memberId: string,
  routineId: string, relation: RoutineRelation, saved: Awaited<ReturnType<typeof readRoutine>>,
  member: Awaited<ReturnType<typeof accessReceipts>>) {
  const refused = { allowed: false, status: 'ok' as const };
  const state = saved.state;
  if (!saved.modernCreation || !state?.definition || !member.active) {
    return refused;
  }
  const ownerId = state.definition.definition.ownerId;
  if (relation === 'manage' && (state.status === 'retired' || memberId !== ownerId)) {
    return refused;
  }
  const receipts = [...saved.receipts, ...member.receipts];
  const silo = objectId('silo', binding.silo);
  for (const eventId of receipts) {
    const receipt = { user: silo, relation: 'applied',
      object: objectId('projection_event', binding.silo, eventId) };
    const result = await client.check(receipt);
    if (!result.allowed) {
      return { allowed: false, status: result.status };
    }
  }
  const user = objectId('person', binding.silo, memberId);
  // Require the recorded owner or a current admin even if an old owner tuple survives.
  if (relation === 'read_metadata' && memberId !== ownerId) {
    const adminTuple = { user, object: silo, relation: 'admin' };
    const admin = await client.check(adminTuple);
    if (!admin.allowed) {
      return { allowed: false, status: admin.status };
    }
  }
  return checkRoutinePermission(binding, client, memberId, routineId, relation);
}

/** Ask the permission service without using any saved facts. */
async function checkRoutinePermission(binding: Binding, client: TupleClient,
  memberId: string, routineId: string, relation: RoutineRelation) {
  const user = objectId('person', binding.silo, memberId);
  const tuple = { user, object: objectId('routine', binding.silo, routineId), relation };
  const result = await client.check(tuple);
  return { allowed: result.allowed, status: result.status };
}
