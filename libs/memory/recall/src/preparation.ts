import { rememberPreparationMs } from '@opencrane/events/memory-recall';
import { recallReferences } from './recall-references.ts';
import { randomUUID } from 'node:crypto';
import { memoryHistory } from '@opencrane/memory/access-history';
import type { MemoryContext } from '@opencrane/memory-tools/tool-context.types';
import { memoryRights } from '@opencrane/models/memory-context';
import { prepareMemoryReads } from '@opencrane/models/memory-preparation';
import { prepareLoadedMemory } from '@opencrane/models/loaded-memory';
import type { parseMemoryRequest } from '@opencrane/models/mcp';
import type { MemoryOptions } from '@opencrane/memory/access/types';

import { listFacts } from '@opencrane/memory-history';
import { readRecallContext } from './recall-delivery.ts';
import { recallProofBytes } from './recall-proof.ts';
import { measureMemoryOperation } from '@opencrane/memory-operations/operations';

/** Tie the saved preparation to this turn, tool, scope and request body. */
function binding(context: MemoryContext) {
  const { silo, requester, assistant, computer, generation, conversation, turn, thread,
    operation, scopes, bodyDigest, callId, requestId } = context;
  return JSON.stringify({ silo, requester, assistant, computer, generation, conversation,
    turn, thread, operation, scopes, bodyDigest, callId, requestId });
}

/** Read private facts only after checking access, before the final signed request. */
async function load(options: MemoryOptions, context: MemoryContext,
  parsed: ReturnType<typeof parseMemoryRequest>, secret: string) {
  const deadline = performance.now() + 10_000;
  const input = parsed.input;
  if (!input || context.silo !== options.silo) {
    throw new Error('Memory preparation refused');
  }
  const evidence = await readRecallContext(options, context, true);
  const access = await prepareMemoryReads(options.store, options.binding, context, parsed);
  if (input.operation === 'remember') {
    let memory: Awaited<ReturnType<typeof prepareLoadedMemory>> | undefined;
    if (evidence.chat.memoryContext?.initialLoaded) {
      memory = await prepareLoadedMemory(options.store, options.binding, context,
        access.activity.conversation, performance.now() + 10_000);
    }
    const rows = await readScope(options, input.scopeId);
    return { operation: 'remember' as const, evidence, access, memory, rows };
  }
  if (input.operation !== 'recall') {
    const rows = await readScope(options, input.scopeId);
    // Keep event data only. Check permissions afresh when the signed change arrives.
    return { operation: input.operation, evidence, access, rows };
  }
  // Check access before reading private facts, then discard this permission result.
  const { scope } = await memoryRights(options.store, options.binding, context, parsed,
    performance.now() + 2000, undefined, access);

  const query = { q: input.query, cursor: input.cursor };
  const emptyReply = { jsonrpc: '2.0', id: parsed.request.id,
    result: { content: [], structuredContent: null } };
  const envelopeBytes = Buffer.byteLength(JSON.stringify(emptyReply)) - 4;
  const proofBytes = recallProofBytes(secret, context, input.limit, evidence.inputGeneration);
  const bounds = { pageFacts: input.limit, pageBytes: 16384 - envelopeBytes - proofBytes };
  const settings = { secret, bounds };
  const { page: facts, snapshot } = await listFacts(options, context.requester, scope, query, settings);
  const references = await recallReferences(options, scope, snapshot, facts.facts, deadline);
  return { operation: 'recall' as const, evidence, access, snapshot, references, facts };
}

/** Read the history before the short access check on a signed change. */
function readScope(options: MemoryOptions, scopeId: string) {
  return memoryHistory(options.store, `scope-${scopeId}`, options.silo, performance.now() + 10_000);
}

/** Keep prepared reads private to the Server process that accepted the request. */
export function memoryPreparations(options: MemoryOptions, secret: string) {
  type Prepared = Awaited<ReturnType<typeof load>>;
  const pending = new Map<string, { binding: string; expires: number; loaded: Prepared | undefined }>();
  /** Reserve a place before starting a read so simultaneous requests share the same limit. */
  async function prepare(context: MemoryContext, parsed: ReturnType<typeof parseMemoryRequest>) {
    if (context.preparing !== true || pending.size >= 128) throw new Error('Memory refused');
    const preparationMs = context.operation === 'remember' ? rememberPreparationMs : 10_000;
    const preparationId = randomUUID();
    const entry = { binding: binding(context), expires: Date.now() + 30_000,
      loaded: undefined as Prepared | undefined };
    pending.set(preparationId, entry);
    /** Discard a preparation when its signed request never arrives. */
    function expire() {
      pending.delete(preparationId);
    }
    const expiry = setTimeout(expire, 30_000);
    expiry.unref();
    let timeout: ReturnType<typeof setTimeout> | undefined;
    /** Limit the time spent on this read independently of the time allowed for delivery. */
    function expired(_resolve: (value: never) => void, reject: (reason: Error) => void) {
      /** Leave the caller with no result if the read takes too long. */
      function refuse() {
        reject(new Error('Memory preparation expired'));
      }
      timeout = setTimeout(refuse, preparationMs);
    }
    /** Keep the timed read and its refusal inside the same measurement. */
    async function loadOnce() {
      const loading = load(options, context, parsed, secret);
      const expiryFailure = new Promise<never>(expired);
      return Promise.race([loading, expiryFailure]);
    }
    try {
      entry.loaded = await measureMemoryOperation('tool_preparation', loadOnce);
      return { preparationId, inputGeneration: entry.loaded.evidence.inputGeneration };
    } catch (error) {
      pending.delete(preparationId);
      throw error;
    } finally {
      clearTimeout(timeout);
    }
  }
  /** Remove the entry before validation so a failed or repeated request cannot reuse it. */
  function consume(context: MemoryContext) {
    const id = context.preparationId ?? '';
    const entry = pending.get(id);
    pending.delete(id);
    if (!entry?.loaded || entry.expires <= Date.now() || context.preparing ||
        entry.binding !== binding(context) ||
        entry.loaded.evidence.inputGeneration !== context.inputGeneration) {
      throw new Error('Memory preparation refused');
    }
    return entry.loaded;
  }
  return { prepare, consume };
}
