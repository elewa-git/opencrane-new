/** @file Build the list of tool servers that fits in one message to the computer. */
import { sha256Hex } from '@opencrane/events-digest';
import type { TurnToolServer } from '@opencrane/conversations-tools';
import { ResourceSubject } from '@opencrane/authz/members';
import { ToolAccountMode } from '@opencrane/events-tools-catalogue/modes';
import { memoryPolicyServerId } from '@opencrane/events-memory-recall/server';
import type { TurnToolServerState } from './turn-tools.types.ts';
import type { TurnToolInput } from './models/turn-tool-request.model.ts';
import type { MemoryTool } from './models/memory-tool.model.ts';
import {
  memoryToolsOnly, isAvailableServer, hasComputerCompatibleFields, reviewedDefinitions,
} from './tool-review.logic.ts';
import { consentRequired } from './models/account-consent.model.ts';
import { logOmittedServers } from './offer-log.infra.ts';

const serverKeyLength = 10;

const maximumToolBytes = 48 * 1024;

const maximumTurnBytes = 120 * 1024;

const maximumServers = 20;

const rootFieldBytes = Buffer.byteLength(',"tools":[]', 'utf8');

/** Preserve the reviewed order while enforcing the list and message size limits. */
export async function assembleTurnTools(input: TurnToolInput, memoryTools?: readonly MemoryTool[])
{
  const availableBytes = Math.min(maximumToolBytes,
    maximumTurnBytes - input.baseMessageBytes - rootFieldBytes);
  if (availableBytes <= 0) {
    logOmittedServers(input.rows.length);
    return [];
  }

  const tools: TurnToolServer[] = [];
  const keys = new Set<string>();
  let omittedServers = 0;
  for (const row of input.rows) {
    const prepared = await prepareTurnTool(input, row, memoryTools);
    if (prepared.omitted)
      omittedServers += 1;
    if (prepared.entry && !turnToolFits(prepared.entry, tools, keys, availableBytes)) {
      omittedServers += 1;
      continue;
    }
    if (prepared.entry) {
      tools.push(prepared.entry);
      keys.add(prepared.entry.key);
    }
  }

  logOmittedServers(omittedServers);
  return tools;
}

/** Check both grants before revealing that an account needs attention. */
async function prepareTurnTool(input: TurnToolInput, row: TurnToolInput['rows'][number],
  memoryTools: readonly MemoryTool[] | undefined)
{
  // Offer Memory only when this turn requested its fixed catalogue.
  if (row.serverId === memoryPolicyServerId && !memoryTools)
    return { omitted: false };
  let state = await input.readServer(row.serverId, input.requesterId);
  if (state && row.serverId === memoryPolicyServerId && memoryTools) {
    state = memoryToolsOnly(state, memoryTools);
  }
  if (!state || !isAvailableServer(state))
    return { omitted: false };
  if (!hasComputerCompatibleFields(state))
    return { omitted: true };
  const selected = reviewedDefinitions(state, input.approvalWaiting === true);
  if (!selected.definitions.length)
    return { omitted: false };
  // Read independent eligibility facts together; every result is still required.
  const permission = canUseServer(input, state.serverId);
  const selection = selectedAccountAvailable(input, state);
  const [permitted, connected] = await Promise.all([permission, selection]);
  if (!permitted)
    return { omitted: false };
  if (connected !== true) {
    const reason = connected === consentRequired ? connected : undefined;
    input.missingConnection?.(state, reason);
    return { omitted: false };
  }
  const entry = makeTurnToolServer(state, selected);
  return { entry, omitted: false };
}

/** Require consent for this assistant when a personal account is needed. */
async function selectedAccountAvailable(input: TurnToolInput, state: TurnToolServerState):
  Promise<boolean | typeof consentRequired>
{
  if (state.accountMode !== ToolAccountMode.Personal)
    return true;
  const selection = await input.readSelection?.(input.requesterId, state.serverId, input.assistantId);
  if (selection?.assistantAllowed === false)
    return consentRequired;
  return selection !== undefined;
}

/** Omit duplicate keys and servers that would exceed the message limits. */
function turnToolFits(entry: TurnToolServer, tools: TurnToolServer[],
  keys: Set<string>, availableBytes: number)
{
  return !keys.has(entry.key) && tools.length < maximumServers &&
    fitsBudget(tools, entry, availableBytes);
}

/** Require separate grants for the requester and the assistant. */
async function canUseServer(input: TurnToolInput, serverId: string)
{
  const permissionReads = [
    input.canUse(serverId, ResourceSubject.Person, input.requesterId),
    input.canUse(serverId, ResourceSubject.Assistant, input.assistantId),
  ];
  const [requesterCanUse, assistantCanUse] = await Promise.all(permissionReads);
  return requesterCanUse && assistantCanUse;
}

/** Give the computer a stable key for the reviewed connection. */
function makeTurnToolServer(state: TurnToolServerState,
  selected: ReturnType<typeof reviewedDefinitions>): TurnToolServer
{
  if (!state.connectionId)
    throw new Error('Tool server connection is unavailable');
  const serverDigest = sha256Hex(state.serverId);
  const shortId = serverDigest.slice(0, serverKeyLength);
  const result: TurnToolServer = {
    key: `oc_${shortId}`,
    serverId: state.serverId,
    connectionId: state.connectionId,
    definitions: selected.definitions,
    modes: selected.modes,
  };
  if (state.serverInfo)
    result.serverInfo = state.serverInfo;
  return result;
}

/** Measure the entire encoded list including array punctuation. */
function fitsBudget(current: TurnToolServer[], candidate: TurnToolServer, budget: number)
{
  const next = [...current, candidate];
  return Buffer.byteLength(JSON.stringify(next), 'utf8') <= budget;
}
