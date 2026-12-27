/** @file Confirm that old keys and searchable content are gone before recording cleanup. */
import { isDeepStrictEqual } from 'node:util';

import type { StoredEvent } from '@opencrane/event-store/contract';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { AppendStatus } from '@opencrane/event-store-receipts';
import { HandlerQueue } from '@opencrane/events/handlers';
import {
  memoryCleanupRecordedEventSchema, type memoryCleanupRecordedDataSchema,
} from '@opencrane/events-memory-records';
import { sha256HexOfJson } from '@opencrane/events-digest';
import { EventSource as EventOrigin, PrincipalKind } from '@opencrane/events-envelope';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { MemoryChangeEventType } from '@opencrane/events-memory-changes';
import { registerHandler } from '@opencrane/handlers/registration';
import { memoryErasureHistory } from '@opencrane/projections-memory-key-custody/erasure';
import type { Query } from '@opencrane/projections/db';

import { cleanupFields, outcomes, parseChange, recordedFor } from './cleanup-changes.logic.ts';
import { cleanupIdentities, destroyKeys } from './key-removal.procedure-step.ts';
import type { Keys, MemoryChange } from './models/cleanup.model.ts';
import type { Outcome } from './models/cleanup-outcome.model.ts';

const failureCodes = cleanupFields.failureCode.unwrap().enum;
const readTimeoutMs = 10_000;
const appendTimeoutMs = 2_000;

const erasedContent = 'erased';
const clearedField = '';

/** Require the original saved target before trusting a queued job. */
async function cleanupHistory(store: EventStore, trigger: EventEnvelope)
{
  const saved = parseChange(trigger);
  if (!('schemaVersion' in saved.data)) {
    throw new Error('Memory cleanup requires a version-1 change');
  }
  const rows: StoredEvent[] = [];
  let original: MemoryChange | undefined;
  let completed = false;
  let unavailable = false;
  const deadline = performance.now() + readTimeoutMs;
  for await (const row of store.readStream(saved.subject, 1, deadline)) {
    if (row.event.silo !== saved.silo || row.event.subject !== saved.subject) {
      throw new Error('Unsupported memory cleanup history');
    }
    rows.push(row);
    if (row.event.id === saved.id && row.event.type === saved.type) {
      original = parseChange(row.event);
    }
    if (recordedFor(row.event, saved, outcomes.completed))
      completed = true;
    if (recordedFor(row.event, saved, outcomes.unavailable))
      unavailable = true;
  }
  // Require the saved deletion target. A queue message cannot choose another fact.
  if (!original || !isDeepStrictEqual(original, saved)) {
    throw new Error('Memory change was not saved');
  }
  return { saved, data: saved.data, rows, completed, unavailable };
}

/** Give each outcome a stable id so a lost reply cannot duplicate a receipt. */
function cleanupRecord(saved: MemoryChange, outcome: Outcome)
{
  const target = saved.data;
  if (!('schemaVersion' in target)) {
    throw new Error('Memory change needs recorded ownership');
  }
  const reference = [saved.silo, saved.id, MemoryChangeEventType.CleanupRecorded];
  if (outcome === outcomes.unavailable)
    reference.push(outcomes.unavailable);
  const id = sha256HexOfJson(reference);
  const data: ReturnType<typeof memoryCleanupRecordedDataSchema.parse> = {
    schemaVersion: cleanupFields.schemaVersion.value,
    scopeId: target.scopeId,
    scopeKind: target.scopeKind,
    ownerId: target.ownerId,
    changeId: saved.id,
    outcome,
  };
  if (outcome === outcomes.unavailable) {
    data.failureCode = failureCodes.retry_exhausted;
  }
  const now = new Date();
  const event = {
    id,
    commandId: id,
    type: MemoryChangeEventType.CleanupRecorded,
    source: EventOrigin.Worker,
    subject: saved.subject,
    silo: saved.silo,
    time: now.toISOString(),
    principal: { kind: PrincipalKind.System, id: EventOrigin.Worker },
    correlation: {},
    data,
  };
  return memoryCleanupRecordedEventSchema.parse(event);
}

