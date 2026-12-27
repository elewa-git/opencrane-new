/** @file Let an assistant look up the result of a Memory change it requested earlier. */
import { PrincipalKind as Principal } from '@opencrane/events-envelope';
import { MemoryChangeEventType } from '@opencrane/events-memory-changes';
import { memoryWrittenEventSchema } from '@opencrane/events-memory-records';
import { MemoryRefused } from '@opencrane/memory';
import { commandHistory } from '@opencrane/memory-command-recovery/command-history';
import { memoryReferences } from '@opencrane/memory-recorded-facts/memory-lineage';
import { RevisionStatus } from '@opencrane/memory-recorded-facts/memory-lineage.types';
import type { MemoryOptions, Scope } from '@opencrane/memory/access/types';
import { memoryKeys } from '@opencrane/projections-memory-key-custody';
import { MemoryScopeKind } from '@opencrane/protocol-memory-reads/values';
import { MemoryChangeOutcome } from '@opencrane/protocol-memory-receipts/values';

import { changeReceipt } from './change-receipt.logic.ts';

/** Return only the original agent receipt for this personal scope. */
export async function readAgentChange(options: MemoryOptions, requester: string, scope: Scope,
  commandId: string)
{
  if (scope.scopeKind !== MemoryScopeKind.Person || scope.ownerId !== requester) {
    throw new MemoryRefused();
  }
  const lookup = { scopeId: scope.scopeId, requester, commandId, principalKind: Principal.Agent };
  const state = await commandHistory(options, lookup);
  if (state.original?.event.type === MemoryChangeEventType.Written) {
    const saved = memoryWrittenEventSchema.parse(state.original.event);
    const data = saved.data;
    if (!('schemaVersion' in data)) {
      throw new MemoryRefused();
    }
    const receipt = { outcome: MemoryChangeOutcome.Saved, changeId: saved.id, memoryId: data.memoryId,
      revision: data.revision, scopeId: data.scopeId,
      audience: { kind: MemoryScopeKind.Person, ownerId: requester }, savedAt: saved.time };
    if (!options.keyDirectory) {
      throw new MemoryRefused();
    }
    const keys = memoryKeys(options.keyDirectory);
    const references = memoryReferences(state.rows, options.silo, scope.scopeId, keys);
    const contentStatus = references.current(data);
    if (contentStatus !== RevisionStatus.Current) {
      return { ...receipt, contentStatus };
    }
    return receipt;
  }
  if (state.original?.event.type !== MemoryChangeEventType.Corrected &&
    state.original?.event.type !== MemoryChangeEventType.Forgotten) {
    return { outcome: MemoryChangeOutcome.Unconfirmed };
  }
  const audience = { kind: MemoryScopeKind.Person, ownerId: requester };
  return changeReceipt(state.original, state.rows, audience, options.keyDirectory);
}
