import { serverEvent } from '@opencrane/event-store/server-event';
import { sha256Hex as digest } from '@opencrane/events-digest';
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { memoryContextRecordedEventSchema } from '@opencrane/events-memory-context';
import type { MemoryContextRecord } from '@opencrane/events-memory-context/types';
import { type memoryReferences } from '@opencrane/memory-recorded-facts/memory-lineage';
import { foldMemoryContext } from '@opencrane/memory-recorded-facts/memory-context-fold';
import type { MemoryContextState } from '@opencrane/memory-recorded-facts/memory-context-fold.types';
import type { MemoryContext } from '@opencrane/memory-tools/tool-context.types';
import type { memoryRights } from '@opencrane/models/memory-context';
import { readChatFacts } from '@opencrane/conversations/chat-summary';
import type { MemoryOptions } from '@opencrane/memory/access/types';
import { memorySnapshot, type listFacts } from '@opencrane/memory-history';

type Rights = Awaited<ReturnType<typeof memoryRights>>;
type Snapshot = Awaited<ReturnType<typeof memorySnapshot>>;
type Page = Awaited<ReturnType<typeof listFacts>>['page'];
/** Read the conversation before starting the short access checks for a delivery. */
export async function readRecallContext(options: MemoryOptions, context: MemoryContext,
  isolate = false) {
  // Read history before starting the final short access checks.
  let prepared = false;
  /** Prevent a second full history read after preparing an isolated turn. */
  async function* readStream(...args: Parameters<typeof options.store.readStream>) {
    if (prepared && args[1] === 1) throw new Error('Memory history unavailable');
    yield* options.store.readStream(...args);
  }
  const store = isolate ? { readStream, clock: options.store.clock } : options.store;
  /** Include later changes to this conversation before allowing delivery. */
  function refresh() {
    return readChatFacts(store, options.silo, context.conversation, context.turn);
  }
  const chat = await refresh();
  prepared = true;
  if (chat.conversationClosed) {
    throw new Error('Memory turn ended');
  }
  const events = chat.memoryContext?.events.values();
  const encoded = events?.next().value;
  let saved: MemoryContextRecord | undefined;
  if (encoded !== undefined) {
    const decoded: unknown = JSON.parse(encoded);
    saved = memoryContextRecordedEventSchema.parse(decoded).data;
  }
  const inputGeneration = saved?.inputGeneration ?? randomUUID();
  return { chat, saved, inputGeneration, refresh };
}
/** Describe the prepared input without storing any private text. */
function record(context: MemoryContext, state: Snapshot, inputGeneration: string) {
  const data: MemoryContextRecord = {
    conversationId: context.conversation, turnId: context.turn, requesterId: context.requester,
    assistantId: context.assistant, computerId: context.computer, generation: context.generation,
    threadId: context.thread, inputGeneration,
    projectionGeneration: state.generation, action: 'prepared', delivery: null,
    callDigest: null, dispatchDigest: null, additions: [], scopePositions: [],
    byteCount: 0, hasOmissions: false, reason: 'none',
  };
  return data;
}
/** Check the next state and save it only if the conversation has not moved. */
async function appendRecord(options: MemoryOptions, context: MemoryContext,
  data: MemoryContextRecord, previous: MemoryContextState | undefined, sequence: number,
  checkedAt: number) {
  const id = randomUUID();
  const input = serverEvent({ id, commandId: id,
    silo: options.silo, subject: `conversation-${context.conversation}`,
    type: 'agent.memory_context_recorded',
    principal: { kind: 'system', id: 'server' }, time: new Date(checkedAt).toISOString(),
    correlation: { conversation: context.conversation, turn: context.turn }, data });
  const event = memoryContextRecordedEventSchema.parse(input);
  const next = foldMemoryContext(previous, event);
  const remaining = context.exp * 1000 - Date.now();
  if (remaining <= 0) {
    throw new Error('Memory context expired');
  }
  const command = { event, expectedSequence: sequence, historyChecked: true as const,
    deadline: performance.now() + remaining };
  const result = await options.store.append(command);
  // Keep uncertain work consumed. A later read can recover evidence, never resend this reply.
  if (result.status === 'conflict') {
    throw new Error('Memory evidence conflict');
  }
  if (result.status !== 'appended') {
    throw new Error('Memory evidence unavailable');
  }
  return { state: next, sequence: result.sequence };
}

/** Record the returned revisions before the assistant can receive the page. */
export async function recordRecall(options: MemoryOptions, context: MemoryContext,
  rights: Rights, snapshot: Snapshot, page: Page, byteCount: number,
  evidence: Awaited<ReturnType<typeof readRecallContext>>,
  references: ReturnType<typeof memoryReferences>) {
  const { inputGeneration } = evidence;
  let previous = evidence.chat.memoryContext;
  let chat = evidence.chat;
  const data = record(context, snapshot, inputGeneration);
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
  async function confirm() {
    const current = await memorySnapshot(options, rights.scope);
    // Include reports saved during the query before choosing the conditional append position.
    chat = await currentRecallChat(evidence, previous);
    // Check the original access positions after every awaited projection read.
    await rights.confirm();
    const checkedAt = Date.now();
    if (current.position !== snapshot.position || current.generation !== snapshot.generation ||
        context.exp * 1000 <= checkedAt) {
      throw new Error('Memory changed before delivery');
    }
    for (const reference of additions) {
      if (references.current(reference, checkedAt) !== 'current') {
        throw new Error('Memory reference unavailable');
      }
    }
    return checkedAt;
  }
  if (!previous) {
    const checkedAt = await confirm();
    const prepared = await appendRecord(options, context, data, previous, chat.sequence, checkedAt);
    previous = prepared.state;
  }
  const loaded: MemoryContextRecord = { ...data, action: 'loaded', delivery: 'recall',
    callDigest: digest(context.callId), dispatchDigest: context.dispatch.permitDigest,
    additions, byteCount, hasOmissions };
  // Save the exact time used for every addition and dependency check.
  const checkedAt = await confirm();
  const delivered = await appendRecord(options, context, loaded, previous, chat.sequence, checkedAt);
  previous = delivered.state;
  // Refuse delivery if the participation stream closed during the append.
  // Keep saved references as ended accounting when the summary reads that close.
  await confirm();
}

/** Refuse a competing load or a turn that ended during preparation. */
async function currentRecallChat(evidence: Awaited<ReturnType<typeof readRecallContext>>,
  previous: MemoryContextState | undefined) {
  // Read only changes after preparation. A competing Memory load still refuses this call.
  const chat = await evidence.refresh();
  if (!isDeepStrictEqual(chat.memoryContext, previous)) {
    throw new Error('Memory input changed');
  }
  if (chat.turnEnded || chat.conversationClosed) {
    throw new Error('Memory turn ended');
  }
  return chat;
}
