/** @file Confirm a withdrawal against the original turn and save one recoverable receipt. */

import { isDeepStrictEqual } from 'node:util';

import { z } from 'zod';

import type { Binding } from '@opencrane/authz/client';
import { readChatFacts } from '@opencrane/conversations-history-summary';
import type { ChatFacts } from '@opencrane/conversations-history-summary/types';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { history } from '@opencrane/event-store/event-history';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { serverEvent } from '@opencrane/event-store-commands/server-event';
import { AppendStatus } from '@opencrane/event-store-receipts';
import { memoryCorrectedEventSchema, memoryForgottenEventSchema } from '@opencrane/events-memory-records';
import { ConversationMode } from '@opencrane/events-conversations/modes';
import { sharedChildContext } from '@opencrane/events-conversations-membership/children';
import { sha256HexOfJson } from '@opencrane/events-digest';
import { PrincipalKind } from '@opencrane/events-envelope';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { MemoryChangeEventType } from '@opencrane/events-memory-changes';
import {
  memoryContextRecordedEventSchema, readRecordedContext,
} from '@opencrane/events-memory-context';
import type { MemoryContextRecord } from '@opencrane/events-memory-context/types';
import {
  MemoryContextAction, MemoryContextEventType, MemoryContextReason,
} from '@opencrane/events-memory-context/values';
import { foldMemoryContext } from '@opencrane/memory-recorded-facts/memory-context-fold';
import type {
  MemoryContextState,
} from '@opencrane/memory-recorded-facts/memory-context-fold.types';
import { memoryReferences } from '@opencrane/memory-recorded-facts/memory-lineage';
import {
  eventOnly, RevisionStatus,
} from '@opencrane/memory-recorded-facts/memory-lineage.types';
import { memoryScopeId } from '@opencrane/projections-memory-key-custody';
import { MemoryScopeKind } from '@opencrane/protocol-memory-reads/values';

import { lostMemoryAccess } from './access-loss.ts';

/** Tell the caller whether to clear a reply, keep watching or check saved history again. */
export const WithdrawalReceipt = {
  /** The turn has a saved withdrawal. Use its event id to identify the receipt. */
  Invalidated: MemoryContextAction.Invalidated,
  /** The change did not affect this turn. Advance the watcher to the next event. */
  Unchanged: 'unchanged',
  /** The request did not identify a fact the turn can withdraw. */
  Refused: 'refused',
  /** A concurrent update changed the conversation. Read the recorded turn again. */
  ReloadRequired: 'reload_required',
  /** The caller cannot confirm access or the result of a write. */
  Unavailable: 'unavailable',
} as const;

const evidenceUnavailable = 'Memory evidence unavailable';
const changeUnavailable = 'Memory change unavailable';
const serverId = 'server';
const appendTimeoutMs = 2_000;
const identifier = recordIdSchema;
const requestSchema = z.strictObject({
  conversationId: identifier, turnId: identifier, threadId: identifier,
  inputGeneration: identifier, causeId: identifier.optional(),
});

type Request = z.infer<typeof requestSchema>;
type Options = { silo: string; store: EventStore; binding?: Binding };
type Withdrawal = ReturnType<typeof withdrawalFor>;
type Saved = typeof WithdrawalReceipt.Invalidated;
type Outcome = typeof WithdrawalReceipt[keyof typeof WithdrawalReceipt];
type Receipt =
  | { status: Saved; eventId: string; inputGeneration: string }
  | { status: Exclude<Outcome, Saved> };

