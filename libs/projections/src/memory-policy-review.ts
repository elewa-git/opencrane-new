import { isMemoryPolicyInstallation, memoryRecallCatalogue }
  from '@opencrane/events/memory-recall';
import type { EventEnvelope, mcpServerReviewedDataSchema } from '@opencrane/events';
import { toolReviewDigest } from '@opencrane/events/mcp-catalogue';
import type { ToolPolicy } from '@opencrane/protocol';

type Review = ReturnType<typeof mcpServerReviewedDataSchema.parse>;

export function isMemoryInstallationReview(state: ToolPolicy, event: EventEnvelope,
  review: Review): boolean {
  if (!isMemoryPolicyInstallation(event) || review.reviewedBy !== 'installation') {
    return false;
  }
  return isBundledMemoryPolicy(state) && allowsOnlyRecall(review);
}

function isBundledMemoryPolicy(state: ToolPolicy): boolean {
  if (state.serverId !== 'memory' || state.connectionId !== 'server' ||
      state.accountMode !== 'none' || state.catalogue === null) {
    return false;
  }
  const declarations = state.catalogue.tools;
  if (!declarations || declarations.length !== 1) {
    return false;
  }
  const declaration = declarations[0];
  if (!declaration) {
    return false;
  }
  const catalogue = memoryRecallCatalogue();
  return state.catalogue.schemaDigest === catalogue.schemaDigest &&
    toolReviewDigest(declaration) === toolReviewDigest(catalogue.tools[0]!);
}

function allowsOnlyRecall(review: Review): boolean {
  const choice = review.tools[0];
  return review.tools.length === 1 && choice?.name === 'recall' && choice.mode === 'allow';
}
