/** @file Read membership and ownership histories and save the first owners of a silo. */
import type { authorityFence } from '@opencrane/authz-checks/authority';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { history } from '@opencrane/event-store/event-history';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { envelope } from '@opencrane/event-store/model-event';
import type { AppendCommand } from '@opencrane/event-store/models/append-command';
import { readStreamSummary } from '@opencrane/event-store-reads-summary';
import { AppendStatus } from '@opencrane/event-store-receipts';
import { data } from '@opencrane/events-envelope/fields';
import { id } from '@opencrane/events-fields';
import { MemberRole } from '@opencrane/events-people-membership';
import { legacyMemberRole } from '@opencrane/events-people-membership/records';
import {
  OwnershipEventType,
  ownershipConfirmedSchema,
  ownershipSeededSchema,
  ownershipSteppedDownSchema,
  ownershipTransferredSchema,
} from '@opencrane/events-people-ownership';
import { registerHandler } from '@opencrane/handlers/registration';

import { admissions, appointments, copyAdmission } from './admission-summary.logic.ts';
import {
  byPosition, confirmOwner, isConfirmation, isMemberState, membershipRole, recordAppointment,
} from './member-role.logic.ts';
import type { OwnershipChanges } from './models/ownership-changes.model.ts';

/** Use only the caller's time limit and the list of streams checked before saving. */
type MembershipCheck = Pick<Awaited<ReturnType<typeof authorityFence>>, 'include' | 'deadline'>;

/** Keep appointments and changes of owner in one stream per silo. */
export function ownershipSubject(silo: string)
{
  return `ownership-${silo}`;
}
/** Apply appointments and confirmations in the order the log accepted them. */
export function ownershipState(rows: StoredEvent[], confirmations: StoredEvent[] = [])
{
  const ordered = [...rows, ...confirmations];
  ordered.sort(byPosition);
  const pending = new Map<string, string>();
  const owners = new Set<string>();
  for (const row of ordered) {
    const event = row.event;
    if (event.type === OwnershipEventType.Confirmed) {
      confirmOwner(event, pending, owners);
      continue;
    }
    if (event.subject !== ownershipSubject(event.silo)) {
      throw new Error('Ownership subject mismatch');
    }
    if (event.type === OwnershipEventType.Seeded) {
      if (owners.size || row !== rows[0]) {
        throw new Error('Ownership was already seeded');
      }
      const seed = ownershipSeededSchema.parse(event.data);
      for (const memberId of seed.ownerIds) {
        owners.add(memberId);
      }
      continue;
    }
    if (!owners.size) {
      throw new Error('Ownership is not seeded');
    }
    if (event.type === OwnershipEventType.Transferred) {
      const transfer = ownershipTransferredSchema.parse(event.data);
      if (!owners.has(transfer.transferredBy)) {
        throw new Error('Transfer requires an owner');
      }
      recordAppointment(transfer, event.id, owners, pending);
    } else if (event.type === OwnershipEventType.SteppedDown) {
      const stepDown = ownershipSteppedDownSchema.parse(event.data);
      if (!owners.has(stepDown.memberId) || owners.size === 1) {
        throw new Error('At least one owner must remain');
      }
      owners.delete(stepDown.memberId);
    } else {
      throw new Error('Invalid ownership history');
    }
  }
  return owners;
}

/** Limit one attempt to read the original owners and any retries during development startup. */
const ownershipSeedMs = 10_000;
/** Bound retries when another change reaches the log first. */
const seedAttempts = 5;
/** Allow startup writes to finish without extending the original deadline. */
const seedRetryDelayMs = 100;
/** Limit a complete lookup to the same time as other membership history reads. */
const membershipReadMs = 10_000;

/** Record the initial owner list before processing further changes. */
export async function seedOwnership(store: EventStore, silo: string)
{
  for (let attempt = 0; attempt < seedAttempts; attempt++) {
    const deadline = store.clock.now() + ownershipSeedMs;
    if (await seedAttempt(store, silo, deadline)) {
      return;
    }
  }
  throw new Error('Ownership migration conflicted after five attempts');
}

