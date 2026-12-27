/** @file Choose the old revisions of a fact and destroy the keys that can open them. */
import { setImmediate } from 'node:timers/promises';

import type { StoredEvent } from '@opencrane/event-store/contract';
import type { MemoryIdentity } from '@opencrane/events-memory-records';
import { MemoryChangeEventType } from '@opencrane/events-memory-changes';
import { memoryIdentity, MemoryKeyStatus } from '@opencrane/projections-memory-key-custody';

import type { Keys } from './models/cleanup.model.ts';

const deletionsPerTurn = 16;

/** Select old revisions and temporary copies without removing a replacement. */
export function cleanupIdentities(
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
export async function destroyKeys(keys: Keys, identities: MemoryIdentity[], committed: boolean)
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
