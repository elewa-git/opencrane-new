/** @file Prepare a single signed Memory call before its short access check starts. */

import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';

import { rememberPreparationMs } from '@opencrane/events-memory-catalogue';
import { MemoryTool } from '@opencrane/events-memory-recall/server';
import { memoryHistory } from '@opencrane/memory/access-history';
import type { MemoryOptions } from '@opencrane/memory/access/types';
import { limits } from '@opencrane/memory-history/page-request';
import { listFacts } from '@opencrane/memory-history';
import { MemoryOperation } from '@opencrane/memory-operations/measurements.types';
import { measureMemoryOperation } from '@opencrane/memory-operations/operations';
import type { MemoryContext } from '@opencrane/memory-tools/tool-context.types';
import { prepareLoadedMemory } from '@opencrane/models-decisions-memory/loaded';
import type { parseMemoryRequest } from '@opencrane/tools-mcp-policy';
import { memoryRights } from '@opencrane/models-decisions-memory/context';
import { prepareMemoryReads } from '@opencrane/models-decisions-memory/preparation';
import { jsonRpcVersion } from '@opencrane/protocol-tools-requests/request';

import { readRecallContext } from './recall-delivery.ts';
import { recallProofBytes } from './recall-proof.ts';
import { recallReferences } from './recall-references.ts';

const accessTimeoutMs = 2_000;
const preparationTimeoutMs = 10_000;
const entryLifetimeMs = 30_000;
const pendingLimit = 128;
const nullFieldBytes = 4;
const preparationRefused = 'Memory preparation refused';

/** Tie the saved preparation to this turn, tool, scope and request body. */
function binding(context: MemoryContext)
{
  const { silo, requester, assistant, computer, generation, conversation, turn, thread,
    operation, scopes, bodyDigest, callId, requestId } = context;
  // Keep a copy of the scopes as they were when the Gateway requested preparation.
  return { silo, requester, assistant, computer, generation, conversation,
    turn, thread, operation, scopes: [...scopes], bodyDigest, callId, requestId };
}

/** Read private facts only after checking access, before the final signed request. */
async function load(options: MemoryOptions, context: MemoryContext,
  parsed: ReturnType<typeof parseMemoryRequest>, secret: string)
{
  const deadline = performance.now() + preparationTimeoutMs;
  const input = parsed.input;
  if (!input || context.silo !== options.silo) {
    throw new Error(preparationRefused);
  }
  const evidence = await readRecallContext(options, context, true);
  const access = await prepareMemoryReads(options.store, options.binding, context, parsed);
  if (input.operation === MemoryTool.Remember) {
    let memory: Awaited<ReturnType<typeof prepareLoadedMemory>> | undefined;
    if (evidence.chat.memoryContext?.initialLoaded) {
      memory = await prepareLoadedMemory(options.store, options.binding, context,
        access.activity.conversation, performance.now() + preparationTimeoutMs);
    }
    const rows = await readScope(options, input.scopeId);
    return { operation: MemoryTool.Remember, evidence, access, memory, rows } as const;
  }
  if (input.operation !== MemoryTool.Recall) {
    const rows = await readScope(options, input.scopeId);
    // Keep event data only. Check permissions afresh when the signed change arrives.
    return { operation: input.operation, evidence, access, rows };
  }
  // Check access before reading private facts, then discard this permission result.
  const { scope } = await memoryRights(options.store, options.binding, context, parsed,
    performance.now() + accessTimeoutMs, undefined, access);

  const query = { q: input.query, cursor: input.cursor };
  const emptyReply = { jsonrpc: jsonRpcVersion, id: parsed.request.id,
    result: { content: [], structuredContent: null } };
  const encoded = JSON.stringify(emptyReply);
  const envelopeBytes = Buffer.byteLength(encoded) - nullFieldBytes;
  const proofBytes = recallProofBytes(secret, context, input.limit, evidence.inputGeneration);
  const pageBytes = limits.pageBytes - envelopeBytes - proofBytes;
  const bounds = { pageFacts: input.limit, pageBytes };
  const settings = { secret, bounds };
  const { page: facts, snapshot } = await listFacts(options, context.requester, scope, query, settings);
  const references = await recallReferences(options, scope, snapshot, facts.facts, deadline);
  return { operation: MemoryTool.Recall, evidence, access, snapshot, references, facts } as const;
}

/** Read the history before the short access check on a signed change. */
function readScope(options: MemoryOptions, scopeId: string)
{
  const deadline = performance.now() + preparationTimeoutMs;
  return memoryHistory(options.store, `scope-${scopeId}`, options.silo, deadline);
}

/** Keep prepared reads private to the Server process that accepted the request. */
export function memoryPreparations(options: MemoryOptions, secret: string)
{
  type Prepared = Awaited<ReturnType<typeof load>>;
  type Entry = { binding: ReturnType<typeof binding>; expires: number; loaded: Prepared | undefined };
  const pending = new Map<string, Entry>();
  /** Reserve a place before starting a read so simultaneous requests share the same limit. */
  async function prepare(context: MemoryContext, parsed: ReturnType<typeof parseMemoryRequest>)
  {
    if (context.preparing !== true || pending.size >= pendingLimit)
      throw new Error('Memory refused');
    const remember = context.operation === MemoryTool.Remember;
    const preparationMs = remember ? rememberPreparationMs : preparationTimeoutMs;
    const preparationId = randomUUID();
    const entry: Entry = {
      binding: binding(context), expires: Date.now() + entryLifetimeMs, loaded: undefined,
    };
    pending.set(preparationId, entry);
    /** Discard a preparation when its signed request never arrives. */
    function expire()
    {
      pending.delete(preparationId);
    }
    const expiry = setTimeout(expire, entryLifetimeMs);
    expiry.unref();
    let timeout: ReturnType<typeof setTimeout> | undefined;
    /** Limit the time spent on this read independently of the time allowed for delivery. */
    function expired(_resolve: (value: never) => void, reject: (reason: Error) => void)
    {
      /** Leave the caller with no result if the read takes too long. */
      function refuse()
      {
        reject(new Error('Memory preparation expired'));
      }
      timeout = setTimeout(refuse, preparationMs);
    }
    /** Keep the timed read and its refusal inside the same measurement. */
    async function loadOnce()
    {
      const loading = load(options, context, parsed, secret);
      const expiryFailure = new Promise<never>(expired);
      return Promise.race([loading, expiryFailure]);
    }
    try {
      entry.loaded = await measureMemoryOperation(MemoryOperation.ToolPreparation, loadOnce);
      return { preparationId, inputGeneration: entry.loaded.evidence.inputGeneration };
    } catch (error) {
      pending.delete(preparationId);
      throw error;
    } finally {
      clearTimeout(timeout);
    }
  }
  /** Remove the entry before validation so a failed or repeated request cannot reuse it. */
  function consume(context: MemoryContext)
  {
    const id = context.preparationId;
    if (!id)
      throw new Error(preparationRefused);
    const entry = pending.get(id);
    pending.delete(id);
    if (!entry?.loaded || entry.expires <= Date.now() || context.preparing ||
        !isDeepStrictEqual(entry.binding, binding(context)) ||
        entry.loaded.evidence.inputGeneration !== context.inputGeneration) {
      throw new Error(preparationRefused);
    }
    return entry.loaded;
  }
  return { prepare, consume };
}
