/** @file Prepare the event for a correction and match a repeated request to a saved one. */
import { isDeepStrictEqual } from 'node:util';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { serverEvent } from '@opencrane/event-store-commands/server-event';
import { MemoryChangeEventType, MemoryCorrectionReason } from '@opencrane/events-memory-changes';
import { memoryCorrectedEventSchema } from '@opencrane/events-memory-records';
import type { AgentChange } from '@opencrane/memory-change-access/change-authority.types';
import { commandReference } from '@opencrane/memory-command-recovery/command-history';
import { MemoryConflict } from '@opencrane/memory-history/conflict';
import { RevisionStatus } from '@opencrane/memory-recorded-facts/memory-lineage.types';
import type { MemoryOptions } from '@opencrane/memory/access/types';
import {
  memoryKeys, memoryIdentity, memoryStoragePlaceholder,
} from '@opencrane/projections-memory-key-custody';
import type { MemoryCorrectionCommand as Input } from '@opencrane/protocol-memory-changes/types';

import type {
  ChangeAudience, ExpectedCorrection, JournalEntry, VersionedFact,
} from './commands.types.ts';
import { changeReceipt } from './change-receipt.logic.ts';

/** Confirm the saved correction matches the retry before returning its receipt. */
export function originalReceipt(row: StoredEvent, rows: StoredEvent[], expected: ExpectedCorrection,
  directory: string, audience: ChangeAudience)
{
  const { input, memoryId, dependsOn } = expected;
  if (row.event.type !== MemoryChangeEventType.Corrected) {
    throw new MemoryConflict();
  }
  const saved = memoryCorrectedEventSchema.parse(row.event);
  const data = saved.data;
  if (!('schemaVersion' in data) || data.memoryId !== memoryId ||
    data.expectedRevision !== input.expectedRevision) {
    throw new MemoryConflict();
  }
  const receipt = changeReceipt(row, rows, audience, directory);
  // Never open superseded or erased text to compare an already consumed command.
  if ('contentStatus' in receipt && receipt.contentStatus === RevisionStatus.Current) {
    const keys = memoryKeys(directory);
    const identity = memoryIdentity(saved)!;
    if (keys.decrypt(identity, data) !== input.text || data.kind !== input.kind ||
      data.pinned !== input.pinned || data.expiresAt !== input.expiresAt ||
      (dependsOn && !isDeepStrictEqual(data.dependsOn, dependsOn))) {
      throw new MemoryConflict();
    }
  }
  return receipt;
}

/** Check the replacement event with room for the encrypted text before writing a key. */
export function correctionEvent(options: MemoryOptions, input: Input,
  entry: JournalEntry, previous: VersionedFact, agent?: AgentChange)
{
  const { identity, requester } = entry;
  const { scopeId, memoryId } = identity;
  const reference = commandReference(options.silo, scopeId, requester, input.commandId,
    entry.principalKind);
  const placeholder = memoryStoragePlaceholder(input.text);
  const reason = agent ? MemoryCorrectionReason.Contradiction : MemoryCorrectionReason.Human;
  const data = { ...previous, revision: identity.revision,
    expectedRevision: input.expectedRevision, supersedes: { memoryId, revision: input.expectedRevision },
    reason, kind: input.kind, pinned: input.pinned,
    expiresAt: input.expiresAt, ...placeholder };
  let correlation = {};
  if (agent) {
    correlation = { conversation: agent.conversation, turn: agent.turn, request: agent.requestId };
  }
  const proposed = serverEvent({ id: reference, commandId: input.commandId, silo: options.silo,
    subject: `scope-${scopeId}`, type: MemoryChangeEventType.Corrected,
    principal: { kind: entry.principalKind, id: requester },
    correlation, data });
  return memoryCorrectedEventSchema.parse(proposed);
}
