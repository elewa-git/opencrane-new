/** @file Pick the tools on a server that an administrator reviewed and a turn can use. */
import { recordIdPattern } from '@opencrane/events-fields/ids';
import type { TurnToolServer } from '@opencrane/conversations-tools';
import { losslessJson } from '@opencrane/events-json';
import { memoryServerInfo } from '@opencrane/events-memory-catalogue';
import { ToolAccountMode, ToolMode } from '@opencrane/events-tools-catalogue/modes';
import { memoryPolicyConnectionId, memoryPolicyServerId } from '@opencrane/events-memory-recall/server';
import { messageJsonSchema } from '@opencrane/protocol-json';
import type { TurnToolServerState } from './turn-tools.types.ts';
import type { MemoryTool } from './models/memory-tool.model.ts';

const maximumServerTextLength = 200;

const maximumDefinitionLength = 32_768;

const freeToolCents = 0;

/** Keep only the requested Memory operations that match the saved review. */
export function memoryToolsOnly(state: TurnToolServerState, definitions: readonly MemoryTool[])
{
  const discoveryTools: TurnToolServerState['discoveryTools'] = [];
  const policyTools: TurnToolServerState['policyTools'] = [];
  for (const definition of definitions) {
    const selected = memoryToolOnly(state, definition);
    if (!selected)
      continue;
    discoveryTools.push(...selected.discoveryTools);
    policyTools.push(...selected.policyTools);
  }
  return { ...state, discoveryTools, policyTools };
}

/** Reject any definition that differs from the built-in Memory operation. */
function memoryToolOnly(state: TurnToolServerState,
  definition: MemoryTool): TurnToolServerState | undefined
{
  if (state.serverId !== memoryPolicyServerId || state.connectionId !== memoryPolicyConnectionId ||
      state.serverInfo?.name !== memoryServerInfo.name ||
      state.serverInfo.version !== memoryServerInfo.version)
    return undefined;
  /** Check the saved definition and policy for the same operation. */
  function matchesName(tool: Pick<TurnToolServerState['discoveryTools'][number], 'name'>)
  {
    return tool.name === definition.name;
  }
  const discovered = state.discoveryTools.filter(matchesName);
  const policies = state.policyTools.filter(matchesName);
  if (discovered.length !== 1 || policies.length !== 1)
    return undefined;
  const tool = discovered[0]!;
  const policy = policies[0]!;
  if (!tool.definition || policy.mode !== ToolMode.Allow)
    return undefined;
  const expected = losslessJson(JSON.stringify(definition));
  if (tool.revision !== expected.digest || policy.revision !== expected.digest)
    return undefined;
  try {
    // Reject changed instructions or schemas, even if a saved review names this tool.
    const actual = losslessJson(tool.definition);
    if (actual.canonical !== expected.canonical)
      return undefined;
  } catch {
    return undefined;
  }
  return { ...state, discoveryTools: discovered, policyTools: policies };
}

/** Limit the offer to published servers with a supported account mode. */
export function isAvailableServer(state: TurnToolServerState)
{
  return state.published &&
    (state.accountMode === ToolAccountMode.None || state.accountMode === ToolAccountMode.Personal) &&
    state.connectionId !== null;
}

/** Keep incompatible identifiers and oversized descriptions out of the message. */
export function hasComputerCompatibleFields(state: TurnToolServerState)
{
  if (!recordIdPattern.test(state.serverId) || !state.connectionId ||
      !recordIdPattern.test(state.connectionId))
    return false;
  if (state.serverInfo && (state.serverInfo.name.length > maximumServerTextLength ||
      state.serverInfo.version.length > maximumServerTextLength))
    return false;
  return state.discoveryTools.every(hasValidDefinitionLength);
}

/** Enforce the computer’s limit on individual definitions. */
function hasValidDefinitionLength(tool: TurnToolServerState['discoveryTools'][number])
{
  return tool.definition === undefined || tool.definition.length <= maximumDefinitionLength;
}

/** Select only free, reviewed tools that can run in the current approval mode. */
export function reviewedDefinitions(state: TurnToolServerState, approvalWaiting: boolean)
{
  const definitions: string[] = [];
  const modes: TurnToolServer['modes'] = {};
  for (const policyTool of state.policyTools) {
    if (!policyTool.reviewed || policyTool.costCents !== freeToolCents ||
        policyTool.mode === ToolMode.Block) {
      continue;
    }
    /** Match the revision the administrator reviewed as well as its name. */
    function matchesPolicy(tool: TurnToolServerState['discoveryTools'][number])
    {
      return tool.name === policyTool.name && tool.revision === policyTool.revision;
    }
    const discovered = state.discoveryTools.find(matchesPolicy);
    if (!discovered?.definition || !isValidDefinition(discovered.definition))
      continue;
    if (policyTool.mode === ToolMode.Ask && (!approvalWaiting || !discovered.review))
      continue;
    definitions.push(discovered.definition);
    modes[policyTool.name] = policyTool.mode;
  }
  return { definitions, modes };
}

/** Keep malformed JSON out of the computer message. */
function isValidDefinition(definition: string)
{
  try {
    const parsed = messageJsonSchema.safeParse(JSON.parse(definition));
    return parsed.success;
  } catch {
    return false;
  }
}
