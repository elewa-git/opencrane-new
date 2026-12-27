/** @file Rebuild ownership from member events and recognise only confirmed changes of owner. */
import { id } from '@opencrane/events-fields';
import { memberStateTypes } from '@opencrane/authz-checks/member-state-types';
import { registerHandler } from '@opencrane/handlers/registration';
import { readStreamSummary, type SummaryKind } from '@opencrane/event-store-reads-summary';
import type { AppendCommand } from '@opencrane/event-store/models/append-command';
import type { StoredEvent } from '@opencrane/event-store/contract';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { legacyMemberRole } from '@opencrane/events-people-membership/records';
import {
  ownershipSeededSchema,
  ownershipTransferredSchema,
  ownershipSteppedDownSchema,
  ownershipConfirmedSchema,
} from '@opencrane/events-people-ownership';
import { envelope } from '@opencrane/event-store/model-event';
import { history } from '@opencrane/event-store/event-history';
import { data } from '@opencrane/events-envelope/fields';

/** Keep appointments and changes of owner in one stream per silo. */
export function ownershipSubject(silo: string) {
  return `ownership-${silo}`;
}
/** Apply appointments and confirmations in the order the log accepted them. */
export function ownershipState(rows: StoredEvent[], confirmations: StoredEvent[] = []) {
  const ordered = [...rows, ...confirmations];
  /** Order records from different streams by their saved position. */
  function byPosition(left: StoredEvent, right: StoredEvent) {
    return left.sequence - right.sequence;
  }
  ordered.sort(byPosition);
  const pending = new Map<string, string>();
  const owners = new Set<string>();
  for (const row of ordered) {
    const event = row.event;
    if (event.type === 'member.ownership_confirmed') {
      confirmOwner(event, pending, owners);
      continue;
    }
    if (event.subject !== ownershipSubject(event.silo)) {
      throw new Error('Ownership subject mismatch');
    }
    if (event.type === 'ownership.seeded') {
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
    if (event.type === 'ownership.transferred') {
      const transfer = ownershipTransferredSchema.parse(event.data);
      if (!owners.has(transfer.transferredBy)) {
        throw new Error('Transfer requires an owner');
      }
      recordAppointment(transfer, event.id, owners, pending);
    } else if (event.type === 'ownership.stepped_down') {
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

/** Keep appointments awaiting confirmation out of the active owner set. */
function recordAppointment(transfer: ReturnType<typeof ownershipTransferredSchema.parse>,
  appointmentId: string, owners: Set<string>, pending: Map<string, string>) {
  if (transfer.awaitingConfirmation) {
    pending.set(appointmentId, transfer.memberId);
  } else {
    owners.add(transfer.memberId);
  }
}

/** Require the exact pending appointment on the appointed member’s own stream. */
function confirmOwner(event: StoredEvent['event'], pending: Map<string, string>,
  owners: Set<string>) {
  const confirmed = ownershipConfirmedSchema.parse(event.data);
  if (event.subject !== `member-${confirmed.memberId}`
    || pending.get(confirmed.appointmentId) !== confirmed.memberId) {
    throw new Error('Confirmation requires a saved appointment');
  }
  pending.delete(confirmed.appointmentId);
  owners.add(confirmed.memberId);
}

const ownershipSeedMs = 10_000;

/** Record the initial owner list before processing further changes. */
export async function seedOwnership(store: EventStore, silo: string) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const deadline = store.clock.now() + ownershipSeedMs;
    if (await seedAttempt(store, silo, deadline)) {
      return;
    }
  }
  throw new Error('Ownership migration conflicted after five attempts');
}

/** Keep development startup within one deadline across conflicts. */
export async function seedDevelopmentOwnership(store: EventStore, silo: string) {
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
    await store.clock.sleep(Math.min(100, remaining));
  }
  throw new Error('Timed out waiting for ownership migration conflicts to settle');
}
/** Save the initial list only if no event changed the installation during the read. */
async function seedAttempt(store: EventStore, silo: string, readDeadline: number,
  appendDeadline?: number) {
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
    if (role === 'owner') {
      ownerIds.push(memberId);
    }
  }
  if (!ownerIds.length) {
    return true;
  }
  ownerIds.sort();
  const event = envelope(silo, subject, 'ownership.seeded', { ownerIds },
    `ownership-seed-${silo}`);
  // Refuse the save if a later write could have changed the owner list.
  const command: AppendCommand = { event, expectedSequence: 0, expectedGlobalSequence: logPosition };
  if (appendDeadline !== undefined) {
    command.deadline = appendDeadline;
  }
  const result = await store.append(command);
  if (result.status === 'unavailable') {
    throw new Error('Ownership migration unavailable', { cause: result.cause });
  }
  if (result.status === 'rejected') {
    throw new Error('Ownership migration rejected', { cause: result.reason });
  }
  return result.status === 'appended';
}

