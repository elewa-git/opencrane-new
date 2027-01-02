/**
 * @file Withdraw the grants of a member who has left, including those of their personal assistants.
 *
 * This runs after a reviewed removal. Each change has a fixed id, so that a retry continues where
 * the last attempt stopped.
 */
import { sha256HexOfJson } from '@opencrane/events-digest';
import { assistantCreatedDataSchema } from '@opencrane/events-agents';
import { grantGivenDataSchema, grantRevokedDataSchema } from '@opencrane/events-grants';
import { memberRemovedDataSchema } from '@opencrane/events-people-membership';
import type { EventPayload } from '@opencrane/events-definitions/types';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { StoredEvent } from '@opencrane/event-store/contract';
import {
  inventoryCategoryPositions, inventoryIndexState, readInventoryReferences,
} from '@opencrane/projections-people-members/inventory';
import type { Query } from '@opencrane/projections/db';

const categories = ['team', 'assistant', 'grant'];
/** Record these changes as made by the background worker instead of a person. */
const actor = 'opencrane-worker';
/**
 * Describe one event to append during cleanup. The type and data become the saved event, and the
 * resource gives a retry the same event id.
 */
type Change = { type: string; resource: string; data: EventPayload };

/** Read one stream within the departure deadline and reject unrelated or excessive history. */
async function readHistory(store: EventStore, subject: string, silo: string, deadline: number) {
  const rows: StoredEvent[] = [];
  for await (const row of store.readStream(subject, 1, deadline)) {
    if (row.event.silo !== silo || row.event.subject !== subject || rows.length >= 10_000) {
      throw new Error('Departure history unavailable');
    }
    rows.push(row);
  }
  return rows;
}

/** Require a saved, reviewed removal that later membership events have not superseded. */
async function savedDeparture(store: EventStore, trigger: EventEnvelope, deadline: number) {
  const data = memberRemovedDataSchema.parse(trigger.data);
  // Leave historical removals alone: they did not bind cleanup to a reviewed departure.
  if (!data.reviewRevision) return;
  if (trigger.type !== 'member.removed' || trigger.subject !== `member-${data.memberId}`) {
    throw new Error('Departure removal mismatch');
  }
  const rows = await readHistory(store, trigger.subject, trigger.silo, deadline);
  let found = false;
  for (const row of rows) {
    if (row.event.id === trigger.id) {
      found = JSON.stringify(row.event.data) === JSON.stringify(data);
    } else if (found && ['member.joined', 'member.removed', 'silo.owner_bootstrapped']
      .includes(row.event.type)) {
      throw new Error('Departure membership changed');
    }
  }
  if (!found) throw new Error('Departure removal was not saved');
  return { memberId: data.memberId, position: rows.at(-1)!.sequence };
}

/** Reject stale or partial inventory before using its groups, assistants and grants. */
async function cleanupInputs(store: EventStore, db: Query, trigger: EventEnvelope,
  memberId: string, deadline: number) {
  const indexed = await inventoryCategoryPositions(db, trigger.silo);
  if (!indexed.backfilled) throw new Error('Departure inventory unavailable');
  for (const category of categories) {
    const subject = `${category}-*`;
    const position = await store.head(subject, deadline);
    if (position !== (indexed.positions[subject] ?? 0)) {
      throw new Error('Departure inventory is behind');
    }
  }
  const inputs = await readInventoryReferences(db, trigger.silo, memberId);
  if (!inputs.complete) throw new Error('Departure inventory exceeds limits');
  const histories = new Map<string, StoredEvent[]>();
  let count = 0;
  for (const reference of inputs.references) {
    const category = reference.subject.split('-')[0]!;
    if (!categories.includes(category)) continue;
    const rows = await readHistory(store, reference.subject, trigger.silo, deadline);
    count += rows.length;
    if (count > 10_000) throw new Error('Departure inventory exceeds limits');
    histories.set(reference.subject, rows);
  }
  const current = await inventoryIndexState(db);
  if (!current.backfilled || current.generation !== indexed.generation) {
    throw new Error('Departure inventory changed');
  }
  for (const category of categories) {
    const subject = `${category}-*`;
    if (await store.head(subject, deadline) !== (indexed.positions[subject] ?? 0)) {
      throw new Error('Departure inventory changed');
    }
  }
  return histories;
}

/** Limit cleanup to personal assistants owned by the departing member. */
function personalAssistants(histories: Map<string, StoredEvent[]>, memberId: string) {
  const assistants = new Set<string>();
  for (const rows of histories.values()) {
    for (const { event } of rows) {
      if (event.type !== 'assistant.created') continue;
      const data = assistantCreatedDataSchema.parse(event.data);
      if (data.kind === 'personal' && data.ownerId === memberId) {
        assistants.add(data.assistantId);
      }
    }
  }
  return assistants;
}

/** Revoke only outstanding grants for this member and their personal assistants. */
function grantChanges(rows: StoredEvent[], memberId: string, assistants: Set<string>) {
  const changes = new Map<string, Change>();
  for (const { event } of rows) {
    if (!event.type.startsWith('grant.')) continue;
    let grant;
    if (event.type === 'grant.given') grant = grantGivenDataSchema.parse(event.data);
    else grant = grantRevokedDataSchema.parse(event.data);
    const kinds = grant.granteeKind ? [grant.granteeKind] : ['member', 'assistant'];
    for (const kind of kinds) {
      const personal = kind === 'assistant' && assistants.has(grant.granteeId);
      const direct = kind === 'member' && grant.granteeId === memberId;
      if (!personal && !direct) continue;
      const resource = JSON.stringify([grant.resourceType, grant.resourceId, kind, grant.granteeId]);
      if (event.type === 'grant.revoked') {
        changes.delete(resource);
      } else {
        const data = { resourceType: grant.resourceType, resourceId: grant.resourceId,
          granteeKind: kind, granteeId: grant.granteeId, revokedBy: actor };
        changes.set(resource, { type: 'grant.revoked', resource, data });
      }
    }
  }
  return [...changes.values()];
}

/** Skip saved changes and recheck the removal before each conditional append. */
async function appendChanges(store: EventStore, trigger: EventEnvelope, position: number,
  subject: string, rows: StoredEvent[], changes: Change[], deadline: number, now: () => number) {
  let expectedSequence = rows.at(-1)?.sequence ?? 0;
  for (const change of changes) {
    const id = cleanupId(trigger, change.type, subject, change.resource);
    /** Recognise a change even if its previous acknowledgement was lost. */
    function alreadySaved(row: StoredEvent) {
      return row.event.id === id;
    }
    if (rows.some(alreadySaved)) continue;
    if (await store.head(trigger.subject, deadline) !== position) {
      throw new Error('Departure membership changed');
    }
    const event: EventEnvelope = { id, commandId: id, type: change.type, subject,
      silo: trigger.silo, source: actor, principal: { kind: 'system', id: actor },
      time: new Date(now()).toISOString(), correlation: {}, data: change.data };
    const command = { event, expectedSequence, historyChecked: true as const, deadline };
    const result = await store.append(command);
    if (result.status !== 'appended') throw new Error('Departure change was not saved');
    expectedSequence = result.sequence;
    rows.push({ event, sequence: result.sequence });
  }
}

/** Give each resource the same change ID on delivery and retry. */
function cleanupId(trigger: EventEnvelope, type: string, subject: string, resource: string) {
  return sha256HexOfJson([trigger.silo, trigger.id, type, subject, resource]);
}

export {
  actor, type Change, readHistory, savedDeparture, cleanupInputs, personalAssistants,
  grantChanges, appendChanges, cleanupId,
};
