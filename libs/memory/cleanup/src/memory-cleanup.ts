/** @file Confirm that old keys and searchable content are gone before recording cleanup. */
import { setImmediate } from 'node:timers/promises';
import { isDeepStrictEqual } from 'node:util';

import type { StoredEvent } from '@opencrane/event-store/contract';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { AppendStatus } from '@opencrane/event-store-receipts';
import { HandlerQueue } from '@opencrane/events/handlers';
import {
  memoryForgottenEventSchema,
  memoryCorrectedEventSchema,
  memoryCleanupRecordedEventSchema,
  memoryCleanupRecordedDataSchema,
  type MemoryIdentity,
} from '@opencrane/events-memory-records';
import { sha256HexOfJson } from '@opencrane/events-digest';
import { EventSource as EventOrigin, PrincipalKind } from '@opencrane/events-envelope';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { MemoryChangeEventType } from '@opencrane/events-memory-changes';
import type { HandlerRuntime } from '@opencrane/handlers-queue';
import { registerHandler } from '@opencrane/handlers/registration';
import type { Handler } from '@opencrane/handlers/queue.types';
import { memoryIdentity, MemoryKeyStatus, type memoryKeys } from '@opencrane/projections-memory-key-custody';
import { memoryErasureHistory } from '@opencrane/projections-memory-key-custody/erasure';
import { readEvents, type EventSource } from '@opencrane/projections/runner';
import type { Query } from '@opencrane/projections/db';

const cleanupFields = memoryCleanupRecordedDataSchema.shape;
const outcomes = cleanupFields.outcome.enum;
const failureCodes = cleanupFields.failureCode.unwrap().enum;
const readTimeoutMs = 10_000;
const appendTimeoutMs = 2_000;
const recoveryBatchSize = 256;
const deletionsPerTurn = 16;
const failedJob = 'failed';
const erasedContent = 'erased';
const clearedField = '';

type Outcome = typeof outcomes[keyof typeof outcomes];
type Keys = ReturnType<typeof memoryKeys>;
type MemoryChange = ReturnType<typeof memoryForgottenEventSchema.parse> |
  ReturnType<typeof memoryCorrectedEventSchema.parse>;

/** Allow cleanup only for a saved correction or deletion. */
function parseChange(event: EventEnvelope)
{
  if (event.type === MemoryChangeEventType.Corrected) {
    return memoryCorrectedEventSchema.parse(event);
  }
  return memoryForgottenEventSchema.parse(event);
}

/** Match a receipt to the change and owner before skipping work. */
function recordedFor(event: EventEnvelope, saved: MemoryChange, outcome: Outcome)
{
  if (event.type !== MemoryChangeEventType.CleanupRecorded || !('schemaVersion' in saved.data))
    return false;
  const record = memoryCleanupRecordedEventSchema.parse(event);
  return record.data.outcome === outcome &&
    record.data.changeId === saved.id && record.data.scopeId === saved.data.scopeId &&
    record.data.scopeKind === saved.data.scopeKind && record.data.ownerId === saved.data.ownerId;
}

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

/** Select old revisions and temporary copies without removing a replacement. */
function cleanupIdentities(
  rows: StoredEvent[],
  hidden: Set<string>,
  superseded: Map<string, number>,
)
{
  const identities: MemoryIdentity[] = [];
  const latest = new Map<string, MemoryIdentity>();
  for (const row of rows) {
    if (row.event.type !== MemoryChangeEventType.Written &&
        row.event.type !== MemoryChangeEventType.Corrected) {
      continue;
    }
    const identity = memoryIdentity(row.event);
    if (!identity)
      throw new Error('Memory cleanup requires recorded ownership');
    if (hidden.has(identity.memoryId) ||
        identity.revision <= (superseded.get(identity.memoryId) ?? 0)) {
      identities.push(identity);
    }
    if (!hidden.has(identity.memoryId))
      continue;
    const previous = latest.get(identity.memoryId);
    if (!previous || previous.revision < identity.revision) {
      latest.set(identity.memoryId, identity);
    }
  }
  const candidates: MemoryIdentity[] = [];
  for (const identity of latest.values()) {
    // Close the one next-revision slot too, including temporary copies left by a crash.
    const candidate = { ...identity, revision: identity.revision + 1 };
    candidates.push(candidate);
  }
  return { identities, candidates };
}