/** Save the result only if the checked history has not changed. */
async function appendRecord(
  store: EventStore,
  saved: MemoryChange,
  outcome: Outcome,
  sequence: number,
)
{
  const event = cleanupRecord(saved, outcome);
  const command = { event, expectedSequence: sequence, historyChecked: true as const,
    deadline: performance.now() + appendTimeoutMs };
  const result = await store.append(command);
  if (result.status !== AppendStatus.Appended)
    throw new Error('Memory cleanup result was not saved');
}

/** Wait for the read tables to catch up and verify removal before reporting success. */
async function verifySearchRemoval(
  db: Query,
  state: Awaited<ReturnType<typeof cleanupHistory>>,
  hidden: Set<string>,
  superseded: Map<string, number>,
  sequence: number,
)
{
  const silo = state.saved.silo;
  const scopeId = state.data.scopeId;
  const checkpoint = await db.query<{ sequence: string }>(
    "SELECT sequence FROM projection_checkpoints WHERE name='memory'",
  );
  if (Number(checkpoint.rows[0]?.sequence ?? -1) < sequence) {
    throw new Error('Memory projection is behind cleanup');
  }
  const affected = new Set([...hidden, ...superseded.keys()]);
  const result = await db.query<{ memory_id: string; revision: string;
    content_status: string; search_text: string | null;
    search_vector: string | null; ciphertext: string; key_id: string }>(
    `SELECT memory_id, revision, content_status, search_text, search_vector, ciphertext, key_id
      FROM memory_facts
      WHERE silo=$1 AND scope_id=$2 AND memory_id=ANY($3::text[])`,
    [silo, scopeId, [...affected]],
  );
  if (result.rows.length !== affected.size) {
    throw new Error('Memory removal has not been projected');
  }
  for (const row of result.rows) {
    if (!hidden.has(row.memory_id)) {
      if (Number(row.revision) <= (superseded.get(row.memory_id) ?? 0)) {
        throw new Error('Superseded memory remains projected');
      }
      continue;
    }
    if (row.content_status !== erasedContent || row.search_text !== null ||
        row.search_vector !== null ||
        row.ciphertext !== clearedField || row.key_id !== clearedField) {
      throw new Error('Memory search removal was not verified');
    }
  }
}

/** Run cleanup in the dispatcher with a separate connection to the content database. */
export function memoryCleanupHandler(store: EventStore, keys: Keys, contentDb: Query)
{
  /** Check the saved change before removing keys and confirming the result. */
  async function cleanup(trigger: EventEnvelope)
  {
    const state = await cleanupHistory(store, trigger);
    if (state.completed)
      return;
    const erasure = await memoryErasureHistory(state.rows);
    const hidden = erasure.hidden(state.saved.silo, state.data.scopeId);
    const superseded = erasure.superseded(state.saved.silo, state.data.scopeId);
    const targets = cleanupIdentities(state.rows, hidden, superseded);
    await destroyKeys(keys, targets.identities, true);
    await destroyKeys(keys, targets.candidates, false);
    const sequence = state.rows.at(-1)?.sequence ?? 0;
    await verifySearchRemoval(contentDb, state, hidden, superseded, sequence);
    // Refuse completion if content moved after the checked history. Retry from events.
    await appendRecord(store, state.saved, outcomes.completed, sequence);
  }
  /** Report exhausted retries only once and never after a saved completion. */
  async function exhausted(trigger: EventEnvelope): Promise<boolean>
  {
    const state = await cleanupHistory(store, trigger);
    if (state.completed || state.unavailable)
      return false;
    const sequence = state.rows.at(-1)?.sequence ?? 0;
    await appendRecord(store, state.saved, outcomes.unavailable, sequence);
    return true;
  }
  return { ...registerHandler(HandlerQueue.CleanupMemory, cleanup), exhausted };
}
