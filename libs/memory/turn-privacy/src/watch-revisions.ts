/** @file Read later changes in bounded batches and check the facts already loaded by a turn. */

import type { StoredEvent } from '@opencrane/event-store/contract';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { MemoryChangeEventType } from '@opencrane/events-memory-changes';
import { readRecordedContext } from '@opencrane/events-memory-context';
import type { MemoryContextRecord } from '@opencrane/events-memory-context/types';
import { MemoryContextAction } from '@opencrane/events-memory-context/values';
import type {
  MemoryContextState,
} from '@opencrane/memory-recorded-facts/memory-context-fold.types';
import { memoryScopeId } from '@opencrane/projections-memory-key-custody';
import { MemoryScopeKind } from '@opencrane/protocol-memory-reads/values';

import { invalidateMemoryContext, WithdrawalReceipt } from './invalidation.ts';

const batchLimit = 128;
const pollDeadlineMs = 10_000;
const changesUnavailable = 'Memory changes unavailable';

type Options = { silo: string; store: EventStore };

/** Limit each poll to the next batch of changes within the original read deadline. */
async function readChanges(options: Options, scopeId: string, position: number)
{
  const deadline = performance.now() + pollDeadlineMs;
  const expired = Promise.withResolvers<never>();
  /** Refuse this poll if the event store cannot finish the batch in time. */
  function timeout()
  {
    expired.reject(new Error(changesUnavailable));
  }
  const timer = setTimeout(timeout, pollDeadlineMs);
  /** Check the silo and scope of every event before using it. */
  async function read()
  {
    const rows: StoredEvent[] = [];
    const subject = `scope-${scopeId}`;
    for await (const row of options.store.readStream(subject, position + 1, deadline)) {
      if (row.event.silo !== options.silo || row.event.subject !== subject) {
        throw new Error(changesUnavailable);
      }
      rows.push(row);
      if (rows.length === batchLimit)
        break;
    }
    return rows;
  }
  try
  {
    return await Promise.race([read(), expired.promise]);
  }
  finally
  {
    clearTimeout(timer);
  }
}

// Keep only a cursor between polls. Recheck saved loads when a later recall adds evidence.
/** Check whether later changes affect the facts already loaded by this turn. */
export function memoryChanges(options: Options)
{
  let evidenceCount = 0;
  let position = 0;
  /** Start again at the earliest load when a later Recall page adds references. */
  return async function detect(state: MemoryContextState)
  {
    if (state.references.length === 0)
      return;
    let saved: MemoryContextRecord | undefined;
    let firstPosition = Infinity;
    for (const encoded of state.events.values()) {
      const event = readRecordedContext(encoded);
      if (event.data.action === MemoryContextAction.Invalidated)
        return;
      saved ??= event.data;
      if (event.data.action !== MemoryContextAction.Loaded)
        continue;
      const scopeId = memoryScopeId(options.silo, MemoryScopeKind.Person, saved.requesterId);
      for (const scope of event.data.scopePositions) {
        if (scope.scopeId === scopeId)
          firstPosition = Math.min(firstPosition, scope.position);
      }
    }
    if (!saved || firstPosition === Infinity)
      return;
    if (evidenceCount !== state.events.size) {
      position = firstPosition;
      evidenceCount = state.events.size;
    }
    const scopeId = memoryScopeId(options.silo, MemoryScopeKind.Person, saved.requesterId);
    const rows = await readChanges(options, scopeId, position);
    for (const row of rows) {
      if (row.event.type === MemoryChangeEventType.Corrected ||
          row.event.type === MemoryChangeEventType.Forgotten) {
        const request = { conversationId: saved.conversationId, turnId: saved.turnId,
          threadId: saved.threadId, inputGeneration: saved.inputGeneration, causeId: row.event.id };
        const receipt = await invalidateMemoryContext(options, request);
        // Retry uncertain writes and competing recalls from saved history on the next poll.
        if (receipt.status !== WithdrawalReceipt.Unchanged)
          return;
      }
      position = row.sequence;
    }
    // Check time even when no scope event arrived and a completed reply still awaits clearance.
    const request = { conversationId: saved.conversationId, turnId: saved.turnId,
      threadId: saved.threadId, inputGeneration: saved.inputGeneration };
    await invalidateMemoryContext(options, request);
  };
}
