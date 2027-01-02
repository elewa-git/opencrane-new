/**
 * @file
 * Read what the reviewed tool catalogue allows for a Memory request.
 *
 * The access check in `memory-context.ts` asks for this policy before it looks at anyone's grants.
 */
import { DecisionOutcome } from '@opencrane/events-decisions';
import { measureMemoryStep } from '@opencrane/memory-operations/timing';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { isToolPolicyAvailable } from '@opencrane/projections-tools-policy';
import { savedMemoryPolicy, toolDecision } from '@opencrane/tools-mcp-policy';
import { prepareCatalogueHistory } from '@opencrane/tools-catalogue-authority';
import { MemoryTool, memoryPolicyServerId } from '@opencrane/events-memory-recall/server';

import type { MemoryPermission } from './models/memory-check.model.ts';

/** Catch up on the catalogue before the access check except for a single Remember write. */
export function preparePolicyHistory(store: EventStore, silo: string,
  parsed: MemoryPermission, deadline: number)
{
  // Catch up before the short check. Keep Remember's one checked policy read inside it.
  if (parsed.input?.operation === MemoryTool.Remember) {
    return;
  }
  return prepareCatalogueHistory(store, silo, memoryPolicyServerId, deadline);
}

/** Keep a validated Remember policy until it expires or a permission changes. */
export function memoryPolicyReader(store: EventStore, silo: string,
  parsed: MemoryPermission)
{
  let rememberPolicy: Awaited<ReturnType<typeof memoryToolPolicy>> | undefined;
  /** Refuse an expired policy when confirming a write. */
  async function read(deadline: number)
  {
    if (rememberPolicy) {
      if (!isToolPolicyAvailable(rememberPolicy.policy)) {
        throw new Error('MCP context unavailable');
      }
      return rememberPolicy;
    }
    const policy = await memoryToolPolicy(store, silo, parsed, deadline);
    if (parsed.input?.operation === MemoryTool.Remember) {
      // Reuse this checked policy only while the original access positions remain valid.
      // Keep checking its expiry and all later policy changes on every confirmation.
      rememberPolicy = policy;
    }
    return policy;
  }
  return read;
}

/** Include Remember in discovery only when the checked catalogue allows it. */
export function discoveryAllowsRemember(parsed: MemoryPermission,
  policy: Awaited<ReturnType<typeof memoryToolPolicy>>)
{
  if (parsed.input) {
    return false;
  }
  // Read both modes from the checked catalogue instead of replaying its history.
  return policy.policy.tools.some(allowsRemember);
}

/** Check whether the reviewed tool permits saving a fact without approval. */
function allowsRemember(tool: Awaited<ReturnType<typeof savedMemoryPolicy>>['policy']['tools'][number])
{
  return tool.name === MemoryTool.Remember && toolDecision(tool).outcome === DecisionOutcome.Allow;
}

/** Check the saved permission without constructing a second tool request. */
async function memoryToolPolicy(store: EventStore, silo: string,
  parsed: MemoryPermission, deadline: number)
{
  /** Include the catalogue lookup in the turn's policy timing. */
  function readPolicy()
  {
    return savedMemoryPolicy(store, silo, parsed, deadline);
  }
  return measureMemoryStep('policy_history', readPolicy);
}
