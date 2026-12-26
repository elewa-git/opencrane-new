/** @file Choose reviewed tools for a chat message and check the exact list issued to a private turn. */
import { sha256Hex } from '@opencrane/events/digest';
import { recordIdPattern } from '@opencrane/events-fields/ids';
import type { TurnToolServer } from '@opencrane/conversations/tool-delivery';
import type { TurnSummary } from '@opencrane/auth/computer-summary';
import { computerTurnStartedDataSchema } from '@opencrane/events-computers-turns';
import { createLogger } from '@opencrane/observability';
import { losslessJson } from '@opencrane/events/lossless-json';
import type { privateCallers } from '@opencrane/models/private-callers';
import { memoryScopeId } from '@opencrane/projections/memory-keys';
import { correctTool, forgetTool, memoryRecallTool as recallTool, rememberTool,
  memoryServerInfo, personalMemoryTools } from '@opencrane/events/memory-recall';
import { ResourceSubject } from '@opencrane/authz/members';
import { ComputerTurnEventType } from '@opencrane/events-computers/delegation';
import { TurnExecutionMode } from '@opencrane/events-conversations-turns/fields';
import { EventSource } from '@opencrane/events-envelope';
import { ToolAccountMode, ToolMode } from '@opencrane/events-tools-catalogue/modes';
import { memoryRevisionIdentitySchema } from '@opencrane/events/memory';
import { memoryPolicyConnectionId, memoryPolicyServerId } from '@opencrane/events/memory-server-id';
import { messageJsonSchema } from '@opencrane/protocol-json';
import { chatTask } from '@opencrane/models/routing';
import { PersonalConnectionReason } from '@opencrane/protocol/personal-connections';
import type { ToolSubject, TurnToolServerState } from './turn-tools.types.ts';
import { personalRecallQualified } from './recall-qualification.ts';

const personalScope = memoryRevisionIdentitySchema.shape.scopeKind.enum.person;
const consentRequired = PersonalConnectionReason.assistant_not_allowed;
const maximumServerTextLength = 200;
const maximumDefinitionLength = 32_768;
const freeToolCents = 0;
const serverKeyLength = 10;
/** Identify omissions in the chat logs without recording server or account names. */
const omittedServerLogTag = 'chat.turn_tools';
const maximumToolBytes = 48 * 1024;
const maximumTurnBytes = 120 * 1024;
const maximumServers = 20;
const rootFieldBytes = Buffer.byteLength(',"tools":[]', 'utf8');

/** Check account and permission facts shared by normal chat and private Memory turns. */
interface TurnToolAccess {
  requesterId: string;
  assistantId: string;
  baseMessageBytes: number;
  readServer: (serverId: string, requesterId?: string) => Promise<TurnToolServerState | undefined>;
  canUse: (serverId: string, kind: ToolSubject, subject: string) =>
    Promise<boolean>;
  missingConnection?: (server: TurnToolServerState, reason?: typeof consentRequired) => void;
  readSelection?: (requesterId: string, serverId: string, assistantId: string) => Promise<{
    assistantAllowed?: boolean;
    profileId: string; profileRevision: number; selectionRevision: number;
    generation: number;
  } | undefined>;
}

/** Include only catalogue candidates and approval handling specific to this turn. */
interface TurnToolInput extends TurnToolAccess {
  rows: { serverId: string }[];
  approvalWaiting?: boolean;
}

const logger = createLogger('bridge');

/** Offer reviewed tools within the space left in the computer message. */
export async function buildTurnTools(
  input: TurnToolInput,
  personalMemory = false,
): Promise<TurnToolServer[]>
{
  const definitions = personalMemory ? personalMemoryTools
    : undefined;
  return assembleTurnTools(input, definitions);
}

// Offer definitions before a native thread exists; discovery still needs saved admission.
/** Restrict the initial offer to the fixed personal Memory tools. */
export function buildRecallOffer(input: TurnToolInput)
{
  const memory = { serverId: memoryPolicyServerId };
  const restricted = { ...input, rows: [memory], approvalWaiting: false };
  return assembleTurnTools(restricted, personalMemoryTools);
}

