import { serverEvent } from '@opencrane/event-store/server-event';
import { sha256HexOfJson } from '@opencrane/events-digest';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import type { Binding } from '@opencrane/authz/client';
import { lostMemoryAccess } from './access-loss.ts';
import { z } from 'zod';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { StoredEvent } from '@opencrane/event-store/contract';
import {
  memoryContextRecordedEventSchema,
} from '@opencrane/events-memory-context';
import type { MemoryContextRecord } from '@opencrane/events-memory-context/types';
import { memoryCorrectedEventSchema, memoryForgottenEventSchema } from '@opencrane/events/memory';
import { foldMemoryContext } from '@opencrane/memory-recorded-facts/memory-context-fold';
import type { MemoryContextState } from '@opencrane/memory-recorded-facts/memory-context-fold.types';
import { memoryReferences } from '@opencrane/memory-recorded-facts/memory-lineage';
import { history } from '@opencrane/event-store/event-history';
import { memoryScopeId } from '@opencrane/projections/memory-keys';
import { readChatFacts } from '@opencrane/conversations/chat-summary';
import type { ChatFacts } from '@opencrane/conversations/chat-summary/types';

const identifier = recordIdSchema;
const requestSchema = z.strictObject({ conversationId: identifier, turnId: identifier,
  threadId: identifier, inputGeneration: identifier, causeId: identifier.optional() });
type Request = z.infer<typeof requestSchema>;
type Options = { silo: string; store: EventStore; binding?: Binding };
type Receipt = { status: 'invalidated'; eventId: string; inputGeneration: string } |
  { status: 'unchanged' | 'refused' | 'reload_required' | 'unavailable' };

/** Require the exact private turn and the person who loaded the facts. */
function savedBinding(chat: ChatFacts, request: Request) {
  const first = chat.memoryContext?.events.values().next().value;
  if (!first) throw new Error('Memory evidence unavailable');
  const decoded: unknown = JSON.parse(first);
  const saved = memoryContextRecordedEventSchema.parse(decoded).data;
  if (saved.conversationId !== request.conversationId || saved.turnId !== request.turnId ||
      saved.threadId !== request.threadId || saved.inputGeneration !== request.inputGeneration ||
      chat.created?.['mode'] !== 'agent_session' || chat.created['contextKind'] === 'shared_child' ||
      chat.created['createdBy'] !== saved.requesterId ||
      chat.created['assistantId'] !== saved.assistantId) {
    throw new Error('Memory binding unavailable');
  }
  return saved;
}

/** Verify the correction or deletion against the original owner. */
function checkedCause(rows: StoredEvent[], request: Request, saved: MemoryContextRecord) {
  /** Find the saved event that the caller reports as the cause. */
  function matches(row: StoredEvent) {
    return row.event.id === request.causeId;
  }
  const index = rows.findIndex(matches);
  const row = rows[index];
  if (!row) throw new Error('Memory change unavailable');
  const schema = row.event.type === 'memory.corrected'
    ? memoryCorrectedEventSchema : memoryForgottenEventSchema;
  const event = schema.parse(row.event);
  const data = event.data;
  if (!('schemaVersion' in data) || data.scopeKind !== 'person' ||
      data.ownerId !== saved.requesterId) {
    throw new Error('Memory change unavailable');
  }
  return { index, row, data };
}

/** Check each revision at its original load and distinguish expiry from a later change. */
function checkLoadedReferences(options: Options, rows: StoredEvent[],
  state: MemoryContextState, scopeId: string) {
  let expired = false;
  const checkedAt = Date.now();
  for (const encoded of state.events.values()) {
    const decoded: unknown = JSON.parse(encoded);
    const loaded = memoryContextRecordedEventSchema.parse(decoded);
    if (loaded.data.action !== 'loaded' || loaded.data.additions.length === 0) {
      continue;
    }
    /** Find the position saved for this person’s scope. */
    function matchesScope(position: MemoryContextRecord['scopePositions'][number]) {
      return position.scopeId === scopeId;
    }
    const position = loaded.data.scopePositions.find(matchesScope);
    if (!position) {
      throw new Error('Memory evidence unavailable');
    }
    const scopePosition = position.position;
    /** Limit replay to the history the assistant could have seen. */
    function throughLoad(row: StoredEvent) {
      return row.sequence <= scopePosition;
    }
    const loadedRows = rows.filter(throughLoad);
    if (loadedRows.at(-1)?.sequence !== scopePosition) {
      throw new Error('Memory evidence unavailable');
    }
    const loadedAt = Date.parse(loaded.time);
    const references = memoryReferences(loadedRows, options.silo, scopeId, 'event-only', loadedAt);
    const current = memoryReferences(loadedRows, options.silo, scopeId, 'event-only', checkedAt);
    // Check each addition where it was loaded; later recalls need not predate the cause.
    for (const reference of loaded.data.additions) {
      if (reference.scopeId !== scopeId) {
        throw new Error('Memory evidence unavailable');
      }
      if (references.current(reference) !== 'current') {
        // Prove that only expiry made this addition unusable at its saved load time.
        // Keep refused delivery evidence from blocking withdrawal of earlier output.
        if (references.current(reference, Number.NEGATIVE_INFINITY) === 'current') {
          continue;
        }
        throw new Error('Memory evidence unavailable');
      }
      // Compare the same saved revision and dependencies. Only time can change this result.
      expired ||= current.current(reference) !== 'current';
    }
  }
  return expired;
}