/** Check each deletion and give other jobs time to run during a large cleanup. */
async function destroyKeys(keys: Keys, identities: MemoryIdentity[], committed: boolean)
{
  let processed = 0;
  for (const identity of identities) {
    if (committed && keys.status(identity) === MemoryKeyStatus.Missing) {
      throw new Error('Memory custody unavailable');
    }
    keys.delete(identity);
    if (keys.status(identity) !== MemoryKeyStatus.Destroyed) {
      throw new Error('Memory deletion was not verified');
    }
    if (++processed % deletionsPerTurn === 0)
      await setImmediate();
  }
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

/** Restore missing jobs separately from failed jobs that still have a queue id. */
async function restoreCleanupBatch(
  runtime: HandlerRuntime,
  handler: Handler,
  batch: MemoryChange[],
  completed: Set<string>,
): Promise<number>
{
  const failedOriginals: { event: MemoryChange; id: string }[] = [];
  let queued = 0;
  /** Check the original job and receipt together before adding a missing job. */
  async function enqueuePending(tx: Query)
  {
    for (const event of batch) {
      const existing = await tx.query<{ id: string; state: string }>(
        "SELECT id, state FROM pgboss.job " +
        "WHERE name=$1 AND data->>'id'=$2 LIMIT 1",
        [HandlerQueue.CleanupMemory, event.id],
      );
      const receipt = await tx.query(
        'SELECT 1 FROM handler_receipts WHERE handler=$1 AND event_id=$2',
        [HandlerQueue.CleanupMemory, event.id],
      );
      const original = existing.rows[0];
      if (original?.state === failedJob) {
        const retry = { event, id: original.id };
        failedOriginals.push(retry);
        continue;
      }
      if (receipt.rows.length || original || completed.has(event.id))
        continue;
      await runtime.enqueue(handler, event, tx);
      queued += 1;
    }
  }
  await runtime.options.db.transaction(enqueuePending);
  const retryOptions = { resetRetries: true };
  for (const original of failedOriginals) {
    // Report after the SQL transaction, so the event store can append one outcome.
    await runtime.reportFailedOriginal(handler, original.event, original.id);
    // Retry the original in place so later changes cannot pass it or stay blocked after repair.
    // Let the handler reuse a saved completion if the earlier attempt lost its queue commit.
    await runtime.replay(handler.name, original.id, retryOptions);
    queued += 1;
  }
  return queued;
}

/** Keep the receipt until a failed job can finish without deleting keys twice. */
function rememberCompletion(
  event: EventEnvelope,
  changes: Map<string, MemoryChange>,
  failedChanges: Set<string>,
  completed: Set<string>,
): void
{
  const result = memoryCleanupRecordedEventSchema.parse(event);
  const changeId = result.data.changeId;
  const original = changes.get(changeId);
  if (!original || !recordedFor(event, original, outcomes.completed))
    return;
  if (failedChanges.has(changeId)) {
    // Keep the saved completion until the failed queue commit has been retried.
    completed.add(changeId);
  } else {
    changes.delete(changeId);
  }
}

/** Restore missing jobs and retry failed cleanup before the dispatcher starts its workers. */
export async function recoverMemoryCleanup(
  runtime: HandlerRuntime,
  source: EventSource,
  checkpoint: number,
): Promise<number>
{
  /** Skip recovery when this dispatcher does not run Memory cleanup. */
  function isCleanup(candidate: typeof runtime.options.handlers[number])
  {
    return candidate.name === HandlerQueue.CleanupMemory;
  }
  const handler = runtime.options.handlers.find(isCleanup);
  if (!handler)
    return 0;
  const cleanupHandler = handler;
  const failedJobs = await runtime.options.db.query<{ event_id: string }>(
    "SELECT data->>'id' AS event_id FROM pgboss.job WHERE name=$1 AND state=$2",
    [HandlerQueue.CleanupMemory, failedJob],
  );
  const failedChanges = new Set<string>();
  for (const job of failedJobs.rows)
    failedChanges.add(job.event_id);
  const changes = new Map<string, MemoryChange>();
  const completed = new Set<string>();
  const head = await source.head();
  if (head < checkpoint)
    throw new Error('Cleanup recovery checkpoint exceeds history');
  for (let start = 1; start <= head; start += recoveryBatchSize) {
    const end = Math.min(start + recoveryBatchSize - 1, head);
    for await (const row of readEvents(source, start, end)) {
      const event = row.event;
      if (event.silo !== runtime.options.silo)
        throw new Error('Cleanup recovery silo mismatch');
      if (event.type === MemoryChangeEventType.Forgotten ||
          event.type === MemoryChangeEventType.Corrected) {
        const saved = parseChange(event);
        if (!('schemaVersion' in saved.data))
          continue;
        if (row.sequence <= checkpoint) {
          changes.set(event.id, saved);
        }
      }
      if (event.type === MemoryChangeEventType.CleanupRecorded) {
        rememberCompletion(event, changes, failedChanges, completed);
      }
    }
  }
  const saved = [...changes.values()];
  let queued = 0;
  for (let start = 0; start < saved.length; start += recoveryBatchSize) {
    const batch = saved.slice(start, start + recoveryBatchSize);
    queued += await restoreCleanupBatch(runtime, cleanupHandler, batch, completed);
  }
  return queued;
}
