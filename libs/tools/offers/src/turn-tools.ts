/** @file Choose reviewed tools for a chat message and check the exact list issued to a private turn. */
import { sha256Hex } from '@opencrane/events/digest';
import { recordIdPattern } from '@opencrane/events-fields/ids';
import type { TurnToolServer } from '@opencrane/conversations/tool-delivery';
import type { TurnSummary } from '@opencrane/auth/computer-summary';
import { computerTurnStartedDataSchema } from '@opencrane/events/data';
import { createLogger } from '@opencrane/observability';
import { losslessJson } from '@opencrane/events/lossless-json';
import type { privateCallers } from '@opencrane/models/private-callers';
import { memoryScopeId } from '@opencrane/projections/memory-keys';
import { correctTool, forgetTool, memoryRecallTool as recallTool, rememberTool,
  memoryServerInfo, personalMemoryTools } from '@opencrane/events/memory-recall';
import { personalRecallQualified } from './recall-qualification.ts';

const maximumToolBytes = 48 * 1024;
const maximumTurnBytes = 120 * 1024;
const maximumServers = 20;
const rootFieldBytes = Buffer.byteLength(',"tools":[]', 'utf8');

/** Compare the discovered definitions with the reviewed policy before offering a service. */
export interface TurnToolServerState {
  /** Identify the registered service whose current grants must be checked. */
  serverId: string;
  /** Require an active connection before offering any tool. */
  connectionId: string | null;
  /** Confirm the reviewed catalogue is available for use. */
  published: boolean;
  /** Determine whether the caller also needs consent to use a personal account. */
  accountMode: 'none' | 'personal' | 'company' | null;
  /** Retain the name and version reported by discovery when available. */
  serverInfo?: { name: string; version: string };
  /** Supply definitions from the most recent checked catalogue. */
  discoveryTools: {
    /** Find the tool named in the policy. */
    name: string;
    /** Compare this definition with the reviewed revision. */
    revision: string;
    /** Pass the checked JSON definition to the assistant when available. */
    definition?: string;
    /** Require enough detail to ask a person for approval. */
    review?: unknown;
  }[];
  /** Keep the reviewed revisions and effective access choices for this member. */
  policyTools: {
    /** Identify the action the administrator reviewed. */
    name: string;
    /** Match the discovery revision approved for this action. */
    revision: string;
    /** Exclude tools the administrator has yet to review. */
    reviewed: boolean;
    /** Require a known zero price before offering this action. */
    costCents?: number;
    /** Apply the member’s choice within the limits set by the administrator. */
    mode: 'allow' | 'ask' | 'block';
  }[];
}

interface TurnToolInput {
  rows: { serverId: string }[];
  requesterId: string;
  assistantId: string;
  baseMessageBytes: number;
  approvalWaiting?: boolean;
  readServer: (serverId: string, requesterId?: string) => Promise<TurnToolServerState | undefined>;
  canUse: (serverId: string, kind: 'person' | 'assistant', subject: string) =>
    Promise<boolean>;
  missingConnection?: (server: TurnToolServerState, reason?: 'assistant_not_allowed') => void;
  readSelection?: (requesterId: string, serverId: string, assistantId: string) => Promise<{
    assistantAllowed?: boolean;
    profileId: string; profileRevision: number; selectionRevision: number;
    generation: number;
  } | undefined>;
}

const logger = createLogger('bridge');

/** Offer reviewed tools within the space left in the computer message. */
export async function buildTurnTools(
  input: TurnToolInput,
  personalMemory = false,
): Promise<TurnToolServer[]> {
  const definitions = personalMemory ? personalMemoryTools
    : undefined;
  return assembleTurnTools(input, definitions);
}

// Offer definitions before a native thread exists; discovery still needs saved admission.
/** Restrict the initial offer to the fixed personal Memory tools. */
export function buildRecallOffer(input: TurnToolInput) {
  const memory = { serverId: 'memory' };
  const restricted = { ...input, rows: [memory], approvalWaiting: false };
  return assembleTurnTools(restricted, personalMemoryTools);
}

