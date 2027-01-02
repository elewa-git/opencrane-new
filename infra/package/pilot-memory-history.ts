import { z } from 'zod';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { memoryForgottenEventSchema, memoryValueEventSchema } from '@opencrane/events-memory-records';
import { authenticateMemoryRevisions, checkMemoryRevisionKeys } from './memory-restore-check.ts';

const memoryEvent = z.union([memoryForgottenEventSchema, memoryValueEventSchema]);
const number = z.number();
const integer = number.int();
const safeInteger = integer.safe();
const positiveSequence = safeInteger.positive();
const storedMemoryEvent = z.object({ sequence: positiveSequence, event: memoryEvent });
const text = z.string();
const siloName = text.min(1);
const nonnegativeSequence = safeInteger.nonnegative();
const boundedSequence = nonnegativeSequence.max(100_000);
const storedEvents = z.array(storedMemoryEvent);
const boundedEvents = storedEvents.max(100_000);
const evidenceSchema = z.strictObject({ silo: siloName,
  sequence: boundedSequence, events: boundedEvents });
export const maximumMemoryHistoryBytes = 64 * 1024 * 1024;
export type MemoryRecoveryPoint = { silo: string; sequence: number };
export type CurrentMemoryHistory = Awaited<ReturnType<typeof captureMemoryHistory>>;

export async function captureMemoryHistory(store: EventStore, silo: string) {
  const deadline = store.clock.now() + 60_000;
  const sequence = await store.head(undefined, deadline);
  if (sequence > 100_000) {
    throw new Error('Current Memory history is too large');
  }
  const events: StoredEvent[] = [];
  let bytes = 0;
  for (let position = 1; position <= sequence; position++) {
    const stored = await store.readEvent(position, deadline);
    if (stored.event.silo !== silo) {
      throw new Error('Current Memory silo differs');
    }
    if (stored.event.type !== 'memory.written' && stored.event.type !== 'memory.corrected' &&
        stored.event.type !== 'memory.forgotten') {
      continue;
    }
    memoryEvent.parse(stored.event);
    bytes += Buffer.byteLength(JSON.stringify(stored));
    if (bytes > maximumMemoryHistoryBytes) {
      throw new Error('Current Memory history is too large');
    }
    events.push(stored);
  }
  if (await store.head(undefined, deadline) !== sequence) {
    throw new Error('Current history changed');
  }
  const history = { silo, sequence, events };
  if (Buffer.byteLength(JSON.stringify(history)) > maximumMemoryHistoryBytes) {
    throw new Error('Current Memory history is too large');
  }
  return history;
}

export function parseCurrentMemoryHistory(bytes: Buffer, point: MemoryRecoveryPoint) {
  const evidence = evidenceSchema.parse(JSON.parse(bytes.toString('utf8')));
  if (evidence.silo !== point.silo || evidence.sequence < point.sequence) {
    throw new Error('Current Memory evidence predates the backup or belongs to another silo');
  }
  let previous = 0;
  for (const stored of evidence.events) {
    if (stored.event.silo !== point.silo || stored.sequence <= previous ||
        stored.sequence > evidence.sequence) {
      throw new Error('Current Memory history differs');
    }
    previous = stored.sequence;
  }
  return evidence;
}

export async function checkCurrentMemoryHistory(directory: string, evidence: CurrentMemoryHistory) {
  const deadline = performance.now() + 60_000;
  function checkTime() {
    if (performance.now() >= deadline) {
      throw new Error('Current Memory check timed out');
    }
  }
  const surviving = await checkMemoryRevisionKeys(evidence.events, directory, directory, checkTime);
  // Check every deletion and key identity before authenticating any surviving value.
  authenticateMemoryRevisions(surviving, directory, checkTime);
}
