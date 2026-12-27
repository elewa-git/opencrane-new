/** @file Confirm that the fact to forget still has the revision that the requester reviewed. */
import type { StoredEvent } from '@opencrane/event-store/contract';
import { MemoryChangeEventType } from '@opencrane/events-memory-changes';
import { memoryValueEventSchema } from '@opencrane/events-memory-records';
import { MemoryRefused } from '@opencrane/memory';
import { MemoryConflict } from '@opencrane/memory-history/conflict';
import type { MemoryOptions, Scope } from '@opencrane/memory/access/types';
import { memoryErasureHistory } from '@opencrane/projections-memory-key-custody/erasure';
import { memoryIdentity } from '@opencrane/projections-memory-key-custody';
import { MemoryScopeKind } from '@opencrane/protocol-memory-reads/values';

/** Refuse shared changes to facts that cite private chat messages. */
function requireForgetSources(scope: Scope, saved: ReturnType<typeof memoryValueEventSchema.parse>)
{
  if (scope.scopeKind === MemoryScopeKind.Person || !('schemaVersion' in saved.data))
    return;
  for (const source of saved.data.sources) {
    // Keep chat sources out of shared mutations, as for shared remember commands.
    if ('conversationId' in source)
      throw new MemoryRefused();
  }
}

/** Check the requested revision against the latest visible value for this owner. */
export async function requireTarget(rows: StoredEvent[], options: MemoryOptions, scope: Scope,
  memoryId: string, expectedRevision: number)
{
  const erasure = await memoryErasureHistory(rows);
  const hidden = erasure.hidden(options.silo, scope.scopeId);
  if (hidden.has(memoryId)) {
    throw new MemoryConflict();
  }
  let revision = 0;
  for (const row of rows) {
    if (row.event.type !== MemoryChangeEventType.Written &&
      row.event.type !== MemoryChangeEventType.Corrected) {
      continue;
    }
    const saved = memoryValueEventSchema.parse(row.event);
    if (saved.type === MemoryChangeEventType.Corrected && saved.data.memoryId === memoryId &&
      !('schemaVersion' in saved.data)) {
      throw new MemoryConflict();
    }
    const identity = memoryIdentity(saved);
    if (identity?.memoryId === memoryId && identity.scopeId === scope.scopeId &&
      identity.ownerId === scope.ownerId && identity.scopeKind === scope.scopeKind) {
      requireForgetSources(scope, saved);
      revision = Math.max(revision, identity.revision);
    }
  }
  if (revision === 0) {
    throw new MemoryRefused();
  }
  if (revision !== expectedRevision) {
    throw new MemoryConflict();
  }
}
