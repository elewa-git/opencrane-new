/** @file Bind an administrator’s choices to the reviewed tools and their saved details. */

import type { ToolPolicy } from '@opencrane/protocol-tools-policy/types';
import type { SavedTool } from '../comparison/tool-changes.types';
import type { PolicyTool, ToolPolicyMode, ToolReviewChoice } from '../policy/tool-policy.types';
import { compareToolCatalogues } from '../comparison/tool-changes';

/** Keep the reviewed fields in a stable order when identifying a choice. */
async function reviewDigest(declaration: SavedTool): Promise<string> {
  const review = declaration.review;
  const sortedReview = review ? {
    action: review.action, consequence: review.consequence, fields: review.fields,
    stepUp: review.stepUp, targetArgument: review.targetArgument,
  } : null;
  const evidence = { costCents: declaration.costCents ?? null,
    review: sortedReview };
  // Use the same key order as the server's saved review digest.
  const bytes = new TextEncoder().encode(JSON.stringify(evidence));
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  const hex: string[] = [];
  for (const byte of new Uint8Array(digest)) hex.push(byte.toString(16).padStart(2, '0'));
  return hex.join('');
}

/** Retain an applicable saved mode and block a newly discovered tool. */
function choiceMode(policy: ToolPolicy, declaration: SavedTool): ToolPolicyMode {
  let saved: PolicyTool | undefined;
  let existedBefore = !policy.driftHeld;
  for (const tool of policy.tools) {
    if (tool.name === declaration.name) saved = tool;
  }
  for (const tool of policy.previousCatalogue?.tools ?? []) {
    if (tool.name === declaration.name) existedBefore = true;
  }
  if (!existedBefore || !saved ||
      saved.revision !== declaration.revision || declaration.costCents !== 0 ||
      !declaration.review) return 'block';
  if (saved.mode === 'ask') return 'ask';
  if (saved.mode === 'allow') return 'allow';
  return 'block';
}

/** Tie the selected mode to the tool definition the administrator reviewed. */
async function reviewChoice(policy: ToolPolicy, declaration: SavedTool): Promise<ToolReviewChoice> {
  return { name: declaration.name, revision: declaration.revision,
    reviewDigest: await reviewDigest(declaration), mode: choiceMode(policy, declaration) };
}

/** Include the reviewed catalogue, connection and choices in one request. */
export async function reviewCommand(policy: ToolPolicy, commandId: string) {
  const comparison = compareToolCatalogues(policy, !policy.driftHeld);
  if (!policy.catalogue?.tools || !policy.connectionId || !policy.accountMode ||
      policy.expiresAt === null || Date.parse(policy.expiresAt) <= Date.now() ||
      !comparison?.reviewable) {
    throw new Error('A fresh tool policy is needed');
  }
  const tools: ToolReviewChoice[] = [];
  for (const declaration of policy.catalogue.tools) {
    tools.push(await reviewChoice(policy, declaration));
  }
  return { commandId, expectedSequence: policy.sequence,
    catalogueDigest: policy.catalogue.schemaDigest,
    connectionId: policy.connectionId, accountMode: policy.accountMode,
    ...(policy.identityTool ? { identityTool: policy.identityTool } : {}),
    policyRevision: policy.policyRevision, tools };
}

/** Apply the proposed modes only when the reviewed policy still matches. */
export function bindInitialToolModes(
  policy: ToolPolicy, staged: ToolPolicy | undefined, recovering: boolean,
): boolean {
  if (!staged || recovering) return true;
  if (policy.sequence !== staged.sequence || policy.policyRevision !== staged.policyRevision ||
      policy.connectionId !== staged.connectionId || policy.accountMode !== staged.accountMode ||
      policy.catalogue?.schemaDigest !== staged.catalogue?.schemaDigest) return false;
  policy.tools = staged.tools;
  return true;
}
