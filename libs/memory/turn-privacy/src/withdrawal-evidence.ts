/**
 * @file Decide whether a change, an expiry or lost access affects the facts given to a turn.
 *
 * These rules compare the facts the assistant received with the saved Memory history. They read
 * and write nothing themselves.
 */
import { isDeepStrictEqual } from 'node:util';
import type { ChatFacts } from '@opencrane/conversations-history-summary/types';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { memoryCorrectedEventSchema, memoryForgottenEventSchema } from '@opencrane/events-memory-records';
import { ConversationMode } from '@opencrane/events-conversations/modes';
import { sharedChildContext } from '@opencrane/events-conversations-membership/children';
import { sha256HexOfJson } from '@opencrane/events-digest';
import { MemoryChangeEventType } from '@opencrane/events-memory-changes';
import { readRecordedContext } from '@opencrane/events-memory-context';
import type { MemoryContextRecord } from '@opencrane/events-memory-context/types';
import { MemoryContextAction, MemoryContextReason } from '@opencrane/events-memory-context/values';
import type {
  MemoryContextState,
} from '@opencrane/memory-recorded-facts/memory-context-fold.types';
import { memoryReferences } from '@opencrane/memory-recorded-facts/memory-lineage';
import {
  eventOnly, RevisionStatus,
} from '@opencrane/memory-recorded-facts/memory-lineage.types';
import { MemoryScopeKind } from '@opencrane/protocol-memory-reads/values';

import type { Options, Request } from './models/withdrawal.model.ts';

const evidenceUnavailable = 'Memory evidence unavailable';
const changeUnavailable = 'Memory change unavailable';

/** Keep the checked turn, the reason for the withdrawal and the id of its receipt together. */
export type Withdrawal = ReturnType<typeof withdrawalFor>;

/** Require the exact private turn and the person who loaded the facts. */
export function withdrawalFor(chat: ChatFacts, request: Request, access: boolean)
{
  const state = chat.memoryContext;
  if (!state)
    throw new Error(evidenceUnavailable);
  const records = state.events.values();
  const first = records.next();
  if (!first.value)
    throw new Error(evidenceUnavailable);
  const original = readRecordedContext(first.value);
  const saved = original.data;
  if (saved.conversationId !== request.conversationId || saved.turnId !== request.turnId ||
      saved.threadId !== request.threadId || saved.inputGeneration !== request.inputGeneration ||
      chat.created?.['mode'] !== ConversationMode.Assistant ||
      chat.created['contextKind'] === sharedChildContext ||
      chat.created['createdBy'] !== saved.requesterId ||
      chat.created['assistantId'] !== saved.assistantId) {
    throw new Error('Memory binding unavailable');
  }
  const reason = withdrawalReason(request, access);
  const id = invalidationId(state.binding, access ? reason : request.causeId);
  return { state, request, saved, reason, id };
}

/** Verify the correction or deletion against the original owner. */
function checkedCause(rows: StoredEvent[], request: Request, saved: MemoryContextRecord)
{
  /** Find the saved event that the caller reports as the cause. */
  function matches(row: StoredEvent)
  {
    return row.event.id === request.causeId;
  }
  const index = rows.findIndex(matches);
  const row = rows[index];
  if (!row)
    throw new Error(changeUnavailable);
  const schema = row.event.type === MemoryChangeEventType.Corrected
    ? memoryCorrectedEventSchema : memoryForgottenEventSchema;
  const event = schema.parse(row.event);
  const data = event.data;
  if (!('schemaVersion' in data) || data.scopeKind !== MemoryScopeKind.Person ||
      data.ownerId !== saved.requesterId) {
    throw new Error(changeUnavailable);
  }
  return { index, row, data };
}

