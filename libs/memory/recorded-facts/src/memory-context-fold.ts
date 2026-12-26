/** @file Rebuild the facts supplied to a turn without authorising another call. */
import { memoryContextRecordedEventSchema, type MemoryContextRecord } from '@opencrane/events/memory-context';
import type { EventEnvelope } from '@opencrane/events-envelope/types';

type Reference = MemoryContextRecord['additions'][number];
/** Keep the facts and delivery limits recorded for a turn, without a live permission. */
export type MemoryContextState = {
  binding: string;
  status: MemoryContextRecord['action'];
  references: Reference[];
  scopePositions: MemoryContextRecord['scopePositions'];
  recallCalls: number;
  recallBytes: number;
  initialLoaded: boolean;
  initialBytes: number;
  reason: MemoryContextRecord['reason'];
  hasOmissions: boolean;
  events: Map<string, string>;
  calls: Set<string>;
  dispatches: Set<string>;
  executionAvailable: false;
};
/** Tie each saved context to the same turn, requester, computer and generations. */
function binding(silo: string, data: MemoryContextRecord) {
  return JSON.stringify([silo, data.conversationId, data.turnId, data.requesterId,
    data.assistantId, data.computerId, data.generation, data.threadId,
    data.inputGeneration, data.projectionGeneration]);
}
/** Keep the original revisions across pages and reject duplicate additions. */
function addReferences(previous: Reference[], data: MemoryContextRecord) {
  const references = [...previous];
  const additions = new Set<string>();
  for (const reference of data.additions) {
    const key = JSON.stringify([reference.scopeId, reference.memoryId]);
    /** Identify the fact within its own scope. */
    function sameFact(saved: Reference) {
      return saved.scopeId === reference.scopeId && saved.memoryId === reference.memoryId;
    }
    const saved = references.find(sameFact);
    if (additions.has(key) || (saved && saved.revision !== reference.revision)) {
      throw new Error('Memory reference changed or repeated');
    }
    additions.add(key);
    if (!saved) {
      references.push(reference);
    }
  }
  if (references.length > 32) {
    throw new Error('Memory reference limit exceeded');
  }
  return references;
}
/** Check how the recorded position of each scope changes as facts are loaded. */
function positions(previous: MemoryContextState['scopePositions'], data: MemoryContextRecord) {
  const saved = new Map<string, number>();
  for (const position of previous) {
    saved.set(position.scopeId, position.position);
  }
  const supplied = new Set<string>();
  for (const position of data.scopePositions) {
    if (supplied.has(position.scopeId) || position.position < (saved.get(position.scopeId) ?? 0)) {
      throw new Error('Memory scope position changed or repeated');
    }
    supplied.add(position.scopeId);
    saved.set(position.scopeId, position.position);
  }
  for (const reference of data.additions) {
    if (!supplied.has(reference.scopeId)) {
      throw new Error('Memory scope position missing');
    }
  }
  if (saved.size > 3) {
    throw new Error('Memory scope limit exceeded');
  }
  const result: MemoryContextState['scopePositions'] = [];
  for (const [scopeId, position] of saved) {
    const savedPosition = { scopeId, position };
    result.push(savedPosition);
  }
  return result;
}
/** Apply the saved references and byte limits to this turn. */
function load(state: MemoryContextState, data: MemoryContextRecord) {
  if (data.delivery === 'initial') {
    if (state.initialLoaded || state.recallCalls > 0) {
      throw new Error('Initial memory already loaded');
    }
    state.initialLoaded = true;
    state.initialBytes = data.byteCount;
  } else {
    if (state.calls.has(data.callDigest!) || state.dispatches.has(data.dispatchDigest!)) {
      throw new Error('Memory call already recorded');
    }
    state.calls.add(data.callDigest!);
    state.dispatches.add(data.dispatchDigest!);
    state.recallCalls++;
    state.recallBytes += data.byteCount;
    if (state.recallCalls > 4 || state.recallBytes > 65536) {
      throw new Error('Memory recall limit exceeded');
    }
  }
  state.references = addReferences(state.references, data);
  state.hasOmissions ||= data.hasOmissions;
}

/** Reject a recorded step that cannot follow the previous state. */
function requireTransition(previous: MemoryContextState | undefined, data: MemoryContextRecord) {
  if ((!previous && data.action !== 'prepared') || (previous && data.action === 'prepared')) {
    throw new Error('Memory preparation missing or repeated');
  }
  const withdrawal = data.action === 'invalidated' &&
    (data.reason === 'content_changed' || data.reason === 'expired' ||
      data.reason === 'access_changed');
  if ((previous?.status === 'ended' && !withdrawal) ||
      (previous?.status === 'invalidated' && data.action !== 'ended')) {
    throw new Error('Memory context ended');
  }
}

// Rebuild evidence only. Saved references never recreate a dispatch pass or a live process.
/** Rebuild what the turn received without granting permission for a new call. */
export function foldMemoryContext(previous: MemoryContextState | undefined,
  input: EventEnvelope): MemoryContextState {
  const event = memoryContextRecordedEventSchema.parse(input);
  const data = event.data;
  const identity = binding(event.silo, data);
  const encoded = JSON.stringify(event);
  if (previous && previous.binding !== identity) {
    throw new Error('Memory context changed');
  }
  const duplicate = previous?.events.get(event.id);
  if (duplicate !== undefined) {
    if (duplicate !== encoded) {
      throw new Error('Memory evidence changed');
    }
    return previous!;
  }
  requireTransition(previous, data);
  const state: MemoryContextState = previous ? structuredClone(previous) : {
    binding: identity, status: 'prepared', references: [], scopePositions: [],
    recallCalls: 0, recallBytes: 0, initialLoaded: false, initialBytes: 0, reason: 'none',
    hasOmissions: false,
    events: new Map<string, string>(), calls: new Set<string>(), dispatches: new Set<string>(), executionAvailable: false,
  };
  state.scopePositions = positions(state.scopePositions, data);
  if (data.action === 'loaded') {
    load(state, data);
  }
  // Retain completion when later evidence only withdraws a pending private reply.
  if (previous?.status !== 'ended') {
    state.status = data.action;
    state.reason = data.reason;
  }
  state.events.set(event.id, encoded);
  return state;
}
