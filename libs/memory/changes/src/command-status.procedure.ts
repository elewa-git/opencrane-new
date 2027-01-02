/** @file Report what became of an earlier save, correction or deletion without repeating it. */
import type { StoredEvent } from '@opencrane/event-store/contract';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { MemoryChangeEventType } from '@opencrane/events-memory-changes';
import { MaintenanceEventType } from '@opencrane/events-memory-records';
import { type scopeAccess, requireForgetAccess } from '@opencrane/memory';
import {
  commandReference, commandHistory,
} from '@opencrane/memory-command-recovery/command-history';
import { JournalStage } from '@opencrane/memory-command-recovery/command-history.types';
import { commandJournal } from '@opencrane/memory-command-recovery/journal';
import { memorySnapshot } from '@opencrane/memory-history';
import { readParams } from '@opencrane/memory-history/page-request';
import { bindingReceipt } from '@opencrane/memory-maintenance/binding';
import { memoryReferences } from '@opencrane/memory-recorded-facts/memory-lineage';
import { RevisionStatus } from '@opencrane/memory-recorded-facts/memory-lineage.types';
import type { MemoryOptions, Scope } from '@opencrane/memory/access/types';
import { memoryKeys, MemoryKeyStatus } from '@opencrane/projections-memory-key-custody';
import { MemoryChangeOutcome } from '@opencrane/protocol-memory-receipts/values';

import { custodyUnavailable } from './commands.types.ts';
import { changeReceipt } from './change-receipt.logic.ts';
import { appendCanStillFinish, reconcileCommand } from './recovery.ts';
import { savedReceipt } from './save-receipt.logic.ts';

/** Check the scope and command identifiers before looking up a saved Memory change. */
export const changeParams = readParams.extend({ commandId: recordIdSchema });

/** A failed Forget attempt reports a conflict. An unconfirmed attempt may still finish. */
function pendingForgetReceipt(stage: JournalStage)
{
  if (stage === JournalStage.Failed) {
    return { outcome: MemoryChangeOutcome.Conflict };
  }
  return { outcome: MemoryChangeOutcome.Unconfirmed };
}

/** Identify the changes that share a receipt for correction or deletion. */
function isMemoryChange(row: StoredEvent | undefined):
  row is StoredEvent & {
    event: { type: typeof MemoryChangeEventType.Forgotten | typeof MemoryChangeEventType.Corrected };
  }
{
  return row?.event.type === MemoryChangeEventType.Forgotten ||
    row?.event.type === MemoryChangeEventType.Corrected;
}

/** Return the original receipt or check an unfinished attempt without repeating the write. */
export async function readCommand(options: MemoryOptions, requester: string, scope: Scope,
  commandId: string, access: Pick<Awaited<ReturnType<typeof scopeAccess>>,
    'audience' | 'canForget'>)
{
  const { audience } = access;
  const lookup = { scopeId: scope.scopeId, requester, commandId };
  const state = await commandHistory(options, lookup);
  if (isMemoryChange(state.original)) {
    requireForgetAccess(access);
    return changeReceipt(state.original, state.rows, audience, options.keyDirectory);
  }
  await memorySnapshot(options, scope);
  if (state.original?.event.type === MaintenanceEventType.Bound) {
    return bindingReceipt(state.original);
  }
  if (!options.keyDirectory) {
    throw new Error(custodyUnavailable);
  }
  const memoryId = commandReference(options.silo, scope.scopeId, requester, commandId);
  const identity = { silo: options.silo, ...scope, memoryId, revision: 1 };
  const journal = commandJournal(options.keyDirectory, memoryId);
  if (!state.original) {
    const entry = journal.read();
    if (entry?.operation) {
      requireForgetAccess(access);
      return pendingForgetReceipt(entry.stage);
    }
    if (entry && !appendCanStillFinish(entry) && options.db.lock) {
      await reconcileCommand(options, memoryId);
    }
    const keys = memoryKeys(options.keyDirectory);
    if (keys.status(identity) === MemoryKeyStatus.Destroyed) {
      return { outcome: MemoryChangeOutcome.Failed, memoryId };
    }
    return { outcome: MemoryChangeOutcome.Unconfirmed };
  }
  journal.remove();
  const keys = memoryKeys(options.keyDirectory);
  const receipt = savedReceipt(state.original, audience);
  const references = memoryReferences(state.rows, options.silo, scope.scopeId, keys);
  const contentStatus = references.current(receipt);
  if (contentStatus !== RevisionStatus.Current) {
    return { ...receipt, contentStatus };
  }
  return receipt;
}
