/** @file Save the facts in a Recall reply only while the approved private turn can receive it. */

import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';

import { readChatFacts } from '@opencrane/conversations-history-summary';
import { serverEvent } from '@opencrane/event-store-commands/server-event';
import { AppendStatus } from '@opencrane/event-store-receipts';
import { sha256Hex as digest } from '@opencrane/events-digest';
import { PrincipalKind } from '@opencrane/events-envelope';
import {
  memoryContextRecordedEventSchema, readRecordedContext,
} from '@opencrane/events-memory-context';
import type { MemoryContextRecord } from '@opencrane/events-memory-context/types';
import {
  MemoryContextAction, MemoryContextEventType, MemoryContextReason, MemoryDelivery,
} from '@opencrane/events-memory-context/values';
import type { MemoryOptions } from '@opencrane/memory/access/types';
import { memorySnapshot } from '@opencrane/memory-history';
import { foldMemoryContext } from '@opencrane/memory-recorded-facts/memory-context-fold';
import type {
  MemoryContextState,
} from '@opencrane/memory-recorded-facts/memory-context-fold.types';
import { RevisionStatus } from '@opencrane/memory-recorded-facts/memory-lineage.types';
import type { MemoryContext } from '@opencrane/memory-tools/tool-context.types';

import type {
  RecallDelivery, RecallEvidence, RecallPosition, Snapshot,
} from './recall-references.types.ts';

const serverId = 'server';
const millisecondsPerSecond = 1_000;
const turnEnded = 'Memory turn ended';

/** Read the conversation before starting the short access checks for a delivery. */
export async function readRecallContext(
  options: MemoryOptions, context: MemoryContext, isolate = false,
): Promise<RecallEvidence>
{
  let prepared = false;
  /** Prevent a second full history read after preparing an isolated turn. */
  async function* readStream(...args: Parameters<typeof options.store.readStream>)
  {
    if (prepared && args[1] === 1)
      throw new Error('Memory history unavailable');
    yield* options.store.readStream(...args);
  }
  const store = isolate ? { readStream, clock: options.store.clock } : options.store;
  /** Include later changes to this conversation before allowing delivery. */
  function refresh()
  {
    return readChatFacts(store, options.silo, context.conversation, context.turn);
  }
  const chat = await refresh();
  prepared = true;
  if (chat.conversationClosed) {
    throw new Error(turnEnded);
  }
  const events = chat.memoryContext?.events.values();
  const first = events?.next();
  const encoded = first?.value;
  let saved: MemoryContextRecord | undefined;
  if (encoded !== undefined) {
    const receipt = readRecordedContext(encoded);
    saved = receipt.data;
  }
  const inputGeneration = saved?.inputGeneration ?? randomUUID();
  return { chat, saved, inputGeneration, refresh };
}

/** Describe the prepared input without storing any private text. */
function preparedRecord(context: MemoryContext, state: Snapshot, inputGeneration: string)
{
  const data: MemoryContextRecord = {
    conversationId: context.conversation, turnId: context.turn, requesterId: context.requester,
    assistantId: context.assistant, computerId: context.computer, generation: context.generation,
    threadId: context.thread, inputGeneration,
    projectionGeneration: state.generation, action: MemoryContextAction.Prepared, delivery: null,
    callDigest: null, dispatchDigest: null, additions: [], scopePositions: [],
    byteCount: 0, hasOmissions: false, reason: MemoryContextReason.None,
  };
  return data;
}

