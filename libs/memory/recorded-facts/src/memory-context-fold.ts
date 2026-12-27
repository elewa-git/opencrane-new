/** @file Rebuild the facts supplied to a turn without authorising another call. */
import {
  memoryContextRecordedDataSchema,
  memoryContextRecordedEventSchema,
} from '@opencrane/events-memory-context';
import type { MemoryContextRecord } from '@opencrane/events-memory-context/types';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import type { MemoryContextState, Reference } from './memory-context-fold.types.ts';

const fields = memoryContextRecordedDataSchema.shape;
const action = fields.action.enum;
const reason = fields.reason.enum;
const delivery = fields.delivery.unwrap().enum;
const maximumFacts = 32;
const maximumScopes = 3;
const maximumRecallCalls = 4;
const maximumRecallBytes = 65_536;

/** Tie each saved context to the same turn, requester, computer and generations. */
function binding(silo: string, data: MemoryContextRecord)
{
  return JSON.stringify([silo, data.conversationId, data.turnId, data.requesterId,
    data.assistantId, data.computerId, data.generation, data.threadId,
    data.inputGeneration, data.projectionGeneration]);
}

/** Keep the original revisions across pages and reject duplicate additions. */
function addReferences(previous: Reference[], data: MemoryContextRecord)
{
  const references = [...previous];
  const additions = new Set<string>();
  for (const reference of data.additions) {
    const key = JSON.stringify([reference.scopeId, reference.memoryId]);
    /** Identify the fact within its own scope. */
    function sameFact(saved: Reference)
    {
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
  if (references.length > maximumFacts) {
    throw new Error('Memory reference limit exceeded');
  }
  return references;
}

/** Check how the recorded position of each scope changes as facts are loaded. */
function positions(previous: MemoryContextState['scopePositions'], data: MemoryContextRecord)
{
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
  if (saved.size > maximumScopes) {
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
function load(state: MemoryContextState, data: MemoryContextRecord)
{
  if (data.delivery === delivery.initial) {
    if (state.initialLoaded || state.recallCalls > 0) {
      throw new Error('Initial memory already loaded');
    }
    state.initialLoaded = true;
    state.initialBytes = data.byteCount;
  } else {
    // The event schema requires both digests for a Recall delivery.
    const call = data.callDigest!;
    const dispatch = data.dispatchDigest!;
    if (state.calls.has(call) || state.dispatches.has(dispatch)) {
      throw new Error('Memory call already recorded');
    }
    state.calls.add(call);
    state.dispatches.add(dispatch);
    state.recallCalls++;
    state.recallBytes += data.byteCount;
    if (state.recallCalls > maximumRecallCalls || state.recallBytes > maximumRecallBytes) {
      throw new Error('Memory recall limit exceeded');
    }
  }
  state.references = addReferences(state.references, data);
  state.hasOmissions ||= data.hasOmissions;
}

/** Reject a recorded step that cannot follow the previous state. */
function requireTransition(
  previous: MemoryContextState | undefined,
  data: MemoryContextRecord,
)
{
  if ((!previous && data.action !== action.prepared) || (previous && data.action === action.prepared)) {
    throw new Error('Memory preparation missing or repeated');
  }
  const withdrawal = data.action === action.invalidated &&
    (data.reason === reason.content_changed || data.reason === reason.expired ||
      data.reason === reason.access_changed);
  if ((previous?.status === action.ended && !withdrawal) ||
      (previous?.status === action.invalidated && data.action !== action.ended)) {
    throw new Error('Memory context ended');
  }
}

/** Start the turn with no delivered facts, consumed calls or permission to execute. */
function initialState(identity: string): MemoryContextState
{
  return {
    binding: identity,
    status: action.prepared,
    references: [],
    scopePositions: [],
    recallCalls: 0,
    recallBytes: 0,
    initialLoaded: false,
    initialBytes: 0,
    reason: reason.none,
    hasOmissions: false,
    events: new Map<string, string>(),
    calls: new Set<string>(),
    dispatches: new Set<string>(),
    executionAvailable: false,
  };
}

/** Rebuild what the turn received without granting permission for a new call. */
export function foldMemoryContext(
  previous: MemoryContextState | undefined,
  input: EventEnvelope,
): MemoryContextState
{
  const event = memoryContextRecordedEventSchema.parse(input);
  const data = event.data;
  const identity = binding(event.silo, data);
  const encoded = JSON.stringify(event);
  if (previous && previous.binding !== identity) {
    throw new Error('Memory context changed');
  }
  const duplicate = previous?.events.get(event.id);
  if (previous && duplicate !== undefined) {
    if (duplicate !== encoded) {
      throw new Error('Memory evidence changed');
    }
    return previous;
  }
  requireTransition(previous, data);
  const state = previous ? structuredClone(previous) : initialState(identity);
  state.scopePositions = positions(state.scopePositions, data);
  if (data.action === action.loaded) {
    load(state, data);
  }
  // Retain completion when later evidence only withdraws a pending private reply.
  if (previous?.status !== action.ended) {
    state.status = data.action;
    state.reason = data.reason;
  }
  state.events.set(event.id, encoded);
  return state;
}
