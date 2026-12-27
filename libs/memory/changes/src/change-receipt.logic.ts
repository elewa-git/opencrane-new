/** @file Show a requester whether a correction or deletion was accepted and fully cleaned up. */
import type { StoredEvent } from '@opencrane/event-store/contract';
import { MemoryChangeEventType } from '@opencrane/events-memory-changes';
import {
  memoryCleanupRecordedDataSchema, memoryForgottenEventSchema, memoryCleanupRecordedEventSchema,
  memoryCorrectedEventSchema,
} from '@opencrane/events-memory-records';
import { MemoryConflict } from '@opencrane/memory-history/conflict';
import { memoryReferences } from '@opencrane/memory-recorded-facts/memory-lineage';
import { eventOnly, RevisionStatus } from '@opencrane/memory-recorded-facts/memory-lineage.types';
import { memoryKeys } from '@opencrane/projections-memory-key-custody';
import { MemoryReadStatus } from '@opencrane/protocol-memory-reads/values';
import {
  MemoryChangeOperation, MemoryChangeOutcome, MemoryCleanupStatus,
} from '@opencrane/protocol-memory-receipts/values';

import type { ChangeAudience } from './commands.types.ts';

const cleanupOutcomes = memoryCleanupRecordedDataSchema.shape.outcome.enum;
type CleanupStatus = typeof MemoryCleanupStatus[keyof typeof MemoryCleanupStatus];

/** Read the saved change and refuse revisions without the required identity fields. */
function changeEvent(row: StoredEvent)
{
  const saved = row.event.type === MemoryChangeEventType.Corrected
    ? memoryCorrectedEventSchema.parse(row.event) : memoryForgottenEventSchema.parse(row.event);
  if (!('schemaVersion' in saved.data)) {
    throw new MemoryConflict();
  }
  return { ...saved, data: saved.data };
}

/** Look for a later cleanup of this exact change in the same scope. */
function cleanupReceipt(saved: ReturnType<typeof changeEvent>, rows: StoredEvent[], sequence: number)
{
  const data = saved.data;
  let cleanupStatus: CleanupStatus = MemoryCleanupStatus.Pending;
  let forgottenAt: string | undefined;
  for (const record of rows) {
    if (record.sequence <= sequence || record.event.type !== MemoryChangeEventType.CleanupRecorded) {
      continue;
    }
    const cleanup = memoryCleanupRecordedEventSchema.parse(record.event);
    const details = cleanup.data;
    if (cleanup.silo !== saved.silo || cleanup.subject !== saved.subject ||
      details.changeId !== saved.id || details.scopeId !== data.scopeId ||
      details.scopeKind !== data.scopeKind || details.ownerId !== data.ownerId || forgottenAt) {
      continue;
    }
    cleanupStatus = MemoryCleanupStatus.Unavailable;
    if (details.outcome === cleanupOutcomes.completed) {
      cleanupStatus = MemoryCleanupStatus.Forgotten;
      forgottenAt = cleanup.time;
    }
  }
  return { cleanupStatus, forgottenAt };
}

/** Report a correction as current only while its key is available. */
function correctionStatus(saved: ReturnType<typeof changeEvent>, rows: StoredEvent[], directory?: string)
{
  const references = memoryReferences(rows, saved.silo, saved.data.scopeId, eventOnly);
  const status = references.current(saved.data);
  if (status !== RevisionStatus.Current) {
    return status;
  }
  if (!directory) {
    return MemoryReadStatus.Unavailable;
  }
  const keys = memoryKeys(directory);
  const available = memoryReferences(rows, saved.silo, saved.data.scopeId, keys);
  if (available.current(saved.data) !== RevisionStatus.Current) {
    return MemoryReadStatus.Unavailable;
  }
  return RevisionStatus.Current;
}

/** Show the accepted revision and any later cleanup without returning fact text. */
export function changeReceipt(row: StoredEvent, rows: StoredEvent[],
  audience: ChangeAudience, directory?: string)
{
  const saved = changeEvent(row);
  const data = saved.data;
  const { cleanupStatus, forgottenAt } = cleanupReceipt(saved, rows, row.sequence);
  if (saved.type === MemoryChangeEventType.Corrected) {
    const contentStatus = correctionStatus(saved, rows, directory);
    return { operation: MemoryChangeOperation.Correct, outcome: MemoryChangeOutcome.Accepted,
      changeId: saved.id, memoryId: data.memoryId,
      revision: data.revision, scopeId: data.scopeId, audience, acceptedAt: saved.time,
      contentStatus, cleanupStatus: forgottenAt ? MemoryCleanupStatus.Completed : cleanupStatus,
      ...(forgottenAt ? { completedAt: forgottenAt } : {}) };
  }
  return { operation: MemoryChangeOperation.Forget, outcome: MemoryChangeOutcome.Accepted,
    changeId: saved.id, memoryId: data.memoryId,
    revision: data.revision, scopeId: data.scopeId, audience, acceptedAt: saved.time,
    hidden: true, cleanupStatus, ...(forgottenAt ? { forgottenAt } : {}) };
}
