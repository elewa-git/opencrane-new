/** @file Describe the reviewed tools that Agent Gateway can publish for one server. */
import type { z } from 'zod';
import type { StoredEvent } from '@opencrane/event-store/contract';
import type { EventPayload } from '@opencrane/events-definitions/types';
import { ToolAccountMode, ToolMode } from '@opencrane/events-tools-catalogue/modes';
import { gatewayEntrySchema } from '@opencrane/events-tools-gateway';
import { toolReviewDigest } from '@opencrane/events-tools-revisions';
import { losslessJson } from '@opencrane/events-json';
import { isToolPolicyAvailable, isToolReviewCurrent } from '@opencrane/projections-tools-policy';
import type { ToolPolicy } from '@opencrane/protocol-tools-policy/types';

/** Match each published tool to the fields accepted by Agent Gateway. */
type PublishedTool = z.output<typeof gatewayEntrySchema>['tools'][number];

/** Publish an unblocked tool only when the administrator reviewed a free operation. */
const permittedCostCents = 0;

/** Select a reviewed server and the tools permitted in the next Gateway configuration. */
export function publicationEntry(state: ToolPolicy)
{
  const reviewed = isToolReviewCurrent(state);
  // Prepare the reviewed replacement while calls remain held until its receipt arrives.
  const candidate = { ...state, published: true, driftHeld: false };
  const available = isToolPolicyAvailable(candidate);
  const supported = state.accountMode === ToolAccountMode.None ||
    state.accountMode === ToolAccountMode.Personal;
  if (!reviewed || !available || !supported) {
    return null;
  }
  const tools: PublishedTool[] = [];
  for (const tool of state.tools) {
    const ready = tool.reviewed && tool.costCents === permittedCostCents;
    if (tool.mode !== ToolMode.Block && !ready) {
      return null;
    }
    /** Find the catalogue declaration whose contents the administrator reviewed. */
    function matchesName(declaration: Pick<PublishedTool, 'name'>)
    {
      return declaration.name === tool.name;
    }
    const declaration = state.catalogue?.tools?.find(matchesName);
    if (!declaration) {
      return null;
    }
    const reviewDigest = toolReviewDigest(declaration);
    const published = {
      name: tool.name,
      revision: tool.revision,
      mode: tool.mode,
      reviewDigest,
    };
    tools.push(published);
  }
  const entry = {
    serverId: state.serverId,
    connectionId: state.connectionId,
    accountMode: state.accountMode,
    catalogueDigest: state.catalogue?.schemaDigest,
    reviewRevision: state.reviewRevision,
    tools,
  };
  return gatewayEntrySchema.parse(entry);
}

/** Match a saved command, its payload or a Gateway configuration to its original digest. */
export function publicationDigest(value: EventPayload | StoredEvent)
{
  const encoded = JSON.stringify(value);
  return losslessJson(encoded).digest;
}