/** Compare the loaded revisions just before and after a change at the same instant. */
function affected(options: Options, rows: StoredEvent[], request: Request,
  saved: MemoryContextRecord, state: MemoryContextState, scopeId: string) {
  const cause = checkedCause(rows, request, saved);
  const beforeRows = rows.slice(0, cause.index);
  const afterRows = rows.slice(0, cause.index + 1);
  // Compare at the saved cause's time so delayed processing cannot change its effect.
  // Use the same time on both sides so expiry cannot impersonate a saved correction.
  const checkedAt = Date.parse(cause.row.event.time);
  const before = memoryReferences(beforeRows, options.silo, scopeId, 'event-only', checkedAt);
  const after = memoryReferences(afterRows, options.silo, scopeId, 'event-only', checkedAt);
  checkLoadedReferences(options, rows, state, scopeId);
  let changed = false;
  for (const reference of state.references) {
    if (before.current(reference) === 'current' && after.current(reference) !== 'current') {
      changed = true;
    }
  }
  // Let polling pass an unrelated forget even when its target had already expired.
  // Still require a current target before recording any change to loaded memory.
  const target = { scopeId, memoryId: cause.data.memoryId, revision: cause.data.expectedRevision };
  if (changed && before.current(target) !== 'current') {
    throw new Error('Memory change unavailable');
  }
  return { changed, position: cause.row.sequence };
}

/** Check the reported change or look for an expired revision between changes. */
function withdrawalCause(options: Options, rows: StoredEvent[], request: Request,
  saved: MemoryContextRecord, state: MemoryContextState, scopeId: string) {
  if (request.causeId !== undefined) {
    return affected(options, rows, request, saved, state, scopeId);
  }
  return { changed: checkLoadedReferences(options, rows, state, scopeId),
    position: rows.at(-1)?.sequence ?? 0 };
}

/** Use the same command id when recovering a withdrawal after a lost reply. */
function invalidationId(binding: string, causeId: string | undefined) {
  return `memory-invalidation-${sha256HexOfJson([binding, causeId])}`;
}

/** Allow one withdrawal for facts already delivered, even after the turn ends. */
function canWithdraw(state: MemoryContextState) {
  if ((state.status !== 'loaded' && state.status !== 'ended') || state.references.length === 0) {
    return false;
  }
  for (const encoded of state.events.values()) {
    const decoded: unknown = JSON.parse(encoded);
    if (memoryContextRecordedEventSchema.parse(decoded).data.action === 'invalidated') {
      return false;
    }
  }
  return true;
}

/** Keep permission loss separate from a changed or expired fact. */
function withdrawalReason(request: Request, access: boolean) {
  if (access) return 'access_changed';
  if (request.causeId !== undefined) return 'content_changed';
  return 'expired';
}

/** Check the authority for this cause before withdrawing a private turn’s facts. */
async function detectWithdrawal(options: Options, request: Request, saved: MemoryContextRecord,
  state: MemoryContextState, scopeId: string, access: boolean) {
  if (access) {
    for (const reference of state.references) {
      if (reference.scopeId !== scopeId) throw new Error('Personal memory required');
    }
    return { changed: await lostMemoryAccess(options, saved, scopeId), position: 0 };
  }
  const rows = await history(options.store, `scope-${scopeId}`, options.silo,
    performance.now() + 10_000);
  return withdrawalCause(options, rows, request, saved, state, scopeId);
}

