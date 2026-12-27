/** @file Return the receipt for a saved fact and check that a repeated save matches it. */
import type { StoredEvent } from '@opencrane/event-store/contract';
import { sha256HexOfJson as digest } from '@opencrane/events-digest';
import { MemoryChangeEventType } from '@opencrane/events-memory-changes';
import { memoryWrittenEventSchema } from '@opencrane/events-memory-records';
import { MemoryRefused } from '@opencrane/memory';
import { MemoryConflict } from '@opencrane/memory-history/conflict';
import { memoryReferences } from '@opencrane/memory-recorded-facts/memory-lineage';
import { RevisionStatus } from '@opencrane/memory-recorded-facts/memory-lineage.types';
import { type memoryKeys, memoryIdentity } from '@opencrane/projections-memory-key-custody';
import { MemoryReadStatus } from '@opencrane/protocol-memory-reads/values';
import { MemoryChangeOutcome } from '@opencrane/protocol-memory-receipts/values';
import { commandInput } from '@opencrane/protocol-memory-save';
import type { MemorySaveCommand as Input } from '@opencrane/protocol-memory-save/types';

import type { ChangeAudience } from './commands.types.ts';

/** Return the saved identity and revision without exposing the text. */
export function savedReceipt(row: StoredEvent, audience: ChangeAudience)
{
  const saved = memoryWrittenEventSchema.parse(row.event);
  if (!('schemaVersion' in saved.data)) {
    throw new MemoryRefused();
  }
  return { outcome: MemoryChangeOutcome.Saved, changeId: saved.id, memoryId: saved.data.memoryId,
    revision: saved.data.revision, scopeId: saved.data.scopeId, audience, savedAt: saved.time };
}

/** Open the saved value to check that a retry carries the same input. */
function originalInput(row: StoredEvent, keys: ReturnType<typeof memoryKeys>)
{
  const saved = memoryWrittenEventSchema.parse(row.event);
  if (!('schemaVersion' in saved.data)) {
    throw new MemoryConflict();
  }
  const identity = memoryIdentity(saved);
  if (identity === null) {
    return null;
  }
  const text = keys.decrypt(identity, saved.data);
  if (text === null) {
    return null;
  }
  return { commandId: saved.commandId, text, kind: saved.data.kind, pinned: saved.data.pinned,
    expiresAt: saved.data.expiresAt, sources: saved.data.sources, dependsOn: saved.data.dependsOn };
}

/** Check a repeated save against the original before returning its receipt. */
export function originalReceipt(row: StoredEvent, keys: ReturnType<typeof memoryKeys>, input: Input,
  rows: StoredEvent[], audience: ChangeAudience)
{
  if (row.event.type !== MemoryChangeEventType.Written) {
    throw new MemoryConflict();
  }
  const receipt = savedReceipt(row, audience);
  const references = memoryReferences(rows, row.event.silo, receipt.scopeId, keys);
  const contentStatus = references.current(receipt);
  if (contentStatus !== RevisionStatus.Current) {
    return { ...receipt, contentStatus };
  }
  const original = originalInput(row, keys);
  if (original === null) {
    return { outcome: MemoryReadStatus.Unavailable, memoryId: receipt.memoryId };
  }
  if (digest(commandInput.parse(original)) !== digest(input)) {
    throw new MemoryConflict();
  }
  return receipt;
}