/** Check the next state and save it only if the conversation has not moved. */
async function appendRecord(
  options: MemoryOptions, context: MemoryContext, data: MemoryContextRecord, position: RecallPosition,
)
{
  const { previous, sequence, checkedAt } = position;
  const id = randomUUID();
  const subject = `conversation-${context.conversation}`;
  const principal = { kind: PrincipalKind.System, id: serverId } as const;
  const correlation = { conversation: context.conversation, turn: context.turn };
  const time = new Date(checkedAt).toISOString();
  const input = serverEvent({
    id, commandId: id, silo: options.silo, subject, type: MemoryContextEventType.Recorded,
    principal, time, correlation, data,
  });
  const event = memoryContextRecordedEventSchema.parse(input);
  const next = foldMemoryContext(previous, event);
  const remaining = context.exp * millisecondsPerSecond - Date.now();
  if (remaining <= 0) {
    throw new Error('Memory context expired');
  }
  const command = { event, expectedSequence: sequence, historyChecked: true as const,
    deadline: performance.now() + remaining };
  const result = await options.store.append(command);
  // Keep uncertain work consumed. A later read can recover evidence, never resend this reply.
  if (result.status === AppendStatus.Conflict) {
    throw new Error('Memory evidence conflict');
  }
  if (result.status !== AppendStatus.Appended) {
    throw new Error('Memory evidence unavailable');
  }
  return next;
}

/** Record the returned revisions before the assistant can receive the page. */
export async function recordRecall(
  options: MemoryOptions, context: MemoryContext, delivery: RecallDelivery,
): Promise<void>
{
  const { rights, snapshot, page, byteCount, evidence, references } = delivery;
  const { inputGeneration } = evidence;
  let previous = evidence.chat.memoryContext;
  let chat = evidence.chat;
  const data = preparedRecord(context, snapshot, inputGeneration);
  const position = { scopeId: rights.scope.scopeId, position: snapshot.position };
  data.scopePositions = [position];
  const additions: MemoryContextRecord['additions'] = [];
  let hasOmissions = page.nextCursor !== null;
  for (const fact of page.facts) {
    if ('reason' in fact) {
      hasOmissions = true;
      continue;
    }
    const reference = { scopeId: rights.scope.scopeId,
      memoryId: fact.memoryId, revision: fact.revision };
    additions.push(reference);
  }
  /** Check the snapshot, access and references at the same point in the turn. */
  async function confirm()
  {
    const current = await memorySnapshot(options, rights.scope);
    // Include reports saved during the query before choosing the conditional append position.
    chat = await currentRecallChat(evidence, previous);
    // Check the original access positions after every awaited projection read.
    await rights.confirm();
    const checkedAt = Date.now();
    if (current.position !== snapshot.position || current.generation !== snapshot.generation ||
        context.exp * millisecondsPerSecond <= checkedAt) {
      throw new Error('Memory changed before delivery');
    }
    for (const reference of additions) {
      if (references.current(reference, checkedAt) !== RevisionStatus.Current) {
        throw new Error('Memory reference unavailable');
      }
    }
    return checkedAt;
  }
  if (!previous) {
    const checkedAt = await confirm();
    const expected = { previous, sequence: chat.sequence, checkedAt };
    previous = await appendRecord(options, context, data, expected);
  }
  const loaded: MemoryContextRecord = {
    ...data, action: MemoryContextAction.Loaded, delivery: MemoryDelivery.Recall,
    callDigest: digest(context.callId), dispatchDigest: context.dispatch.permitDigest,
    additions, byteCount, hasOmissions };
  // Save the exact time used for every addition and dependency check.
  const checkedAt = await confirm();
  const expected = { previous, sequence: chat.sequence, checkedAt };
  previous = await appendRecord(options, context, loaded, expected);
  // Refuse delivery if the participation stream closed during the append.
  // Keep saved references as ended accounting when the summary reads that close.
  await confirm();
}

/** Refuse a competing load or a turn that ended during preparation. */
async function currentRecallChat(evidence: RecallEvidence, previous: MemoryContextState | undefined)
{
  // Read only changes after preparation. A competing Memory load still refuses this call.
  const chat = await evidence.refresh();
  if (!isDeepStrictEqual(chat.memoryContext, previous)) {
    throw new Error('Memory input changed');
  }
  if (chat.turnEnded || chat.conversationClosed) {
    throw new Error(turnEnded);
  }
  return chat;
}
