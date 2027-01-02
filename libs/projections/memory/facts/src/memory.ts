/**
 * @file Replay Memory events into the facts that people and assistants can search.
 *
 * Workers run this projection. It decrypts and checks each event before the transaction opens, and
 * refuses a Memory event that it does not know how to apply.
 */
import { parseEventByType } from '@opencrane/events/parse';
import { MemoryChangeEventType } from '@opencrane/events-memory-changes';
import {
  memoryValueEventSchema, type MemoryIdentity, memoryForgottenEventSchema,
  memoryForgottenDataSchema, MaintenanceEventType,
} from '@opencrane/events-memory-records';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { memoryTextSchema } from '@opencrane/events-memory-text';
import type { Query } from '@opencrane/projections/db';
import type { Projection } from '@opencrane/projections/models/projection';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { memoryErasureHistory } from '@opencrane/projections-memory-key-custody/erasure';
import { memoryIdentity } from '@opencrane/projections-memory-key-custody';

import { hideMemoryFacts, writeMemory } from './memory-writes.infra.ts';
import { MemoryChange, MemoryContent } from './models/memory-write.model.ts';
import { prepareMaintenance } from './maintenance-records.infra.ts';
import { create, drop } from './memory-tables.infra.ts';

/** Save nothing for an event that does not change facts, but still advance the position. */
function ignored(): Promise<void> {
  return Promise.resolve();
}

/** Refuse a saved event that does not match its definition. */
function checkedEvent(envelope: EventEnvelope) {
  const checked = parseEventByType(envelope);
  if (!checked.success) {
    throw new Error('Invalid saved memory event');
  }
  return checked.event;
}

/** Stop a caller that skips the runner, because the text could not have been checked. */
function requiresPreparation(): Promise<void> {
  return Promise.reject(new Error('Memory projection requires ProjectionRunner preparation'));
}

/** Keep the direct erasure distinct from the copies it makes unusable. */
function prepareForgotten(envelope: EventEnvelope,
  erasure: Awaited<ReturnType<typeof memoryErasureHistory>> | undefined)
{
  const saved = memoryForgottenEventSchema.parse(envelope);
  if (!('schemaVersion' in saved.data) || !erasure) {
    throw new Error('Memory change is not supported by this projection yet');
  }
  const data = memoryForgottenDataSchema.parse(saved.data);
  const hidden = [...erasure.hidden(saved.silo, data.scopeId)];
  /** Hide the complete set of affected facts and record the request together. */
  async function applyForgotten(db: Query, _event: EventEnvelope, position: number)
  {
    await hideMemoryFacts(db, saved.silo, data.scopeId, hidden);
    await db.query(`UPDATE memory_facts SET revision=$4, forgotten=TRUE
      WHERE silo=$1 AND scope_id=$2 AND memory_id=$3`,
      [saved.silo, data.scopeId, data.memoryId, data.revision]);
    const change = [saved.silo, data.scopeId, saved.id, saved.commandId ?? null,
      saved.principal?.kind ?? null, saved.principal?.id ?? null, data.memoryId,
      data.revision, MemoryChange.Forgotten, position, saved.time];
    await db.query('INSERT INTO memory_changes VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',
      change);
  }
  return applyForgotten;
}

/** Refuse a correction in the older format, because it does not say what it replaces. */
function checkedMemoryValue(envelope: EventEnvelope)
{
  const saved = memoryValueEventSchema.parse(checkedEvent(envelope));
  if (saved.type === MemoryChangeEventType.Corrected && !('schemaVersion' in saved.data)) {
    throw new Error('Memory change is not supported by this projection yet');
  }
  return saved;
}

/** Say why a memory must stay hidden, if it was erased or replaced later in the history. */
function hiddenStatus(identity: MemoryIdentity | null,
  erasure: Awaited<ReturnType<typeof memoryErasureHistory>> | undefined): MemoryContent | undefined
{
  if (!identity || !erasure) {
    return undefined;
  }
  const hidden = erasure.hidden(identity.silo, identity.scopeId);
  if (hidden.has(identity.memoryId)) {
    return MemoryContent.Erased;
  }
  const superseded = erasure.superseded(identity.silo, identity.scopeId);
  if (identity.revision <= (superseded.get(identity.memoryId) ?? 0)) {
    return MemoryContent.Superseded;
  }
  return undefined;
}

/** Give replay only decryption access, so it cannot create or delete a revision key. */
export function memoryProjection(custody: {
  decrypt(identity: MemoryIdentity, value: { ciphertext: string; keyId: string }):
    string | null | Promise<string | null>;
}): Projection
{
  let erasure: Awaited<ReturnType<typeof memoryErasureHistory>> | undefined;
  /** Find every erased and replaced memory first, so replay never restores its text. */
  async function inspectHistory(events: AsyncIterable<StoredEvent>)
  {
    erasure = await memoryErasureHistory(events);
  }
  /** Resolve keys and validate Memory events before opening a database transaction. */
  async function prepare(envelope: EventEnvelope): Promise<Projection['apply']>
  {
    if (envelope.type === MemoryChangeEventType.CleanupRecorded) {
      checkedEvent(envelope);
      return ignored;
    }
    if (envelope.type === MaintenanceEventType.Bound ||
      envelope.type === MaintenanceEventType.Recorded) {
      return prepareMaintenance(envelope);
    }
    if (envelope.type === MemoryChangeEventType.Forgotten) {
      return prepareForgotten(envelope, erasure);
    }
    if (envelope.type !== MemoryChangeEventType.Written &&
        envelope.type !== MemoryChangeEventType.Corrected) {
      if (envelope.type.startsWith('memory.')) {
        throw new Error('Memory change is not supported by this projection yet');
      }
      return ignored;
    }
    const parsed = checkedMemoryValue(envelope);
    const identity = memoryIdentity(parsed);
    const data = parsed.data;
    let text: string | null = null;
    let status: MemoryContent = MemoryContent.Quarantined;
    const prohibition = hiddenStatus(identity, erasure);
    if (prohibition) {
      status = prohibition;
    } else if (identity !== null) {
      text = await custody.decrypt(identity, data);
      if (text !== null)
        text = text.normalize('NFC');
      status = MemoryContent.Available;
      if (text === null) {
        status = MemoryContent.Unavailable;
      } else if (!memoryTextSchema.safeParse(text).success) {
        text = null;
        status = MemoryContent.Quarantined;
      }
    }
    /** Save the fact and remove any dependent text before advancing the checkpoint. */
    async function apply(db: Query, _event: EventEnvelope, position: number): Promise<void>
    {
      await writeMemory(db, parsed, text, status, position);
      if (identity && erasure) {
        const affected = [...erasure.hidden(identity.silo, identity.scopeId)];
        await hideMemoryFacts(db, identity.silo, identity.scopeId, affected);
      }
    }
    return apply;
  }
  return { name: 'memory', create, drop, inspectHistory, prepare, apply: requiresPreparation };
}

/** Read only one silo and scope; callers must check permission before using this query. */
export async function readMemoryFactIds(
  db: Query, silo: string, scopeId: string, search?: string,
): Promise<{ memory_id: string }[]>
{
  const parameters = [silo, scopeId];
  let searchClause = '';
  if (search !== undefined) {
    parameters.push(search);
    searchClause = " AND search_vector @@ to_tsquery('simple', $3)";
  }
  const result = await db.query<{ memory_id: string }>(`SELECT memory_id FROM memory_facts
    WHERE silo=$1 AND scope_id=$2 AND content_status='${MemoryContent.Available}'${searchClause}
    ORDER BY position, memory_id`, parameters);
  return result.rows;
}
