/** @file Match access choices to the tool revisions an administrator actually reviewed. */

import { toolPolicySchema } from '@opencrane/protocol-tools-policy';
import type { ToolPolicy } from '@opencrane/protocol-tools-policy/types';
import type { PolicyTool, ToolChoice, ToolPolicyMode } from './tool-policy.types';

/** Keep choices that still match the current tool definitions. */
export function choicesForCurrentTools(
  previousPolicy: ToolPolicy | undefined,
  previousChoices: Map<string, ToolChoice>,
  currentPolicy: ToolPolicy,
): Map<string, ToolChoice>
{
  if (!previousPolicy)
    return new Map<string, ToolChoice>();
  const keptChoices = new Map<string, ToolChoice>();
  for (const previousTool of previousPolicy.tools) {
    const choice = previousChoices.get(previousTool.name);
    if (!choice)
      continue;
    const currentTool = currentPolicy.tools.find(hasName(previousTool.name));
    if (!currentTool || !currentTool.reviewed || currentTool.revision !== choice.revision)
      continue;
    keptChoices.set(currentTool.name, choice);
  }
  return keptChoices;
}

/** Discard one saved choice without losing other edits. */
export function choicesWithout(
  choices: Map<string, ToolChoice>,
  toolName: string,
): Map<string, ToolChoice>
{
  const remainingChoices = new Map(choices);
  remainingChoices.delete(toolName);
  return remainingChoices;
}

/** Retain the edits that still differ from the saved policy. */
export function choicesDifferentFromSaved(
  choices: Map<string, ToolChoice>,
  policy: ToolPolicy,
): Map<string, ToolChoice>
{
  const keptChoices = new Map<string, ToolChoice>();
  for (const [toolName, choice] of choices) {
    const tool = policy.tools.find(hasName(toolName));
    if (!tool || !tool.reviewed || tool.revision !== choice.revision)
      continue;
    if (tool.mode === choice.mode)
      continue;
    keptChoices.set(toolName, choice);
  }
  return keptChoices;
}

/** Match a saved tool by its exact name. */
export function hasName(name: string): (tool: PolicyTool) => boolean
{
  /** Keep the match case-sensitive even when two tools have similar names. */
  function matches(tool: PolicyTool): boolean
  {
    return tool.name === name;
  }
  return matches;
}

/** Identify a first review with no previous review revision. */
export function initialToolPolicy(policy: ToolPolicy | undefined): boolean
{
  return canReviewUnpublished(policy) && policy?.reviewRevision === undefined;
}

/** Check that discovery has enough information for an initial review. */
export function canReviewUnpublished(policy: ToolPolicy | undefined): boolean
{
  return !!policy?.catalogue && !policy.driftHeld && !policy.publication && !policy.published;
}

/** Show the audience during permitted review or when the published catalogue is safe to use. */
export function showAudience(policy: ToolPolicy, serverId: string): boolean
{
  if (canReviewUnpublished(policy))
    return true;
  return policy.published && !!policy.catalogue && policy.serverId === serverId
    && !policy.driftHeld && !policy.rejected && !policy.startupReviewRequired;
}

/** Block unsupported modes when a new tool cannot be safely offered. */
export function initialModeDisabled(policy: ToolPolicy | undefined, name: string): boolean
{
  for (const declaration of policy?.catalogue?.tools ?? []) {
    if (declaration.name === name) {
      return declaration.costCents !== 0 || !declaration.review;
    }
  }
  return canReviewUnpublished(policy);
}

/** Use the saved policy as the source of supported access modes. */
export const ToolMode = toolPolicySchema.shape.tools.element.shape.mode.enum;

const modeLabels: Record<ToolPolicyMode, string> = {
  [ToolMode.allow]: 'Allow automatically',
  [ToolMode.ask]: 'Ask',
  [ToolMode.block]: 'Block',
};

/** Match the wording in the saved policy and its review. */
export function modeWords(mode: ToolPolicyMode): string
{
  return modeLabels[mode];
}

/** Show the choices in the order defined by the policy. */
function modeOption(value: ToolPolicyMode)
{
  return { value, label: modeWords(value) };
}

const supportedModes = Object.values(ToolMode);

/** Pair the access labels shown in the policy editor with the values the server accepts. */
export const TOOL_MODE_OPTIONS = supportedModes.map(modeOption);

/** Prefer a draft only when it belongs to the current revision. */
export function selectedMode(
  tool: PolicyTool,
  choices: ReadonlyMap<string, ToolChoice>,
): ToolPolicyMode
{
  const choice = choices.get(tool.name);
  if (choice?.revision === tool.revision)
    return choice.mode;
  return tool.mode;
}

/** Explain how the selected rules affect tools and whether publication still blocks access. */
export function policySummary(
  policy: ToolPolicy | undefined,
  choices: ReadonlyMap<string, ToolChoice>,
): string
{
  if (!policy)
    return '';
  let allowCount = 0;
  let askCount = 0;
  let blockCount = 0;
  for (const tool of policy.tools) {
    const mode = selectedMode(tool, choices);
    if (mode === ToolMode.allow)
      allowCount += 1;
    if (mode === ToolMode.ask)
      askCount += 1;
    if (mode === ToolMode.block)
      blockCount += 1;
  }
  const counts = `${allowCount} Allow automatically · ${askCount} Ask · ${blockCount} Block.`;
  if (!policy.published) {
    return `${counts} Nobody can use these tools yet: this server is not published. `
      + 'Publishing does not create grants.';
  }
  return `${counts} Saved modes apply only to people and assistants who have a current grant.`;
}