/** Require the exact private turn and the person who loaded the facts. */
function withdrawalFor(chat: ChatFacts, request: Request, access: boolean)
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
function withdrawalCause(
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
function canWithdraw(state: MemoryContextState)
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

/** Check the authority for this cause before withdrawing a private turn’s facts. */
async function detectWithdrawal(
  options: Options, withdrawal: Withdrawal, scopeId: string, access: boolean,
)
{
  const { saved, state } = withdrawal;
  if (access) {
    for (const reference of state.references) {
      if (reference.scopeId !== scopeId)
        throw new Error('Personal memory required');
    }
    return { changed: await lostMemoryAccess(options, saved, scopeId), position: 0 };
  }
  const rows = await history(options.store, `scope-${scopeId}`, options.silo,
    performance.now() + 10_000);
  return withdrawalCause(options, rows, withdrawal, scopeId);
}

/**
 * Match the saved fields and references. Map equality alone ignores insertion order.
 * A different order can change which preparation belongs to a turn.
 */
function sameTurnHistory(current: MemoryContextState | undefined, saved: MemoryContextState)
{
  if (!current || !isDeepStrictEqual(current, saved))
    return false;
  const latest = Array.from(current.events);
  const earlier = Array.from(saved.events);
  return isDeepStrictEqual(latest, earlier);
}

/** Recover the first receipt or record withdrawal against the unchanged turn. */
async function recordInvalidation(
  options: Options, request: Request, access = false,
): Promise<Receipt>
{
  // Read saved history without requiring the former reader to retain access.
  // This internal command can only withdraw use of an already recorded generation.
  const chat = await readChatFacts(options.store, options.silo,
    request.conversationId, request.turnId);
  const withdrawal = withdrawalFor(chat, request, access);
  const { state, saved, reason, id } = withdrawal;
  const receipt: Receipt = { status: WithdrawalReceipt.Invalidated, eventId: id,
    inputGeneration: saved.inputGeneration };
  const recorded = state.events.get(id);
  if (recorded !== undefined) {
    // Recover the durable result before expiry or unavailable memory history can hide it.
    const recovered = readRecordedContext(recorded);
    if (recovered.data.action !== MemoryContextAction.Invalidated ||
        recovered.data.reason !== reason || recovered.commandId !== id) {
      return { status: WithdrawalReceipt.Refused };
    }
    return receipt;
  }
  if (!canWithdraw(state))
    return { status: WithdrawalReceipt.Refused };
  const scopeId = memoryScopeId(options.silo, MemoryScopeKind.Person, saved.requesterId);
  const cause = await detectWithdrawal(options, withdrawal, scopeId, access);
  if (!cause.changed)
    return { status: WithdrawalReceipt.Unchanged };

  const current = await readChatFacts(options.store, options.silo,
    request.conversationId, request.turnId);
  if (current.turnEnded !== chat.turnEnded ||
      current.conversationClosed !== chat.conversationClosed ||
      !sameTurnHistory(current.memoryContext, state)) {
    return { status: WithdrawalReceipt.ReloadRequired };
  }
  const event = invalidationEvent(options.silo, withdrawal, scopeId, cause.position);
  foldMemoryContext(state, event);
  return appendInvalidation(options, event, current, receipt);
}

/** Keep the original turn and advance the recorded scope position only when needed. */
function invalidationEvent(
  silo: string, withdrawal: Withdrawal, scopeId: string, causePosition: number,
)
{
  const { saved, state, id, reason } = withdrawal;
  const positions = new Map<string, number>();
  for (const position of state.scopePositions) {
    positions.set(position.scopeId, position.position);
  }
  positions.set(scopeId, Math.max(positions.get(scopeId) ?? 0, causePosition));
  const scopePositions: MemoryContextRecord['scopePositions'] = [];
  for (const [savedScope, position] of positions) {
    scopePositions.push({ scopeId: savedScope, position });
  }
  const data: MemoryContextRecord = { ...saved, action: MemoryContextAction.Invalidated,
    reason, scopePositions };
  const input = serverEvent({
    id, commandId: id,
    silo, subject: `conversation-${saved.conversationId}`,
    type: MemoryContextEventType.Recorded,
    principal: { kind: PrincipalKind.System, id: serverId },
    correlation: { conversation: saved.conversationId, turn: saved.turnId }, data });
  return memoryContextRecordedEventSchema.parse(input);
}

/** Append once and reconcile a conversation closure saved on another stream. */
async function appendInvalidation(options: Options,
  event: z.infer<typeof memoryContextRecordedEventSchema>, before: ChatFacts,
  receipt: Receipt): Promise<Receipt>
{
  const command = { event, expectedSequence: before.sequence, historyChecked: true as const,
    deadline: performance.now() + appendTimeoutMs };
  try
  {
    const result = await options.store.append(command);
    if (result.status === AppendStatus.Conflict)
      return { status: WithdrawalReceipt.ReloadRequired };
    if (result.status !== AppendStatus.Appended)
      return { status: WithdrawalReceipt.Unavailable };
    // Reconcile participation closure separately because it uses another stream.
    const current = await readChatFacts(options.store, options.silo,
      event.data.conversationId, event.data.turnId);
    if (current.conversationClosed !== before.conversationClosed ||
        current.turnEnded !== before.turnEnded)
      return { status: WithdrawalReceipt.ReloadRequired };
    return receipt;
  }
  catch
  {
    // Recover uncertain appends from history on a later call; never append twice here.
    return { status: WithdrawalReceipt.Unavailable };
  }
}

/** Verify a change or expiry without requiring the former reader’s permission. */
export async function invalidateMemoryContext(options: Options, input: Request): Promise<Receipt>
{
  try
  {
    const request = requestSchema.parse(input);
    return await recordInvalidation(options, request);
  }
  catch
  {
    return { status: WithdrawalReceipt.Refused };
  }
}

/** Require confirmed permission loss without accepting a caller’s change id. */
export async function invalidateMemoryAccess(options: Options, input: Request): Promise<Receipt>
{
  try
  {
    const request = requestSchema.parse(input);
    if (request.causeId !== undefined)
      return { status: WithdrawalReceipt.Refused };
    return await recordInvalidation(options, request, true);
  }
  catch
  {
    return { status: WithdrawalReceipt.Unavailable };
  }
}
