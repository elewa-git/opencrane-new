import { rememberPreparationMs, memoryContextLifetimeMs } from '@opencrane/events/memory-recall';
import { memoryScopeId } from '@opencrane/projections/memory-keys';
import type { DecisionConversationReader } from './admission/decision-conversation.ts';
import type { Clock } from '@opencrane/event-store/clock';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { Binding } from '@opencrane/authz/client';
import { prepareMemoryReads } from './memory-preparation.ts';
import { z } from 'zod';
import type { IncomingHttpHeaders } from 'node:http';
import { parseMemoryRequest } from './mcp.ts';
import type { ThreadIdentity } from '@opencrane/memory/tool-context';
import type { McpDispatchOptions } from './mcp-dispatch.types.ts';
import type { MemoryPreparationClaims, MemoryPreparationSigner }
  from './memory-prepare-request.types.ts';

const resultSchema = z.strictObject({ preparationId: z.uuid(), inputGeneration: z.string() });

/** Ask the backend to prepare a signed operation before starting the short access check. */
async function requestMemoryPreparation(claims: ThreadIdentity, raw: string,
  headers: IncomingHttpHeaders, requestId: string, options: McpDispatchOptions | undefined,
  sign: MemoryPreparationSigner | undefined)
{
  const parsed = parseMemoryRequest(raw, headers);
  const input = parsed.input;
  if (!input) {
    return undefined;
  }
  if (input.operation === 'remember') {
    const personalScope = memoryScopeId(claims.silo, 'person', claims.requester);
    // Leave other scopes to the existing access check before preparing history.
    if (input.scopeId !== personalScope) {
      return undefined;
    }
  }
  function matches(route: NonNullable<McpDispatchOptions['routes']>[number]) {
    return route.serverId === 'memory' && route.connectionId === 'server';
  }
  const route = options?.routes.find(matches);
  if (!route?.generation || !sign) throw new Error('Memory preparation unavailable');
  const dispatch = { permitDigest: '0'.repeat(64), backendGeneration: route.generation,
    schemaDigest: '0'.repeat(64), policyRevision: 0 };
  const payload: MemoryPreparationClaims = { ...claims, operation: input.operation, scopes: [input.scopeId],
    contentAccess: 'private', bodyDigest: parsed.bodyDigest,
    callId: parsed.request.params._meta.callId, requestId, contextPosition: 0,
    dispatch, preparing: true };
  const preparationMs = input.operation === 'remember' ? rememberPreparationMs : 10_000;
  const credentialMs = memoryContextLifetimeMs(input.operation, true);
  const credential = await sign(payload, Date.now() + credentialMs);
  const requestHeaders = { 'content-type': 'application/json', 'mcp-method': 'tools/call',
    'mcp-name': input.operation, 'mcp-protocol-version': String(headers['mcp-protocol-version']),
    'x-memory-context': credential };
  const request = { method: 'POST', headers: requestHeaders, body: raw,
    signal: AbortSignal.timeout(preparationMs) };
  const response = await fetch(`http://${route.upstream}/mcp/memory/server/prepare`, request);
  if (!response.ok) throw new Error('Memory preparation refused');
  const result = resultSchema.parse(await response.json());
  return { ...result, operation: input.operation };
}

/** Load the matching reads only after the backend has prepared this operation. */
export async function prepareMemoryDecision(memoryRoute: boolean, store: EventStore,
  binding: Binding, claims: ThreadIdentity, raw: string, headers: IncomingHttpHeaders,
  requestId: string, options: McpDispatchOptions | undefined,
  identity: { conversationHistory?: DecisionConversationReader;
    memory?: { memoryContext: MemoryPreparationSigner } })
{
  let preparation: Awaited<ReturnType<typeof requestMemoryPreparation>>;
  let reads: Awaited<ReturnType<typeof prepareMemoryReads>> | undefined;
  if (memoryRoute) {
    preparation = await requestMemoryPreparation(claims, raw, headers, requestId,
      options, identity.memory?.memoryContext);
    if (preparation) {
      const parsed = parseMemoryRequest(raw, headers);
      reads = await prepareMemoryReads(store, binding, claims, parsed, identity.conversationHistory);
    }
  }
  return { preparation, reads };
}

/** Start the short access check after required history reads, on the event store's clock. */
export function memoryAccessStarted(historyPrepared: boolean, started: number,
  preparation: Awaited<ReturnType<typeof requestMemoryPreparation>>, clock: Clock) {
  if (preparation?.operation === 'remember') {
    return { kind: 'remember_write' as const, started: clock.now() };
  }
  if (historyPrepared || preparation !== undefined) return clock.now();
  return started;
}