type PersonalMemoryInput = TurnToolAccess & {
  silo: string;
  scopeId: string;
};

type PrivateCallers = ReturnType<typeof privateCallers>;
type PrivateMemoryGrant = Parameters<PrivateCallers['register']>[0] & {
  silo: string;
  requesterId: string;
  assistantId: string;
  computerId: string;
  thread: string;
};
type PrivateMemoryInput = PersonalMemoryInput & {
  turn: TurnSummary | undefined;
  grant: PrivateMemoryGrant | undefined;
  caller: string | undefined;
  callers: Pick<PrivateCallers, 'identify' | 'permits' | 'check'>;
};
type QualifiedPrivateMemoryInput = PrivateMemoryInput & {
  runtime?: Parameters<typeof personalRecallQualified>[0];
  qualification?: Parameters<typeof personalRecallQualified>[1];
};

interface PrivateToolIdentity {
  caller: string;
  grant: PrivateMemoryGrant;
}

const privateCatalogues = new WeakMap<object, {
  identity: string;
  definitions: string;
  input: QualifiedPrivateMemoryInput;
}>();

/** Bind the offer to the caller and the exact private turn that received it. */
function privateToolIdentity(identity: PrivateToolIdentity)
{
  const grant = identity.grant;
  return JSON.stringify([identity.caller, grant.silo, grant.requesterId, grant.assistantId,
    grant.computerId, grant.turnId, grant.conversation, grant.thread,
    grant.generation, grant.inputGeneration, grant.expires]);
}

// Keep approval in RAM on the exact assembled list, never on a copied public frame.
/** Reject a copy, a changed list or a grant that no longer matches the private turn. */
export function checkPrivateTurnTools(tools: object, identity: PrivateToolIdentity)
{
  const approved = privateCatalogues.get(tools);
  if (!approved || approved.identity !== privateToolIdentity(identity)
    || approved.definitions !== JSON.stringify(tools)) {
    return false;
  }
  const input = approved.input;
  if (!input.caller || !input.grant)
    return false;
  const current = { caller: input.caller, grant: input.grant };
  return approved.identity === privateToolIdentity(current)
    && personalRecallQualified(input.runtime, input.qualification) && hasPrivateBinding(input);
}

/** Limit a private read to the reviewed Recall definition. */
export async function buildPrivateTurnRecallTools(input: QualifiedPrivateMemoryInput)
{
  return buildPrivateMemoryTools(input, [recallTool]);
}

// Prepare definitions only. Recall qualification does not approve native writes.
/** Limit a request to save a fact to the reviewed Remember definition. */
export async function buildPrivateTurnRememberTools(input: QualifiedPrivateMemoryInput)
{
  return buildPrivateMemoryTools(input, [rememberTool]);
}

/** Limit a request to amend a fact to the reviewed Correct definition. */
export async function buildPrivateTurnCorrectTools(input: QualifiedPrivateMemoryInput)
{
  return buildPrivateMemoryTools(input, [correctTool]);
}

/** Limit a removal request to the reviewed Forget definition. */
export async function buildPrivateTurnForgetTools(input: QualifiedPrivateMemoryInput)
{
  return buildPrivateMemoryTools(input, [forgetTool]);
}

/** Use the fixed list when a private turn requests all four Memory operations. */
export async function buildPrivateTurnMemoryTools(input: QualifiedPrivateMemoryInput)
{
  return buildPrivateMemoryTools(input, personalMemoryTools);
}

/** Repeat the private checks after the catalogue reads in case access changed. */
async function buildPrivateMemoryTools(input: QualifiedPrivateMemoryInput,
  definitions: readonly MemoryTool[])
{
  if (!personalRecallQualified(input.runtime, input.qualification) || !hasPrivateBinding(input)
    || !input.caller || !input.grant) {
    return [];
  }
  const original = { caller: input.caller, grant: input.grant };
  const identity = privateToolIdentity(original);
  const tools = await buildPersonalMemoryTools(input, definitions);
  const approved = { identity, definitions: JSON.stringify(tools), input };
  privateCatalogues.set(tools, approved);
  // Repeat qualification and recorded identity checks after catalogue and access reads.
  if (!input.caller || !input.grant)
    return [];
  const current = { caller: input.caller, grant: input.grant };
  if (!checkPrivateTurnTools(tools, current))
    return [];
  return tools;
}

