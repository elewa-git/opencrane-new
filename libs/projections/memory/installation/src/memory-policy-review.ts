/** @file Check an installation review while rebuilding the Memory tool policy. */
import {
  isMemoryPolicyInstallation,
  memoryPolicyInstaller,
  memoryRecallCatalogue,
  personalMemoryCatalogue,
} from '@opencrane/events-memory-catalogue';
import { memoryPolicyConnectionId, memoryPolicyServerId } from '@opencrane/events-memory-recall/server';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { ToolAccountMode, ToolMode } from '@opencrane/events-tools-catalogue/modes';
import type { mcpServerReviewedDataSchema } from '@opencrane/events-tools-catalogue/review';
import { toolReviewDigest } from '@opencrane/events-tools-revisions';
import type { ToolPolicy } from '@opencrane/protocol-tools-policy/types';

type Review = ReturnType<typeof mcpServerReviewedDataSchema.parse>;

/** Accept a bundled catalogue only when the installation itself saved the review. */
export function isMemoryInstallationReview(
  state: ToolPolicy,
  event: EventEnvelope,
  review: Review,
): boolean
{
  if (!isMemoryPolicyInstallation(event) || review.reviewedBy !== memoryPolicyInstaller)
    return false;
  return isBundledMemoryPolicy(state, review);
}

/** Compare one complete release of the tools, including the earlier Recall-only list. */
function isBundledMemoryPolicy(state: ToolPolicy, review: Review): boolean
{
  if (state.serverId !== memoryPolicyServerId || state.connectionId !== memoryPolicyConnectionId)
    return false;
  if (state.accountMode !== ToolAccountMode.None || state.catalogue === null)
    return false;
  // Keep old installation events replayable beside the current four-tool catalogue.
  const catalogues = [memoryRecallCatalogue(), personalMemoryCatalogue()];
  const declarations = state.catalogue.tools ?? [];
  for (const catalogue of catalogues)
  {
    if (declarations.length !== catalogue.tools.length
      || review.tools.length !== catalogue.tools.length
      || state.catalogue.schemaDigest !== catalogue.schemaDigest)
      continue;

    /** Reject changed declarations, reordered choices and tools that still need consent. */
    function matches(tool: typeof catalogue.tools[number], index: number): boolean
    {
      const declaration = declarations[index];
      const choice = review.tools[index];
      return declaration !== undefined && toolReviewDigest(declaration) === toolReviewDigest(tool)
        && choice?.name === tool.name && choice.mode === ToolMode.Allow;
    }

    if (catalogue.tools.every(matches))
      return true;
  }
  return false;
}
