/** @file Sign a preparation for the agent's Memory request before starting its access check. */
import type { Binding } from '@opencrane/authz/client';
import { MemoryAccessWindow } from '@opencrane/authz-checks/authority';
import type { Clock } from '@opencrane/event-store-nats-connection/clock';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { memoryContextLifetimeMs } from '@opencrane/events-memory-catalogue';
import { MemoryTool } from '@opencrane/events-memory-recall/server';
import type { ThreadIdentity } from '@opencrane/memory-tools/tool-context.types';
import { memoryScopeId } from '@opencrane/projections-memory-key-custody';

import { parseMemoryRequest } from '@opencrane/tools-mcp-policy';
import { prepareMemoryReads } from '@opencrane/models-decisions-memory/preparation';
import type {
  MemoryDecisionRequest, MemoryPreparationClaims, MemoryPreparationServices,
} from './memory-prepare-request.types.ts';

/** A preparation cannot authorise dispatch. Publication and permit digests come later. */
const pendingDigest = '0'.repeat(64);

/** Ask Gateway to prepare only the requested operation, bound to this generation and turn. */
async function requestMemoryPreparation(
  claims: ThreadIdentity, request: MemoryDecisionRequest, services: MemoryPreparationServices,
  parsed: ReturnType<typeof parseMemoryRequest>,
)
{
  const input = parsed.input;
  if (!input)
    return undefined;
  if (input.operation === MemoryTool.Remember)
  {
    const personalScope = memoryScopeId(claims.silo, 'person', claims.requester);
    // Leave other scopes to the existing access check before preparing history.
    if (input.scopeId !== personalScope)
      return undefined;
  }
  const sign = services.identity.memory?.memoryContext;
  if (!services.preparationRoute || !sign)
    throw new Error('Memory preparation unavailable');
  const route = services.preparationRoute();
  const dispatch = {
    permitDigest: pendingDigest, backendGeneration: route.generation,
    schemaDigest: pendingDigest, policyRevision: 0,
  };
  const payload: MemoryPreparationClaims = {
    ...claims, operation: input.operation, scopes: [input.scopeId],
    contentAccess: 'private', bodyDigest: parsed.bodyDigest,
    callId: parsed.request.params._meta.callId, requestId: request.requestId, contextPosition: 0,
    dispatch, preparing: true,
  };
  const credentialMs = memoryContextLifetimeMs(input.operation, true);
  const credential = await sign(payload, Date.now() + credentialMs);
  const result = await route.send(input.operation, request.raw, credential);
  return { ...result, operation: input.operation };
}

/** Load the matching reads only after Gateway returns a checked preparation for this request. */
export async function prepareMemoryDecision(
  store: EventStore, binding: Binding, claims: ThreadIdentity,
  request: MemoryDecisionRequest, services: MemoryPreparationServices,
)
{
  let preparation: Awaited<ReturnType<typeof requestMemoryPreparation>>;
  let reads: Awaited<ReturnType<typeof prepareMemoryReads>> | undefined;
  if (request.memoryRoute)
  {
    const parsed = parseMemoryRequest(request.raw, request.headers);
    preparation = await requestMemoryPreparation(claims, request, services, parsed);
    if (preparation)
    {
      const { conversationHistory } = services.identity;
      reads = await prepareMemoryReads(store, binding, claims, parsed, conversationHistory);
    }
  }
  return { preparation, reads };
}

/** Start the short access check after required history reads, on the event store's clock. */
export function memoryAccessStarted(
  historyPrepared: boolean, started: number,
  preparation: Awaited<ReturnType<typeof requestMemoryPreparation>>, clock: Clock,
)
{
  if (preparation?.operation === MemoryTool.Remember)
    return { kind: MemoryAccessWindow.Remember, started: clock.now() } as const;
  if (historyPrepared || preparation !== undefined)
    return clock.now();
  return started;
}