/** Keep development startup within one deadline across conflicts. */
export async function seedDevelopmentOwnership(store: EventStore, silo: string)
{
  const deadline = store.clock.now() + ownershipSeedMs;
  while (store.clock.now() < deadline) {
    if (await seedAttempt(store, silo, deadline, deadline)) {
      return;
    }
    // Give startup writes time to finish before reading the member list again.
    const remaining = deadline - store.clock.now();
    if (remaining <= 0) {
      break;
    }
    await store.clock.sleep(Math.min(seedRetryDelayMs, remaining));
  }
  throw new Error('Timed out waiting for ownership migration conflicts to settle');
}
/** Save the initial list only if no event changed the installation during the read. */
async function seedAttempt(store: EventStore, silo: string, readDeadline: number,
  appendDeadline?: number)
{
  const subject = ownershipSubject(silo);
  // Capture the log position first so later changes cannot enter this owner list.
  const logPosition = await store.head(undefined, readDeadline);
  const existing = await history(store, subject, silo, readDeadline);
  if (existing.length) {
    return true;
  }
  const roles = new Map<string, string>();
  for await (const row of store.readStream('member-*', 1, readDeadline)) {
    if (row.sequence > logPosition) {
      break;
    }
    if (row.event.silo !== silo) {
      throw new Error('Migration silo mismatch');
    }
    const fields = data(row.event);
    const memberId = id.safeParse(fields['memberId']);
    if (!memberId.success || row.event.subject !== `member-${memberId.data}`) {
      throw new Error('Member subject mismatch');
    }
    const role = legacyMemberRole(row.event);
    if (role !== undefined) {
      roles.set(memberId.data, role);
    }
  }
  const ownerIds: string[] = [];
  for (const [memberId, role] of roles) {
    if (role === MemberRole.Owner) {
      ownerIds.push(memberId);
    }
  }
  if (!ownerIds.length) {
    return true;
  }
  ownerIds.sort();
  const initialOwners = { ownerIds };
  const event = envelope(silo, subject, OwnershipEventType.Seeded, initialOwners,
    `ownership-seed-${silo}`);
  // Refuse the save if a later write could have changed the owner list.
  const command: AppendCommand = { event, expectedSequence: 0, expectedGlobalSequence: logPosition };
  if (appendDeadline !== undefined) {
    command.deadline = appendDeadline;
  }
  const result = await store.append(command);
  if (result.status === AppendStatus.Unavailable) {
    throw new Error('Ownership migration unavailable', { cause: result.cause });
  }
  if (result.status === AppendStatus.Rejected) {
    throw new Error('Ownership migration rejected', { cause: result.reason });
  }
  return result.status === AppendStatus.Appended;
}

/**
 * Read one member's saved role and the positions needed to check it again before a write.
 * This never reads the appointment histories of other members.
 */
export async function currentMembership(store: Pick<EventStore, 'readStream'>,
  silo: string, memberId: string,
  fresh?: MembershipCheck,
  deadline = fresh?.deadline)
{
  const subject = ownershipSubject(silo);
  fresh?.include(`member-${memberId}`, subject);
  const membership = await history(store, `member-${memberId}`, silo, deadline);
  const ownership = await history(store, subject, silo, deadline);
  const confirmations = membership.filter(isConfirmation);
  const positions = new Map<string, number>();
  positions.set(`member-${memberId}`, membership.at(-1)?.sequence ?? 0);
  positions.set(subject, ownership.at(-1)?.sequence ?? 0);
  const memberFacts = membership.filter(isMemberState);
  const { role, ownershipFacts } = membershipRole(memberFacts.at(-1), ownership,
    confirmations, memberId);
  const facts = [...memberFacts, ...ownershipFacts];
  return { role, facts, ownership, confirmations, positions };
}

/** Read the current role and joining decision without granting any permission. */
export async function currentAdmission(store: Pick<EventStore, 'clock' | 'readStream'>,
  silo: string, memberId: string, deadline: number)
{
  const member = await readStreamSummary(store, silo, `member-${memberId}`, admissions,
    deadline, copyAdmission);
  /**
   * Copy the ownership changes needed for this member's admission. Ownership is read second, so
   * every confirmation has its earlier appointment available.
   */
  function select(state: OwnershipChanges)
  {
    const changes = state.byMember.get(memberId) ?? [];
    const ownership = state.seed ? [state.seed, ...changes] : changes;
    const facts = membershipRole(member.latest, ownership, member.confirmations, memberId);
    return { role: facts.role, joined: member.joined };
  }
  return readStreamSummary(store, silo, ownershipSubject(silo), appointments, deadline, select);
}

/** Read the complete owner set only for operations that need every owner. */
export async function currentOwnershipMembership(store: Pick<EventStore, 'readStream'>,
  silo: string, memberId: string, deadline = performance.now() + membershipReadMs,
  checkedMembership?: Awaited<ReturnType<typeof currentMembership>>)
{
  const membership = checkedMembership ?? await currentMembership(
    store, silo, memberId, undefined, deadline);
  const confirmations = [...membership.confirmations];
  const appointmentIds = new Set<string>();
  for (const row of membership.ownership) {
    if (row.event.type === OwnershipEventType.Transferred)
      appointmentIds.add(row.event.id);
  }
  /** Match the confirmation to a saved appointment. */
  function confirmsSavedRequest(row: StoredEvent)
  {
    if (!isConfirmation(row))
      return false;
    const confirmed = ownershipConfirmedSchema.parse(row.event.data);
    return appointmentIds.has(confirmed.appointmentId);
  }
  const readMembers = new Set([memberId]);
  for (const row of membership.ownership) {
    if (row.event.type !== OwnershipEventType.Transferred)
      continue;
    const transfer = ownershipTransferredSchema.parse(row.event.data);
    if (!transfer.awaitingConfirmation || readMembers.has(transfer.memberId))
      continue;
    readMembers.add(transfer.memberId);
    const rows = await history(store, `member-${transfer.memberId}`, silo, deadline);
    const saved = rows.filter(confirmsSavedRequest);
    confirmations.push(...saved);
  }
  const owners = ownershipState(membership.ownership, confirmations);
  // Keep historical successors out of access checks. Their later roles do not remove owners.
  return { ...membership, owners, confirmations };
}

/** Fresh installation claim seeds ownership through a durable, independently retried reaction. */
export function ownershipSeedHandler(store: EventStore)
{
  /** Use the installation event to start the existing ownership check. */
  async function seed(event: Parameters<ReturnType<typeof registerHandler>['handle']>[0])
  {
    await seedOwnership(store, event.silo);
  }
  return registerHandler('seed-ownership', seed);
}