/** Accept only a matching, open personal turn recorded by Server. */
function recordedPrivateTurn(input: PrivateMemoryInput)
{
  const row = input.turn?.firstStart;
  if (!row || input.turn?.firstClose || row.event.source !== EventSource.Server
    || row.event.type !== ComputerTurnEventType.Started || row.event.silo !== input.silo
    || row.event.subject !== `computer-${input.assistantId}`) {
    return undefined;
  }
  const parsed = computerTurnStartedDataSchema.safeParse(row.event.data);
  if (!parsed.success || parsed.data.task !== chatTask) {
    return undefined;
  }
  const turn = parsed.data;
  if (turn.executionMode !== TurnExecutionMode.Restricted || turn.sharingClass !== undefined
    || turn.requesterId !== input.requesterId || turn.assistantId !== input.assistantId) {
    return undefined;
  }
  return turn;
}

/** Require a current caller and grant for the same member, scope and computer. */
function hasPrivateBinding(input: PrivateMemoryInput)
{
  const scopeId = memoryScopeId(input.silo, personalScope, input.requesterId);
  if (input.scopeId !== scopeId) {
    return false;
  }
  const turn = recordedPrivateTurn(input);
  const grant = input.grant;
  if (!turn || !grant || !input.caller || !Number.isSafeInteger(grant.expires)
    || grant.expires <= Date.now()) {
    return false;
  }
  if (!matchesRecordedGrant(input, turn, grant)) {
    return false;
  }
  const callerTurn = input.callers.identify(`Bearer ${input.caller}`);
  if (!callerTurn || !input.callers.permits(callerTurn, grant.turnId, grant.thread)) {
    return false;
  }
  try {
    // Reuse the proxy's checks for a live registration, generations and bound thread.
    const grantFields = { ...grant };
    return input.callers.check(grantFields);
  } catch {
    return false;
  }
}

/** Prevent a grant for another thread or assistant from authorising this offer. */
function matchesRecordedGrant(input: PersonalMemoryInput,
  turn: NonNullable<ReturnType<typeof recordedPrivateTurn>>, grant: PrivateMemoryGrant)
{
  return grant.silo === input.silo && grant.requesterId === turn.requesterId
    && grant.assistantId === turn.assistantId && grant.computerId === turn.computerId
    && grant.turnId === turn.turnId && grant.conversation === turn.conversationId
    && grant.thread === turn.threadId;
}

type MemoryTool = typeof recallTool | typeof rememberTool | typeof correctTool | typeof forgetTool;

/** Exclude external servers when assembling a private Memory request. */
async function buildPersonalMemoryTools(input: PersonalMemoryInput, tools: readonly MemoryTool[])
{
  const restricted = { ...input, rows: [{ serverId: memoryPolicyServerId }], approvalWaiting: false };
  return assembleTurnTools(restricted, tools);
}

/** Preserve the reviewed order while enforcing the list and message size limits. */
async function assembleTurnTools(input: TurnToolInput, memoryTools?: readonly MemoryTool[])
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

/** Keep only the requested Memory operations that match the saved review. */
function memoryToolsOnly(state: TurnToolServerState, definitions: readonly MemoryTool[])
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

/** Record the number left out without logging tool names or account details. */
function logOmittedServers(omittedServers: number)
{
  if (omittedServers === 0)
    return;
  const details = { operation: omittedServerLogTag, omittedServers };
  logger.info(details, 'Some reviewed tool servers were left out of a turn');
}

/** Limit the offer to published servers with a supported account mode. */
function isAvailableServer(state: TurnToolServerState)
{
  return state.published &&
    (state.accountMode === ToolAccountMode.None || state.accountMode === ToolAccountMode.Personal) &&
    state.connectionId !== null;
}

/** Keep incompatible identifiers and oversized descriptions out of the message. */
function hasComputerCompatibleFields(state: TurnToolServerState)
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

/** Select only free, reviewed tools that can run in the current approval mode. */
function reviewedDefinitions(state: TurnToolServerState, approvalWaiting: boolean)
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
