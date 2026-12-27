/** @file Decide whether Gateway may ask for one more page of a saved remote catalogue. */
import type { EventStore } from '@opencrane/event-store/jetstream';
import { memoryPolicyServerId } from '@opencrane/events-memory-recall/server';
import { ToolAccountMode } from '@opencrane/events-tools-catalogue/modes';
import {
  mcpServerRegisteredDataSchema, ToolRegistrationEventType,
} from '@opencrane/events-tools-registration/server';
import { ToolServerSource } from '@opencrane/events-tools-registration/source';
import { readCatalogueState } from '@opencrane/models/catalogue-authority';

import { catalogueDecisionWindowMs, CatalogueOperation, catalogueReference } from './reference.ts';
import type { ApproveCatalogue, CatalogueReference, CatalogueReply } from './reference.types.ts';

type SavedCatalogue = Awaited<ReturnType<typeof readCatalogueState>>;

/** Replacing a registration invalidates a listing even when the server ID stays the same. */
function sameRegistration(request: CatalogueReference, state: SavedCatalogue)
{
  const saved = state.registration;
  if (!saved || saved.sequence !== request.registrationSequence)
    return false;

  const event = saved.event;
  if (event.type !== ToolRegistrationEventType.Registered || event.id !== request.registrationId)
    return false;

  if (event.silo !== request.silo || event.subject !== `mcp-${request.serverId}`)
    return false;

  const source = mcpServerRegisteredDataSchema.safeParse(event.data);
  return source.success && source.data.kind === ToolServerSource.Remote &&
    source.data.serverId === request.serverId;
}

/** A catalogue may need refreshing before a member is allowed to use any of its tools. */
function allowsPage(request: CatalogueReference, state: SavedCatalogue)
{
  if (!sameRegistration(request, state))
    return false;

  const policy = state.policy;
  if (policy.silo !== request.silo || policy.serverId !== request.serverId)
    return false;

  if (policy.rejected || policy.startupReviewRequired ||
    policy.policyRevision !== request.policyRevision)
    return false;

  if (request.operation === CatalogueOperation.Install)
    return policy.sequence === request.registrationSequence && policy.catalogue === null;

  if (policy.catalogue?.serverId !== request.serverId || !policy.connectionId)
    return false;

  return policy.accountMode === ToolAccountMode.None || policy.accountMode === ToolAccountMode.Personal;
}

/**
 * Check the current event history for every page. Never extend an older permission.
 * Approver supplies the trusted silo. Gateway must still hold its lease and check
 * the echoed request before sending anything. A failed read grants no permission.
 */
export function cataloguePermission(store: EventStore, silo: string): ApproveCatalogue
{
  /** Keep the service address, credentials and caller-supplied cursor out of this decision. */
  async function decide(input: CatalogueReference): Promise<CatalogueReply>
  {
    const request = catalogueReference.parse(input);
    if (request.silo !== silo || request.serverId === memoryPolicyServerId)
      return { ...request, approved: false };

    const deadline = store.clock.now() + catalogueDecisionWindowMs;
    const state = await readCatalogueState(store, silo, request.serverId, deadline);
    const approved = allowsPage(request, state) && store.clock.now() < deadline;
    return { ...request, approved };
  }

  return decide;
}
