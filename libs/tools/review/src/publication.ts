/** @file Describe the reviewed tools that Agent Gateway can publish for one server. */
import type { z } from 'zod';
import type { StoredEvent } from '@opencrane/event-store/contract';
import type { EventPayload } from '@opencrane/events-definitions/types';
import { gatewayEntrySchema } from '@opencrane/events-tools-gateway';
import { toolReviewDigest } from '@opencrane/events-tools-revisions';
import { losslessJson } from '@opencrane/events-json';
import { isToolPolicyAvailable, isToolReviewCurrent } from '@opencrane/projections/tool-policy';
import type { ToolPolicy } from '@opencrane/protocol/integrations';

/** Match each published tool to the fields accepted by Agent Gateway. */
type PublishedTool = z.output<typeof gatewayEntrySchema>['tools'][number];

/** Select a reviewed server and the tools permitted in the next Gateway configuration. */
export function publicationEntry(state: ToolPolicy) {
  const reviewed = isToolReviewCurrent(state);
  // Prepare the reviewed replacement while calls remain held until its receipt arrives.
  const candidate = { ...state, published: true, driftHeld: false };
  const available = isToolPolicyAvailable(candidate);
  if (!reviewed || !available ||
      (state.accountMode !== 'none' && state.accountMode !== 'personal')) {
    return null;
  }
  const tools: PublishedTool[] = [];
  for (const tool of state.tools) {
    if (tool.mode !== 'block' && (!tool.reviewed || tool.costCents !== 0)) {
      return null;
    }
    /** Find the catalogue declaration whose contents the administrator reviewed. */
    function matchesName(declaration: Pick<PublishedTool, 'name'>) {
      return declaration.name === tool.name;
    }
    const declaration = state.catalogue?.tools?.find(matchesName);
    if (!declaration) {
      return null;
    }
    tools.push({ name: tool.name, revision: tool.revision, mode: tool.mode,
      reviewDigest: toolReviewDigest(declaration) });
  }
  const entry = { serverId: state.serverId, connectionId: state.connectionId,
    accountMode: state.accountMode, catalogueDigest: state.catalogue?.schemaDigest,
    reviewRevision: state.reviewRevision, tools };
  return gatewayEntrySchema.parse(entry);
}

/** Match a saved command, its payload or a Gateway configuration to its original digest. */
export function publicationDigest(value: EventPayload | StoredEvent) {
  const encoded = JSON.stringify(value);
  return losslessJson(encoded).digest;
}
