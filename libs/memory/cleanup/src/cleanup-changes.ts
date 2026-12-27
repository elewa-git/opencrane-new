/** @file Recognise the changes that need cleanup and the records that show it is finished. */
import {
  memoryForgottenEventSchema, memoryCorrectedEventSchema, memoryCleanupRecordedEventSchema,
  memoryCleanupRecordedDataSchema,
} from '@opencrane/events-memory-records';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { MemoryChangeEventType } from '@opencrane/events-memory-changes';

import type { MemoryChange } from './models/cleanup.model.ts';

/** Reuse the field rules of the cleanup event, so a new record always matches them. */
export const cleanupFields = memoryCleanupRecordedDataSchema.shape;
/** Name the two possible results: the old content is gone, or cleanup gave up after its retries. */
export const outcomes = cleanupFields.outcome.enum;

/** Limit a cleanup record to a result that the event allows. */
export type Outcome = typeof outcomes[keyof typeof outcomes];

/** Allow cleanup only for a saved correction or deletion. */
export function parseChange(event: EventEnvelope)
{
  if (event.type === MemoryChangeEventType.Corrected) {
    return memoryCorrectedEventSchema.parse(event);
  }
  return memoryForgottenEventSchema.parse(event);
}

/** Match a receipt to the change and owner before skipping work. */
export function recordedFor(event: EventEnvelope, saved: MemoryChange, outcome: Outcome)
{
  if (event.type !== MemoryChangeEventType.CleanupRecorded || !('schemaVersion' in saved.data))
    return false;
  const record = memoryCleanupRecordedEventSchema.parse(event);
  return record.data.outcome === outcome &&
    record.data.changeId === saved.id && record.data.scopeId === saved.data.scopeId &&
    record.data.scopeKind === saved.data.scopeKind && record.data.ownerId === saved.data.ownerId;
}