type PersonalMemoryInput = Omit<TurnToolInput, 'rows' | 'approvalWaiting'> & {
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
  runtime?: { sourceSha: string; imageDigest: string; environmentId: string } | undefined;
  qualification?: unknown;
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
function privateToolIdentity(identity: PrivateToolIdentity) {
  const grant = identity.grant;
  return JSON.stringify([identity.caller, grant.silo, grant.requesterId, grant.assistantId,
    grant.computerId, grant.turnId, grant.conversation, grant.thread,
    grant.generation, grant.inputGeneration, grant.expires]);
}

// Keep approval in RAM on the exact assembled list, never on a copied public frame.
/** Reject a copy, a changed list or a grant that no longer matches the private turn. */
export function checkPrivateTurnTools(tools: object, identity: PrivateToolIdentity) {
  const approved = privateCatalogues.get(tools);
  if (!approved || approved.identity !== privateToolIdentity(identity)
    || approved.definitions !== JSON.stringify(tools)) {
    return false;
  }
  const input = approved.input;
  if (!input.caller || !input.grant) return false;
  const current = { caller: input.caller, grant: input.grant };
  return approved.identity === privateToolIdentity(current)
    && personalRecallQualified(input.runtime, input.qualification) && hasPrivateBinding(input);
}

/** Limit a private read to the reviewed Recall definition. */
export async function buildPrivateTurnRecallTools(input: QualifiedPrivateMemoryInput) {
  return buildPrivateMemoryTools(input, [recallTool]);
}

// Prepare definitions only. Recall qualification does not approve native writes.
/** Limit a request to save a fact to the reviewed Remember definition. */
export async function buildPrivateTurnRememberTools(input: QualifiedPrivateMemoryInput) {
  return buildPrivateMemoryTools(input, [rememberTool]);
}

/** Limit a request to amend a fact to the reviewed Correct definition. */
export async function buildPrivateTurnCorrectTools(input: QualifiedPrivateMemoryInput) {
  return buildPrivateMemoryTools(input, [correctTool]);
}

/** Limit a removal request to the reviewed Forget definition. */
export async function buildPrivateTurnForgetTools(input: QualifiedPrivateMemoryInput) {
  return buildPrivateMemoryTools(input, [forgetTool]);
}

/** Use the fixed list when a private turn requests all four Memory operations. */
export async function buildPrivateTurnMemoryTools(input: QualifiedPrivateMemoryInput) {
  return buildPrivateMemoryTools(input, personalMemoryTools);
}

/** Repeat the private checks after the catalogue reads in case access changed. */
async function buildPrivateMemoryTools(input: QualifiedPrivateMemoryInput,
  definitions: readonly MemoryTool[]) {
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
  if (!input.caller || !input.grant) return [];
  const current = { caller: input.caller, grant: input.grant };
  if (!checkPrivateTurnTools(tools, current)) return [];
  return tools;
}

/** Accept only a matching, open personal turn recorded by Server. */
function recordedPrivateTurn(input: PrivateMemoryInput) {
  const row = input.turn?.firstStart;
  if (!row || input.turn?.firstClose || row.event.source !== 'opencrane-server'
    || row.event.type !== 'computer.turn_started' || row.event.silo !== input.silo
    || row.event.subject !== `computer-${input.assistantId}`) {
    return undefined;
  }
  const parsed = computerTurnStartedDataSchema.safeParse(row.event.data);
  if (!parsed.success || parsed.data.task !== 'chat_turn') {
    return undefined;
  }
  const turn = parsed.data;
  if (turn.executionMode !== 'restricted' || turn.sharingClass !== undefined
    || turn.requesterId !== input.requesterId || turn.assistantId !== input.assistantId) {
    return undefined;
  }
  return turn;
}

/** Require a current caller and grant for the same member, scope and computer. */
function hasPrivateBinding(input: PrivateMemoryInput) {
  const scopeId = memoryScopeId(input.silo, 'person', input.requesterId);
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
  turn: NonNullable<ReturnType<typeof recordedPrivateTurn>>, grant: PrivateMemoryGrant) {
  return grant.silo === input.silo && grant.requesterId === turn.requesterId
    && grant.assistantId === turn.assistantId && grant.computerId === turn.computerId
    && grant.turnId === turn.turnId && grant.conversation === turn.conversationId
    && grant.thread === turn.threadId;
}

type MemoryTool = typeof recallTool | typeof rememberTool | typeof correctTool | typeof forgetTool;

/** Exclude external servers when assembling a private Memory request. */
async function buildPersonalMemoryTools(input: PersonalMemoryInput, tools: readonly MemoryTool[]) {
  const restricted = { ...input, rows: [{ serverId: 'memory' }], approvalWaiting: false };
  return assembleTurnTools(restricted, tools);
}

/** Preserve the reviewed order while enforcing the list and message size limits. */
async function assembleTurnTools(input: TurnToolInput, memoryTools?: readonly MemoryTool[]) {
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
    if (prepared.omitted) omittedServers += 1;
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
  memoryTools: readonly MemoryTool[] | undefined) {
  // Offer Memory only when this turn requested its fixed catalogue.
  if (row.serverId === 'memory' && !memoryTools) return { omitted: false };
  let state = await input.readServer(row.serverId, input.requesterId);
  if (state && row.serverId === 'memory' && memoryTools) {
    state = memoryToolsOnly(state, memoryTools);
  }
  if (!state || !isAvailableServer(state)) return { omitted: false };
  if (!hasComputerCompatibleFields(state)) return { omitted: true };
  const selected = reviewedDefinitions(state, input.approvalWaiting === true);
  if (!selected.definitions.length) return { omitted: false };
  // Read independent eligibility facts together; every result is still required.
  const permission = canUseServer(input, state.serverId);
  const selection = selectedAccountAvailable(input, state);
  const [permitted, connected] = await Promise.all([permission, selection]);
  if (!permitted) return { omitted: false };
  if (connected !== true) {
    const reason = connected === 'assistant_not_allowed' ? connected : undefined;
    input.missingConnection?.(state, reason);
    return { omitted: false };
  }
  const entry = makeTurnToolServer(state, selected);
  return { entry, omitted: false };
}

/** Require consent for this assistant when a personal account is needed. */
async function selectedAccountAvailable(input: TurnToolInput, state: TurnToolServerState) {
  if (state.accountMode !== 'personal') return true;
  const selection = await input.readSelection?.(input.requesterId, state.serverId, input.assistantId);
  if (selection?.assistantAllowed === false) return 'assistant_not_allowed' as const;
  return selection !== undefined;
}

/** Omit duplicate keys and servers that would exceed the message limits. */
function turnToolFits(entry: TurnToolServer, tools: TurnToolServer[],
  keys: Set<string>, availableBytes: number) {
  return !keys.has(entry.key) && tools.length < maximumServers &&
    fitsBudget(tools, entry, availableBytes);
}

/** Keep only the requested Memory operations that match the saved review. */
function memoryToolsOnly(state: TurnToolServerState, definitions: readonly MemoryTool[]) {
  const discoveryTools: TurnToolServerState['discoveryTools'] = [];
  const policyTools: TurnToolServerState['policyTools'] = [];
  for (const definition of definitions) {
    const selected = memoryToolOnly(state, definition);
    if (!selected) continue;
    discoveryTools.push(...selected.discoveryTools);
    policyTools.push(...selected.policyTools);
  }
  return { ...state, discoveryTools, policyTools };
}

/** Reject any definition that differs from the built-in Memory operation. */
function memoryToolOnly(state: TurnToolServerState,
  definition: MemoryTool): TurnToolServerState | undefined {
  if (state.serverId !== 'memory' || state.connectionId !== 'server' ||
      state.serverInfo?.name !== memoryServerInfo.name ||
      state.serverInfo.version !== memoryServerInfo.version) return undefined;
  /** Check the saved definition and policy for the same operation. */
  function matchesName(tool: { name: string }) {
    return tool.name === definition.name;
  }
  const discovered = state.discoveryTools.filter(matchesName);
  const policies = state.policyTools.filter(matchesName);
  if (discovered.length !== 1 || policies.length !== 1) return undefined;
  const tool = discovered[0]!;
  const policy = policies[0]!;
  if (!tool.definition || policy.mode !== 'allow') return undefined;
  const expected = losslessJson(JSON.stringify(definition));
  if (tool.revision !== expected.digest || policy.revision !== expected.digest) return undefined;
  try {
    // Reject changed instructions or schemas, even if a saved review names this tool.
    const actual = losslessJson(tool.definition);
    if (actual.canonical !== expected.canonical) return undefined;
  } catch {
    return undefined;
  }
  return { ...state, discoveryTools: discovered, policyTools: policies };
}

/** Record the number left out without logging tool names or account details. */
function logOmittedServers(omittedServers: number) {
  if (omittedServers === 0) return;
  logger.info({ operation: 'chat.turn_tools', omittedServers },
    'Some reviewed tool servers were left out of a turn');
}

/** Limit the offer to published servers with a supported account mode. */
function isAvailableServer(state: TurnToolServerState) {
  return state.published && (state.accountMode === 'none' || state.accountMode === 'personal')
    && state.connectionId !== null;
}

/** Keep incompatible identifiers and oversized descriptions out of the message. */
function hasComputerCompatibleFields(state: TurnToolServerState) {
  if (!recordIdPattern.test(state.serverId) || !state.connectionId ||
      !recordIdPattern.test(state.connectionId)) return false;
  if (state.serverInfo && (state.serverInfo.name.length > 200 ||
      state.serverInfo.version.length > 200)) return false;
  return state.discoveryTools.every(hasValidDefinitionLength);
}

/** Enforce the computer’s limit on individual definitions. */
function hasValidDefinitionLength(tool: TurnToolServerState['discoveryTools'][number]) {
  return tool.definition === undefined || tool.definition.length <= 32_768;
}

/** Require separate grants for the requester and the assistant. */
async function canUseServer(input: TurnToolInput, serverId: string) {
  const permissionReads = [
    input.canUse(serverId, 'person', input.requesterId),
    input.canUse(serverId, 'assistant', input.assistantId),
  ];
  const [requesterCanUse, assistantCanUse] = await Promise.all(permissionReads);
  return requesterCanUse && assistantCanUse;
}

/** Select only free, reviewed tools that can run in the current approval mode. */
function reviewedDefinitions(state: TurnToolServerState, approvalWaiting: boolean) {
  const definitions: string[] = [];
  const modes: Record<string, 'allow' | 'ask'> = {};
  for (const policyTool of state.policyTools) {
    if (!policyTool.reviewed || policyTool.costCents !== 0 || policyTool.mode === 'block') {
      continue;
    }
    /** Match the revision the administrator reviewed as well as its name. */
    function matchesPolicy(tool: TurnToolServerState['discoveryTools'][number]) {
      return tool.name === policyTool.name && tool.revision === policyTool.revision;
    }
    const discovered = state.discoveryTools.find(matchesPolicy);
    if (!discovered?.definition || !isValidDefinition(discovered.definition)) continue;
    if (policyTool.mode === 'ask' && (!approvalWaiting || !discovered.review)) continue;
    definitions.push(discovered.definition);
    modes[policyTool.name] = policyTool.mode;
  }
  return { definitions, modes };
}

/** Keep malformed JSON out of the computer message. */
function isValidDefinition(definition: string) {
  try {
    const parsed = JSON.parse(definition) as unknown;
    return parsed !== undefined;
  } catch {
    return false;
  }
}

/** Give the computer a stable key for the reviewed connection. */
function makeTurnToolServer(state: TurnToolServerState,
  selected: ReturnType<typeof reviewedDefinitions>): TurnToolServer {
  if (!state.connectionId) throw new Error('Tool server connection is unavailable');
  const result: TurnToolServer = {
    key: `oc_${sha256Hex(state.serverId).slice(0, 10)}`,
    serverId: state.serverId,
    connectionId: state.connectionId,
    definitions: selected.definitions,
    modes: selected.modes,
  };
  if (state.serverInfo) result.serverInfo = state.serverInfo;
  return result;
}

/** Measure the entire encoded list including array punctuation. */
function fitsBudget(current: TurnToolServer[], candidate: TurnToolServer, budget: number) {
  const next = [...current, candidate];
  return Buffer.byteLength(JSON.stringify(next), 'utf8') <= budget;
}
