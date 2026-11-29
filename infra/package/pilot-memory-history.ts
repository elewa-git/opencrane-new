import { z } from 'zod';
import type { EventStore, StoredEvent } from '@opencrane/event-store';
import { memoryForgottenEventSchema, memoryValueEventSchema } from '@opencrane/events';
import { authenticateMemoryRevisions, checkMemoryRevisionKeys } from './memory-restore-check.ts';
import { readPrivateFile } from './event-restore.ts';

const memoryEvent = z.union([memoryForgottenEventSchema, memoryValueEventSchema]);
const storedMemoryEvent = z.object({ sequence: z.number().int().positive().safe(), event: memoryEvent });
const evidenceSchema = z.object({ silo: z.string().min(1),
  sequence: z.number().int().nonnegative().safe().max(100_000), events: z.array(storedMemoryEvent).max(100_000),
}).strict();
const maximumBytes = 64 * 1024 * 1024;
export type MemoryRecoveryPoint = { silo: string; sequence: number };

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
    if (bytes > maximumBytes) {
      throw new Error('Current Memory history is too large');
    }
    events.push(stored);
  }
  if (await store.head(undefined, deadline) !== sequence) {
    throw new Error('Current history changed');
  }
  const history = { silo, sequence, events };
  if (Buffer.byteLength(JSON.stringify(history)) > maximumBytes) {
    throw new Error('Current Memory history is too large');
  }
  return history;
}

export function readCurrentMemoryHistory(file: string, point: MemoryRecoveryPoint) {
  const bytes = readPrivateFile(file, maximumBytes);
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

export async function checkCurrentMemoryHistory(directory: string, point: MemoryRecoveryPoint,
  file: string) {
  const evidence = readCurrentMemoryHistory(file, point);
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