/** Recover the first receipt or record withdrawal against the unchanged turn. */
async function recordInvalidation(options: Options, request: Request, access = false): Promise<Receipt> {
  // Read saved history without requiring the former reader to retain access.
  // This internal command can only withdraw use of an already recorded generation.
  const chat = await readChatFacts(options.store, options.silo,
    request.conversationId, request.turnId);
  const saved = savedBinding(chat, request);
  const state = chat.memoryContext!;
  const reason = withdrawalReason(request, access);
  const id = invalidationId(state.binding, access ? reason : request.causeId);
  const receipt: Receipt = { status: 'invalidated', eventId: id,
    inputGeneration: saved.inputGeneration };
  const recorded = state.events.get(id);
  if (recorded !== undefined) {
    // Recover the durable result before expiry or unavailable memory history can hide it.
    const decoded: unknown = JSON.parse(recorded);
    const recovered = memoryContextRecordedEventSchema.parse(decoded);
    if (recovered.data.action !== 'invalidated' ||
        recovered.data.reason !== reason || recovered.commandId !== id) {
      return { status: 'refused' };
    }
    return receipt;
  }
  if (!canWithdraw(state)) return { status: 'refused' };
  const scopeId = memoryScopeId(options.silo, 'person', saved.requesterId);
  const cause = await detectWithdrawal(options, request, saved, state, scopeId, access);
  if (!cause.changed) return { status: 'unchanged' };

  const current = await readChatFacts(options.store, options.silo,
    request.conversationId, request.turnId);
  if (current.turnEnded !== chat.turnEnded ||
      current.conversationClosed !== chat.conversationClosed ||
      JSON.stringify(current.memoryContext) !== JSON.stringify(state) ||
      JSON.stringify(Array.from(current.memoryContext?.events ?? [])) !==
      JSON.stringify(Array.from(state.events))) {
    return { status: 'reload_required' };
  }
  const event = invalidationEvent(options.silo, saved, state, scopeId, cause.position, id, reason);
  foldMemoryContext(state, event);
  return appendInvalidation(options, event, current, receipt);
}

/** Keep the original turn and advance the recorded scope position only when needed. */
function invalidationEvent(silo: string, saved: MemoryContextRecord, state: MemoryContextState,
  scopeId: string, causePosition: number, id: string, reason: 'expired' | 'content_changed' | 'access_changed') {
  const positions = new Map<string, number>();
  for (const position of state.scopePositions) {
    positions.set(position.scopeId, position.position);
  }
  positions.set(scopeId, Math.max(positions.get(scopeId) ?? 0, causePosition));
  const scopePositions = [];
  for (const [savedScope, position] of positions) {
    scopePositions.push({ scopeId: savedScope, position });
  }
  const data: MemoryContextRecord = { ...saved, action: 'invalidated',
    reason, scopePositions };
  const input = serverEvent({ id, commandId: id,
    silo, subject: `conversation-${saved.conversationId}`,
    type: 'agent.memory_context_recorded',
    principal: { kind: 'system', id: 'server' },
    correlation: { conversation: saved.conversationId, turn: saved.turnId }, data });
  return memoryContextRecordedEventSchema.parse(input);
}

/** Append once and reconcile a conversation closure saved on another stream. */
async function appendInvalidation(options: Options,
  event: z.infer<typeof memoryContextRecordedEventSchema>, before: ChatFacts,
  receipt: Receipt): Promise<Receipt> {
  const command = { event, expectedSequence: before.sequence, historyChecked: true as const,
    deadline: performance.now() + 2000 };
  try {
    const result = await options.store.append(command);
    if (result.status === 'conflict') return { status: 'reload_required' };
    if (result.status !== 'appended') return { status: 'unavailable' };
    // Reconcile participation closure separately because it uses another stream.
    const current = await readChatFacts(options.store, options.silo,
      event.data.conversationId, event.data.turnId);
    if (current.conversationClosed !== before.conversationClosed ||
        current.turnEnded !== before.turnEnded) return { status: 'reload_required' };
    return receipt;
  } catch {
    // Recover uncertain appends from history on a later call; never append twice here.
    return { status: 'unavailable' };
  }
}

/** Verify a change or expiry without requiring the former reader’s permission. */
export async function invalidateMemoryContext(options: Options, input: Request): Promise<Receipt> {
  try {
    const request = requestSchema.parse(input);
    return await recordInvalidation(options, request);
  } catch {
    return { status: 'refused' };
  }
}

/** Require confirmed permission loss without accepting a caller’s change id. */
export async function invalidateMemoryAccess(options: Options, input: Request): Promise<Receipt> {
  try {
    const request = requestSchema.parse(input);
    if (request.causeId !== undefined) return { status: 'refused' };
    return await recordInvalidation(options, request, true);
  } catch {
    return { status: 'unavailable' };
  }
}