/** Check each revision at its original load and distinguish expiry from a later change. */
function checkLoadedReferences(options: Options, rows: StoredEvent[],
  state: MemoryContextState, scopeId: string)
{
  let expired = false;
  const checkedAt = Date.now();
  for (const encoded of state.events.values()) {
    const loaded = readRecordedContext(encoded);
    if (loaded.data.action !== MemoryContextAction.Loaded || loaded.data.additions.length === 0) {
      continue;
    }

    /** Find the position saved for this person’s scope. */
    function matchesScope(position: MemoryContextRecord['scopePositions'][number])
    {
      return position.scopeId === scopeId;
    }
    const position = loaded.data.scopePositions.find(matchesScope);
    if (!position) {
      throw new Error(evidenceUnavailable);
    }
    const scopePosition = position.position;
    /** Limit replay to the history the assistant could have seen. */
    function throughLoad(row: StoredEvent)
    {
      return row.sequence <= scopePosition;
    }
    const loadedRows = rows.filter(throughLoad);
    if (loadedRows.at(-1)?.sequence !== scopePosition) {
      throw new Error(evidenceUnavailable);
    }
    const loadedAt = Date.parse(loaded.time);
    const references = memoryReferences(loadedRows, options.silo, scopeId, eventOnly, loadedAt);
    const current = memoryReferences(loadedRows, options.silo, scopeId, eventOnly, checkedAt);
    // Check each addition where it was loaded; later recalls need not predate the cause.
    for (const reference of loaded.data.additions) {
      if (reference.scopeId !== scopeId) {
        throw new Error(evidenceUnavailable);
      }
      if (references.current(reference) !== RevisionStatus.Current) {
        // Prove that only expiry made this addition unusable at its saved load time.
        // Keep refused delivery evidence from blocking withdrawal of earlier output.
        const prior = references.current(reference, Number.NEGATIVE_INFINITY);
        if (prior === RevisionStatus.Current) {
          continue;
        }
        throw new Error(evidenceUnavailable);
      }
      // Compare the same saved revision and dependencies. Only time can change this result.
      expired ||= current.current(reference) !== RevisionStatus.Current;
    }
  }
  return expired;
}

/** Compare the loaded revisions just before and after a change at the same instant. */
function affected(options: Options, rows: StoredEvent[], withdrawal: Withdrawal, scopeId: string)
{
  const { request, saved, state } = withdrawal;
  const cause = checkedCause(rows, request, saved);
  const beforeRows = rows.slice(0, cause.index);
  const afterRows = rows.slice(0, cause.index + 1);
  // Compare at the saved cause's time so delayed processing cannot change its effect.
  // Use the same time on both sides so expiry cannot impersonate a saved correction.
  const checkedAt = Date.parse(cause.row.event.time);
  const before = memoryReferences(beforeRows, options.silo, scopeId, eventOnly, checkedAt);
  const after = memoryReferences(afterRows, options.silo, scopeId, eventOnly, checkedAt);
  checkLoadedReferences(options, rows, state, scopeId);
  let changed = false;
  for (const reference of state.references) {
    if (before.current(reference) === RevisionStatus.Current &&
        after.current(reference) !== RevisionStatus.Current) {
      changed = true;
    }
  }
  // Let polling pass an unrelated forget even when its target had already expired.
  // Still require a current target before recording any change to loaded memory.
  const target = { scopeId, memoryId: cause.data.memoryId, revision: cause.data.expectedRevision };
  if (changed && before.current(target) !== RevisionStatus.Current) {
    throw new Error(changeUnavailable);
  }
  return { changed, position: cause.row.sequence };
}

/** Check the reported change or look for an expired revision between changes. */
export function withdrawalCause(
  options: Options, rows: StoredEvent[], withdrawal: Withdrawal, scopeId: string,
)
{
  const { request, state } = withdrawal;
  if (request.causeId !== undefined) {
    return affected(options, rows, withdrawal, scopeId);
  }
  return { changed: checkLoadedReferences(options, rows, state, scopeId),
    position: rows.at(-1)?.sequence ?? 0 };
}

/** Use the same command id when recovering a withdrawal after a lost reply. */
function invalidationId(binding: string, causeId: string | undefined)
{
  const digest = sha256HexOfJson([binding, causeId]);
  return `memory-invalidation-${digest}`;
}

/** Allow one withdrawal for facts already delivered, even after the turn ends. */
export function canWithdraw(state: MemoryContextState)
{
  const delivered = state.status === MemoryContextAction.Loaded;
  const finished = state.status === MemoryContextAction.Ended;
  if ((!delivered && !finished) || state.references.length === 0) {
    return false;
  }
  for (const encoded of state.events.values()) {
    const saved = readRecordedContext(encoded);
    if (saved.data.action === MemoryContextAction.Invalidated) {
      return false;
    }
  }
  return true;
}

/** Keep permission loss separate from a changed or expired fact. */
function withdrawalReason(request: Request, access: boolean)
{
  if (access)
    return MemoryContextReason.AccessChanged;
  if (request.causeId !== undefined)
    return MemoryContextReason.ContentChanged;
  return MemoryContextReason.Expired;
}

/**
 * Match the saved fields and references. Map equality alone ignores insertion order.
 * A different order can change which preparation belongs to a turn.
 */
export function sameTurnHistory(current: MemoryContextState | undefined, saved: MemoryContextState)
{
  if (!current || !isDeepStrictEqual(current, saved))
    return false;
  const latest = Array.from(current.events);
  const earlier = Array.from(saved.events);
  return isDeepStrictEqual(latest, earlier);
}
