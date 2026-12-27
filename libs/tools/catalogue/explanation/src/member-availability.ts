/** @file Add the current tool explanations to the member inventory requested by Server. */
import { AssistantGrantResource } from '@opencrane/events-agents/kinds';
import type { GroupOptions } from '@opencrane/people-groups/options';
import { maximumToolExplanations, ToolSection } from '@opencrane/protocol-people-inventory/review';
import type { ToolExplanation } from '@opencrane/protocol-people-inventory/types';

import { checkedToolGrants, explainTool, explanationPolicy } from './access-explanation.ts';
import type { Inventory } from './tool-explanation.types.ts';

/** Add bounded explanations without reporting incomplete results as totals. */
export async function extendToolAvailability(options: GroupOptions, memberId: string,
  inventory: Inventory, deadline: number)
{
  for (const row of inventory.rows) {
    if (row.resourceType !== AssistantGrantResource.ToolServer) {
      continue;
    }
    const policy = await explanationPolicy(options, row.resourceId, deadline);
    const completePolicy = policy.catalogue !== null &&
      policy.catalogue.toolCount === policy.tools.length;
    const explanations: ToolExplanation[] = [];
    let overflow = false;
    for (const assistant of row.eligibility.assistants) {
      const grants = await checkedToolGrants(options, inventory, memberId, row.resourceId,
        assistant.assistantId);
      for (const tool of policy.tools) {
        if (explanations.length >= maximumToolExplanations) {
          overflow = true;
          break;
        }
        if (performance.now() >= deadline) {
          throw new Error('Tool explanation deadline exceeded');
        }
        const explanation = explainTool(inventory, assistant.assistantId, tool.name,
          policy, grants);
        explanations.push(explanation);
      }
      if (overflow) {
        break;
      }
    }
    row.eligibility.toolExplanations = explanations;
    row.eligibility.toolExplanationTotal = null;
    if (!overflow && completePolicy) {
      row.eligibility.toolExplanationTotal = explanations.length;
    }
    if (!completePolicy) {
      inventory.unavailableSections.push(ToolSection.Policy);
    }
    if (overflow) {
      inventory.unavailableSections.push(ToolSection.Limits);
    }
  }
}