/** Select a membership change that can affect the recorded role. */
function isMemberState(row: StoredEvent) {
  return memberStateTypes.includes(row.event.type);
}
/** Include the initial list and changes concerning this member. */
function relevantOwnership(row: StoredEvent, memberId: string) {
  if (row.event.type === 'ownership.seeded') {
    return true;
  }
  return data(row.event)['memberId'] === memberId;
}
/** Keep confirmed ownership consistent with the current membership. */
function roleWithOwnership(state: StoredEvent | undefined, changes: StoredEvent[],
  owners: Set<string>, memberId: string) {
  const memberRole = state ? legacyMemberRole(state.event) : undefined;
  if (owners.has(memberId)) {
    if (!memberRole) {
      throw new Error('Confirmed owner must remain an active member');
    }
    return 'owner';
  }
  const lastChange = changes.at(-1);
  if (lastChange?.event.type === 'ownership.stepped_down' &&
      (!state || lastChange.sequence > state.sequence)) {
    return 'admin';
  }
  if (changes.length && memberRole === 'owner') {
    return 'admin';
  }
  return memberRole ?? '';
}
/**
 * Read one member's saved role and the positions needed to check it again before a write.
 * This never reads the appointment histories of other members.
 */
export async function currentMembership(store: Pick<EventStore, 'readStream'>,
  silo: string, memberId: string,
  fresh?: { include: (...subjects: string[]) => void; deadline: number },
  deadline = fresh?.deadline) {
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

/** Apply the same appointment and step-down rules to full and incremental reads. */
function membershipRole(latest: StoredEvent | undefined, ownership: StoredEvent[],
  confirmations: StoredEvent[], memberId: string) {
  const owners = memberOwnership(ownership, confirmations, memberId);
  /** Select the initial owners and later changes that concern this member. */
  function concernsMember(row: StoredEvent) {
    return relevantOwnership(row, memberId);
  }
  /** Check whether an appointment made this member an owner. One awaiting confirmation does not. */
  function grantsOwnership(row: StoredEvent) {
    if (row.event.type !== 'ownership.transferred') return concernsMember(row);
    const transfer = ownershipTransferredSchema.parse(row.event.data);
    return !transfer.awaitingConfirmation && concernsMember(row);
  }
  const ownershipFacts = ownership.filter(grantsOwnership);
  const role = roleWithOwnership(latest, ownershipFacts, owners, memberId);
  return { role, ownershipFacts };
}

/** Select confirmation events from the member stream. */
function isConfirmation(row: StoredEvent) {
  return row.event.type === 'member.ownership_confirmed';
}

/** Combine the member’s appointments and confirmations in log order. */
function memberOwnership(rows: StoredEvent[], confirmations: StoredEvent[], memberId: string) {
  /** Select only records about this member. */
  function concernsMember(row: StoredEvent) {
    return relevantOwnership(row, memberId);
  }
  const relevant = rows.filter(concernsMember);
  const ordered = [...relevant, ...confirmations];
  /** Order records from different streams by their saved position. */
  function byPosition(left: StoredEvent, right: StoredEvent) {
    return left.sequence - right.sequence;
  }
  ordered.sort(byPosition);
  const owners = new Set<string>();
  const pending = new Map<string, string>();
  for (const row of ordered) {
    const event = row.event;
    if (event.type === 'ownership.seeded') {
      const seed = ownershipSeededSchema.parse(event.data);
      if (seed.ownerIds.includes(memberId)) owners.add(memberId);
    } else if (event.type === 'ownership.transferred') {
      const transfer = ownershipTransferredSchema.parse(event.data);
      recordAppointment(transfer, event.id, owners, pending);
    } else if (event.type === 'member.ownership_confirmed') {
      confirmOwner(event, pending, owners);
    } else if (event.type === 'ownership.stepped_down') {
      owners.delete(memberId);
    }
  }
  return owners;
}

type Admission = {
  joined?: StoredEvent;
  latest?: StoredEvent;
  confirmations: StoredEvent[];
};

/** Keep each person's appointments together, so that one lookup need not read everyone's. */
type OwnershipChanges = {
  /** Keep the event that named the first owners. */
  seed?: StoredEvent;
  /** List the appointments and step-downs for each member. */
  byMember: Map<string, StoredEvent[]>;
  /** Count the saved changes so that memory use stays limited. */
  size: number;
};

/** Keep the latest admission separately because later role changes omit sign-in details. */
function saveAdmission(state: Admission, row: StoredEvent) {
  if (!isMemberState(row)) return;
  if (row.event.type === 'member.joined' || row.event.type === 'silo.owner_bootstrapped') {
    state.joined = row;
  }
  if (isConfirmation(row)) state.confirmations.push(row);
  state.latest = row;
}

/** Index appointments once per silo so one person never has to replay other appointments. */
function saveOwnership(state: OwnershipChanges, row: StoredEvent) {
  const event = row.event;
  if (event.type === 'ownership.seeded') {
    ownershipSeededSchema.parse(event.data);
    state.seed = row;
    return;
  }
  const change = event.type === 'ownership.transferred'
    ? ownershipTransferredSchema.parse(event.data) : ownershipSteppedDownSchema.parse(event.data);
  const rows = state.byMember.get(change.memberId) ?? [];
  rows.push(row);
  state.byMember.set(change.memberId, rows);
  state.size += 1;
}

/** Start a member without an admission or a confirmed appointment. */
function emptyAdmission(): Admission {
  return { confirmations: [] };
}

/** Start the ownership index before its first seed. */
function emptyOwnership(): OwnershipChanges {
  return { byMember: new Map(), size: 0 };
}

/** Count confirmations separately from the two fixed member records. */
function confirmationCount(state: Admission) {
  return state.confirmations.length;
}

/** Limit all cached appointments together, including former owners. */
function changeCount(state: OwnershipChanges) {
  return state.size;
}

/** Cache how each member joined and their latest role. */
const admissions: SummaryKind<Admission> = {
  name: 'member-admission', keep: 256, empty: emptyAdmission, add: saveAdmission,
  budget: { limit: 8192, size: confirmationCount },
};
/** Cache the ownership changes of each silo. */
const appointments: SummaryKind<OwnershipChanges> = {
  name: 'member-appointments', keep: 8, empty: emptyOwnership, add: saveOwnership,
  budget: { limit: 16384, size: changeCount },
};

/** Copy the confirmation list before the next read can add another appointment. */
function copyAdmission(state: Admission) {
  return { ...state, confirmations: [...state.confirmations] };
}

/** Read the current role and joining decision without granting any permission. */
export async function currentAdmission(store: Pick<EventStore, 'clock' | 'readStream'>,
  silo: string, memberId: string, deadline: number) {
  const member = await readStreamSummary(store, silo, `member-${memberId}`, admissions,
    deadline, copyAdmission);
  /**
   * Copy the ownership changes needed for this member's admission. Ownership is read second, so
   * every confirmation has its earlier appointment available.
   */
  function select(state: OwnershipChanges) {
    const changes = state.byMember.get(memberId) ?? [];
    const ownership = state.seed ? [state.seed, ...changes] : changes;
    const facts = membershipRole(member.latest, ownership, member.confirmations, memberId);
    return { role: facts.role, joined: member.joined };
  }
  return readStreamSummary(store, silo, ownershipSubject(silo), appointments, deadline, select);
}

/** Read the complete owner set only for operations that need every owner. */
export async function currentOwnershipMembership(store: Pick<EventStore, 'readStream'>,
  silo: string, memberId: string, deadline = performance.now() + 10_000,
  checkedMembership?: Awaited<ReturnType<typeof currentMembership>>) {
  const membership = checkedMembership ?? await currentMembership(
    store, silo, memberId, undefined, deadline);
  const confirmations = [...membership.confirmations];
  const appointmentIds = new Set<string>();
  for (const row of membership.ownership) {
    if (row.event.type === 'ownership.transferred') appointmentIds.add(row.event.id);
  }
  /** Match the confirmation to a saved appointment. */
  function confirmsSavedRequest(row: StoredEvent) {
    if (!isConfirmation(row)) return false;
    const confirmed = ownershipConfirmedSchema.parse(row.event.data);
    return appointmentIds.has(confirmed.appointmentId);
  }
  const readMembers = new Set([memberId]);
  for (const row of membership.ownership) {
    if (row.event.type !== 'ownership.transferred') continue;
    const transfer = ownershipTransferredSchema.parse(row.event.data);
    if (!transfer.awaitingConfirmation || readMembers.has(transfer.memberId)) continue;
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
export function ownershipSeedHandler(store: EventStore) {
  /** Use the installation event to start the existing ownership check. */
  async function seed(event: Parameters<ReturnType<typeof registerHandler>['handle']>[0]) {
    await seedOwnership(store, event.silo);
  }
  return registerHandler('seed-ownership', seed);
}
