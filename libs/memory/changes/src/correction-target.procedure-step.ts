/** @file Find the fact to correct and check that the requester may change it. */
import type { StoredEvent } from '@opencrane/event-store/contract';
import { MemoryChangeEventType } from '@opencrane/events-memory-changes';
import { memoryValueEventSchema } from '@opencrane/events-memory-records';
import { resolveScope, scopeAccess, MemoryRefused } from '@opencrane/memory';
import type { AgentChange } from '@opencrane/memory-change-access/change-authority.types';
import { readChangeTarget } from '@opencrane/memory-write-admission/command-input';
import type { MemoryInput } from '@opencrane/memory-write-admission/command-input.types';
import type { MemoryOptions, Scope } from '@opencrane/memory/access/types';
import { ScopePurpose } from '@opencrane/memory/permissions';
import type { MemoryChangeTarget } from '@opencrane/protocol-memory-changes/types';
import { MemoryScopeKind } from '@opencrane/protocol-memory-reads/values';

import type { VersionedFact } from './commands.types.ts';

/** Find the latest revision of this fact for the requested owner and scope. */
export function targetValue(rows: StoredEvent[], scope: Scope, memoryId: string)
{
  let latest: VersionedFact | undefined;
  for (const row of rows) {
    if (row.event.type !== MemoryChangeEventType.Written &&
      row.event.type !== MemoryChangeEventType.Corrected) {
      continue;
    }
    const saved = memoryValueEventSchema.parse(row.event);
    const data = saved.data;
    if ('schemaVersion' in data && data.memoryId === memoryId && data.scopeId === scope.scopeId &&
      data.ownerId === scope.ownerId && data.scopeKind === scope.scopeKind &&
      (!latest || data.revision > latest.revision)) {
      latest = data;
    }
  }
  if (!latest) {
    throw new MemoryRefused();
  }
  return latest;
}

/** Check scope access before looking for the fact in the read table. */
export async function correctionTarget(options: MemoryOptions, requester: string,
  params: MemoryInput<MemoryChangeTarget>, agent?: AgentChange)
{
  const target = readChangeTarget(params);
  const scope = await resolveScope(options, requester, target.scopeId);
  if (agent && (scope.scopeKind !== MemoryScopeKind.Person || scope.ownerId !== requester)) {
    throw new MemoryRefused();
  }
  const access = await scopeAccess(options, requester, scope, ScopePurpose.DescribeRights);
  if (!access.canCorrect) {
    throw new MemoryRefused();
  }
  const { memoryId } = target;
  const known = await options.db.query(`SELECT memory_id FROM memory_facts
    WHERE silo=$1 AND scope_id=$2 AND memory_id=$3`, [options.silo, scope.scopeId, memoryId]);
  if (known.rows.length === 0) {
    throw new MemoryRefused();
  }
  return { scope, memoryId };
}
