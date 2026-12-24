import { measureMemoryStep } from '@opencrane/memory/timing';
import { memoryContextLifetimeMs } from '@opencrane/events/memory-recall';
import type { personalMemoryTools } from '@opencrane/events/memory-recall';
import { recordIdSchema } from '@opencrane/events';
import { createLocalJWKSet, jwtVerify, type JSONWebKeySet } from 'jose';
import { z } from 'zod';
import type { EventStore, StoredEvent } from '@opencrane/event-store';
import { grantStream, type Binding } from '@opencrane/authz';
import { isToolPolicyAvailable, memoryScopeId } from '@opencrane/projections';
import { assistantCreatedDataSchema, computerTurnStartedDataSchema, sessionConfiguration,
  type MemoryIdentity } from '@opencrane/events';
import { type AuthorityPermissions, type authorityFence, authorityHistoryReader, decisionAuthorityFence,
  currentAuthority, AuthorityRefused, type InitialMemoryReadStart,
  type RememberWriteStart } from '@opencrane/authz';
import { confirmDecisionAccess, decisionActivity, type ActivityReadOptions } from './decision-activity.ts';
import { mcpPolicy, parseMcpCall, parseMemoryRequest, toolDecision } from './mcp.ts';
import { closesDecisionTurn } from './approvals.ts';
import { memoryHistoryAt } from '@opencrane/memory/access-history';
import { prepareCatalogueHistory } from './catalogue-authority.ts';
import { grantGivenDataSchema, grantRevokedDataSchema, readEventFields } from '@opencrane/events';
import { groupMembership } from '@opencrane/people';
import type { IncomingHttpHeaders } from 'node:http';

type PreparedMemoryReads = {
  activity: Awaited<ReturnType<typeof decisionActivity>>;
  applied: (eventId: string) => Promise<boolean>;
};

const savedExecutionModeSchema = computerTurnStartedDataSchema.options[0].shape.executionMode
  .catch('memory_free');

const identifier = recordIdSchema;
const digest = z.string().regex(/^[a-f0-9]{64}$/u);
const dispatchSchema = z.object({ permitDigest: digest, backendGeneration: identifier,
  schemaDigest: digest, policyRevision: z.int().nonnegative() });
export type MemoryDispatch = z.infer<typeof dispatchSchema>;
const claimsSchema = z.object({ silo: identifier, requester: identifier, assistant: identifier,
  computer: identifier, generation: z.int().positive(), conversation: identifier,
  turn: identifier, thread: identifier,
  operation: z.enum(['recall', 'remember', 'correct', 'forget', 'server/discover', 'tools/list']),
  scopes: z.array(digest).max(1), contentAccess: z.literal('private'),
  bodyDigest: digest, callId: z.string().min(1).max(200), requestId: z.uuid(),
  preparing: z.boolean().optional(), preparationId: z.uuid().optional(),
  inputGeneration: identifier.optional(),
  dispatch: dispatchSchema, contextPosition: z.int().nonnegative(), exp: z.number(), iat: z.number() });
export type MemoryContext = z.infer<typeof claimsSchema>;

type MemoryToolName = typeof personalMemoryTools[number]['name'];
type DiscoveryMethod = Exclude<MemoryContext['operation'], MemoryToolName>;

/** Compare the signed claims with the parsed request without exposing its text or headers. */
type MemoryRequestBinding = {
  bodyDigest: string;
  input: { operation: MemoryToolName; scopeId: string } | undefined;
  request: {
    method: DiscoveryMethod | 'tools/call';
    params: { _meta: { threadId: string; callId: string } };
  };
};

const refusalCode = z.enum(['agent_person_scope_only', 'memory_tool_configuration',
  'memory_tool_unavailable']);
export class MemoryToolRefused extends Error {
  constructor(code: z.infer<typeof refusalCode>) {
    super(refusalCode.parse(code));
  }
}


/** Check the signature and match this request before checking the caller's current rights. */
export async function verifyMemoryContext(token: string,
  identity: { jwks: JSONWebKeySet; issuer: string },
  parsed: MemoryRequestBinding) {
  const keys = createLocalJWKSet(identity.jwks);
  const verified = await jwtVerify(token, keys, { issuer: identity.issuer,
    audience: 'memory-mcp', algorithms: ['ES256'], requiredClaims: ['exp', 'iat'] });
  const claims = claimsSchema.parse(verified.payload);
  const operation = parsed.input ? parsed.input.operation : parsed.request.method;
  const scopes = parsed.input ? [parsed.input.scopeId] : [];
  const matchingScopes = claims.scopes.length === scopes.length && claims.scopes[0] === scopes[0];
  const maximumLifetimeMs = memoryContextLifetimeMs(operation, claims.preparing);
  const maximumExpiry = claims.iat + maximumLifetimeMs / 1000;
  if (claims.exp * 1000 <= Date.now() || claims.exp <= claims.iat || claims.exp > maximumExpiry ||
      claims.iat * 1000 > Date.now() || claims.bodyDigest !== parsed.bodyDigest ||
      claims.operation !== operation || !matchingScopes ||
      claims.thread !== parsed.request.params._meta.threadId ||
      claims.callId !== parsed.request.params._meta.callId) {
    throw new Error('Memory context refused');
  }
  return claims;
}

/** Check saved and current permissions for the signed caller before using a Memory tool. */
export async function memoryRights(store: EventStore, binding: Binding,
  claims: ThreadIdentity, parsed: ReturnType<typeof parseMemoryRequest>,
  deadline: number, includeDispatch?: (...subjects: string[]) => void,
  prepared?: PreparedMemoryReads, permissions?: AuthorityPermissions) {
  const activity = prepared?.activity ??
    await prepareMemoryActivity(store, binding, claims, parsed, deadline);
  if (prepared) await activity.confirm(deadline, false, true);
  await preparePolicyHistory(store, binding.silo, parsed, deadline);
  const applied = prepared?.applied;
  const historyForCheck = memoryHistoryReader(store, binding.silo, parsed.input?.operation);
  const readPolicy = memoryPolicyReader(store, binding.silo, parsed);
  let writeAuthority: Awaited<ReturnType<typeof decisionAuthorityFence>> | undefined;
  let readAuthority: Awaited<ReturnType<typeof decisionAuthorityFence>> | undefined;
  const rights = await check(deadline);
  async function confirm(checkDeadline = deadline) {
    // Keep the full permission check for writes, including changes during validation.
    if ((prepared || permissions) && readAuthority && writeAuthority === undefined) {
      await confirmReadOnlyMemoryAccess(activity, permissions, readAuthority, checkDeadline);
      return rights;
    }
    return check(checkDeadline);
  }
  return { ...rights, confirm, writeAuthority };

  async function check(checkDeadline = deadline) {
    const started = memoryAccessStart(parsed, permissions);
    const authority = writeAuthority ?? await decisionAuthorityFence(store, started, [],
      claims.requester, claims.assistant, undefined, checkDeadline);
    readAuthority = authority;
    // Keep the original write check so removing and restoring a grant still refuses the write.
    if (parsed.input && parsed.input.operation !== 'recall') {
      writeAuthority = authority;
    }
    async function confirmAuthority() {
      await confirmDecisionAccess(activity, authority, false);
    }
    function include(...subjects: string[]) {
      authority.include(...subjects);
      includeDispatch?.(...subjects);
    }
    const snapshot = { include, head: authority.head,
      deadline: authority.deadline };
    const fresh = Object.assign(confirmAuthority, snapshot);
    // Reuse Remember history at this position; still check permissions and later events.
    const readHistory = historyForCheck(authority, fresh);
    fresh.include('mcp-memory');
    const policy = await readPolicy(checkDeadline);
    if (policy.outcome === 'ask') {
      throw new MemoryToolRefused('memory_tool_configuration');
    }
    if (policy.outcome !== 'allow') {
      throw new Error('Memory tool policy refused');
    }
    const canRemember = discoveryAllowsRemember(parsed, policy);
    const selected = await selectedMemoryScope(store, binding, claims, parsed.input?.scopeId,
      fresh, readHistory, applied);
    const scope = selected.scope;
    await requireRecordedGrants(readHistory, binding.silo, claims, 'mcp_server', 'memory', fresh);
    let contextDigest = await currentAuthority(store, binding, claims.requester,
      claims.assistant, claims.conversation, 'mcp_server', 'memory', fresh,
      activity.conversation, undefined, applied, readHistory, permissions);
    // Keep discovery free of fact access. Each recall checks its selected scope separately.
    if (parsed.input) {
      let resourceTypes = ['memory_read'];
      if (parsed.input.operation !== 'recall') {
        // Limit agent writes to the requester, even when shared sources and grants are valid.
        if (scope.scopeKind !== 'person' || scope.ownerId !== claims.requester) {
          throw new MemoryToolRefused('agent_person_scope_only');
        }
        resourceTypes = ['memory_read', 'memory_write'];
        if (parsed.input.operation === 'remember') resourceTypes = ['memory_write'];
      }
      for (const resourceType of resourceTypes) {
        await requireRecordedGrants(readHistory, binding.silo, claims, resourceType, scope.scopeId,
          fresh, selected.requesterGroup);
        contextDigest = await currentAuthority(store, binding, claims.requester,
          claims.assistant, claims.conversation, resourceType, scope.scopeId, fresh,
          activity.conversation, undefined, applied, readHistory, permissions);
      }
    }
    await fresh();
    return { scope, contextDigest, contextPosition: fresh.head, canRemember, policy };
  }
}

function preparePolicyHistory(store: EventStore, silo: string,
  parsed: ReturnType<typeof parseMemoryRequest>, deadline: number) {
  // Catch up before the short check. Keep Remember's one checked policy read inside it.
  if (parsed.input?.operation === 'remember') {
    return;
  }
  return prepareCatalogueHistory(store, silo, 'memory', deadline);
}

function memoryAccessStart(parsed: ReturnType<typeof parseMemoryRequest>,
  permissions: AuthorityPermissions | undefined): number | InitialMemoryReadStart | RememberWriteStart {
  const started = performance.now();
  if (parsed.input?.operation === 'remember') {
    return { kind: 'remember_write', started };
  }
  if (!permissions || (parsed.input && parsed.input.operation !== 'recall')) {
    return started;
  }
  return { kind: 'initial_memory_read', started };
}

function memoryPolicyReader(store: EventStore, silo: string,
  parsed: ReturnType<typeof parseMemoryRequest>) {
  let rememberPolicy: Awaited<ReturnType<typeof memoryToolPolicy>> | undefined;
  async function read(deadline: number) {
    if (rememberPolicy) {
      if (!isToolPolicyAvailable(rememberPolicy.policy)) {
        throw new Error('MCP context unavailable');
      }
      return rememberPolicy;
    }
    const policy = await memoryToolPolicy(store, silo, parsed, deadline);
    if (parsed.input?.operation === 'remember') {
      // Reuse this checked policy only while the original access positions remain valid.
      // Keep checking its expiry and all later policy changes on every confirmation.
      rememberPolicy = policy;
    }
    return policy;
  }
  return read;
}

function memoryHistoryReader(store: EventStore, silo: string, operation: MemoryContext['operation'] | undefined) {
  type Authority = Awaited<ReturnType<typeof decisionAuthorityFence>>;
  type HistoryReader = ReturnType<typeof authorityHistoryReader>;
  const readers = new WeakMap<Authority, HistoryReader>();
  function savedHistory(subject: string, head: number, deadline: number) {
    return memoryHistoryAt(store, silo, subject, head, deadline);
  }
  function historyForCheck(authority: Authority,
    fresh: Awaited<ReturnType<typeof authorityFence>>) {
    if (operation !== 'remember') {
      return authorityHistoryReader(store, fresh, savedHistory);
    }
    let reader = readers.get(authority);
    if (!reader) {
      reader = authorityHistoryReader(store, fresh, savedHistory);
      readers.set(authority, reader);
    }
    return reader;
  }
  return historyForCheck;
}

async function confirmReadOnlyMemoryAccess(
  activity: Awaited<ReturnType<typeof prepareMemoryActivity>>,
  permissions: AuthorityPermissions | undefined,
  authority: Awaited<ReturnType<typeof decisionAuthorityFence>>,
  deadline: number,
) {
  if (!permissions) {
    await confirmDecisionAccess(activity, authority, false);
    return;
  }
  const checkedPermissions = permissions;
  async function confirmAccess() {
    // Check every saved access position instead of preparing the same grants again.
    await checkedPermissions.confirm();
    if (performance.now() >= deadline) {
      throw new Error('Authority snapshot expired');
    }
    return false;
  }
  const snapshot = { include: checkedPermissions.include, head: authority.head, deadline };
  const fresh = Object.assign(confirmAccess, snapshot);
  await confirmDecisionAccess(activity, fresh, false);
}

async function selectedMemoryScope(store: EventStore, binding: Binding, claims: ThreadIdentity,
  selectedScopeId: string | undefined,
  fresh: Awaited<ReturnType<typeof authorityFence>>,
  readHistory: ReturnType<typeof authorityHistoryReader>,
  applied?: (eventId: string) => Promise<boolean>) {
  const subject = `assistant-${claims.assistant}`;
  fresh.include(subject);
  let assistant: z.infer<typeof assistantCreatedDataSchema> | undefined;
  const rows = await readHistory(subject);
  for (const row of rows) {
    if (row.sequence > fresh.head) {
      break;
    }
    if (row.event.silo === binding.silo && row.event.type === 'assistant.created') {
      assistant = assistantCreatedDataSchema.parse(row.event.data);
      break;
    }
  }
  if (!assistant || assistant.assistantId !== claims.assistant) {
    throw new Error('Memory assistant refused');
  }
  const candidates: Pick<MemoryIdentity, 'scopeKind' | 'ownerId'>[] = [
    { scopeKind: 'person', ownerId: claims.requester },
    { scopeKind: 'assistant_notes', ownerId: claims.assistant },
  ];
  let requesterGroup: string | undefined;
  if (assistant.kind === 'team') {
    requesterGroup = assistant.ownerId;
    fresh.include(`team-${assistant.ownerId}`);
    await groupMembership(store, binding.silo, claims.requester, assistant.ownerId,
      binding, fresh.deadline, applied);
    const groupScope = { scopeKind: 'group' as const, ownerId: assistant.ownerId };
    candidates.push(groupScope);
  } else if (assistant.ownerId !== claims.requester) {
    throw new Error('Memory assistant audience refused');
  }
  // Derive choices from the bound assistant. Other memberships cannot add scopes.
  for (const candidate of candidates) {
    const scopeId = memoryScopeId(binding.silo, candidate.scopeKind, candidate.ownerId);
    if (selectedScopeId === undefined || selectedScopeId === scopeId) {
      const scope = { ...candidate, scopeId };
      return { scope, requesterGroup };
    }
  }
  throw new Error('Memory scope refused');
}

const savedGrant = grantRevokedDataSchema.pick({
  resourceType: true, resourceId: true, granteeKind: true, granteeId: true,
}).strip();
const grantees = grantGivenDataSchema.shape.granteeKind.enum;

/** Require the saved grants at the captured position even if the permission service still allows access. */
async function requireRecordedGrants(readHistory: ReturnType<typeof authorityHistoryReader>, silo: string,
  claims: ThreadIdentity, resourceType: string, resourceId: string,
  fresh: Awaited<ReturnType<typeof authorityFence>>, requesterGroup?: string) {
  const subject = grantStream(resourceType, resourceId);
  fresh.include(subject);
  let memberAllowed = false;
  let assistantAllowed = false;
  let groupAllowed = false;
  // Require saved grants too. Leftover permissions cannot select memory on their own.
  const rows = await readHistory(subject);
  for (const row of rows) {
    if (row.sequence > fresh.head) {
      break;
    }
    const event = row.event;
    const saved = readEventFields(event, savedGrant);
    if (!saved.success || !isResourceGrant(event, saved.data, silo, resourceType, resourceId))
      continue;
    const fields = saved.data;
    const allowed = event.type === 'grant.given';
    // A missing kind on an old revocation applies to every identity with this id.
    const legacyRevocation = !allowed && fields.granteeKind === undefined;
    if (matchesGrantee(fields, claims.requester, grantees.member, legacyRevocation))
      memberAllowed = allowed;
    if (matchesGrantee(fields, claims.assistant, grantees.assistant, legacyRevocation))
      assistantAllowed = allowed;
    // Accept the owner's group only after checking this requester's current membership.
    if (matchesGrantee(fields, requesterGroup, grantees.team, legacyRevocation))
      groupAllowed = allowed;
  }
  if ((!memberAllowed && !groupAllowed) || !assistantAllowed) {
    throw new AuthorityRefused('Recorded memory grant refused');
  }
}

/** A missing requester group cannot match a grant, even on an old revocation. */
function matchesGrantee(fields: z.infer<typeof savedGrant>, id: string | undefined,
  kind: keyof typeof grantees, legacyRevocation: boolean)
{
  if (!id || fields.granteeId !== id)
    return false;
  return fields.granteeKind === kind || legacyRevocation;
}

/** Ignore events from a different installation or resource before applying the grant. */
function isResourceGrant(event: StoredEvent['event'], fields: z.infer<typeof savedGrant>,
  silo: string, resourceType: string, resourceId: string)
{
  if (event.silo !== silo || fields.resourceType !== resourceType || fields.resourceId !== resourceId)
    return false;
  return event.type === 'grant.given' || event.type === 'grant.revoked';
}

function discoveryAllowsRemember(parsed: ReturnType<typeof parseMemoryRequest>,
  policy: Awaited<ReturnType<typeof memoryToolPolicy>>) {
  if (parsed.input) {
    return false;
  }
  // Read both modes from the checked catalogue instead of replaying its history.
  return policy.policy.tools.some(allowsRemember);
}

function allowsRemember(tool: Awaited<ReturnType<typeof mcpPolicy>>['policy']['tools'][number]) {
  return tool.name === 'remember' && toolDecision(tool).outcome === 'allow';
}

async function memoryToolPolicy(store: EventStore, silo: string,
  parsed: ReturnType<typeof parseMemoryRequest>, deadline: number) {
  // Check recall for discovery. Check each write's own policy before signing its pass.
  const toolName = parsed.input?.operation ?? 'recall';
  const request = { jsonrpc: '2.0', id: parsed.request.id, method: 'tools/call', params: {
    name: toolName, arguments: parsed.input ?? {}, _meta: parsed.request.params._meta } };
  const call = parseMcpCall(JSON.stringify(request));
  const headers: IncomingHttpHeaders = { ...parsed.headers,
    'mcp-method': 'tools/call', 'mcp-name': toolName };
  if (toolName === 'correct' || toolName === 'forget') {
    // Report Ask as a configuration refusal even when the caller offered Allow.
    delete headers['x-opencrane-tool-mode'];
  }
  function readPolicy() {
    return mcpPolicy(store, silo, 'memory', 'server', call, headers, deadline);
  }
  return measureMemoryStep('policy_history', readPolicy);
}

/** Bind the request to one live turn in the signed computer session. */
export type ThreadIdentity = Pick<MemoryContext, 'silo' | 'requester' | 'assistant' | 'computer' |
  'generation' | 'conversation' | 'turn' | 'thread'>;
export async function prepareMemoryActivity(store: EventStore, binding: Binding, claims: ThreadIdentity,
  parsed: ReturnType<typeof parseMemoryRequest>, deadline: number | ActivityReadOptions) {
  if (claims.silo !== binding.silo || claims.thread !== parsed.request.params._meta.threadId) {
    throw new Error('Memory thread refused');
  }
  const metadataThread = parsed.request.params._meta['x-codex-turn-metadata']?.['thread_id'];
  if (metadataThread !== undefined && metadataThread !== claims.thread) {
    throw new Error('Memory thread refused');
  }
  const activity = await decisionActivity(store, binding.silo, claims.assistant,
    claims.conversation, claims.turn, deadline);
  const start = requireLiveComputer(activity, claims);
  const recorded = z.object({ requesterId: identifier, conversationId: identifier,
    threadId: identifier, executionMode: z.string().optional() }).parse(start.event.data);
  if (recorded.requesterId !== claims.requester || recorded.conversationId !== claims.conversation ||
      recorded.threadId !== claims.thread) throw new Error('Memory turn refused');
  // Refuse legacy starts without an explicit restricted mode. Creation defaults grant nothing here.
  const executionMode = savedExecutionModeSchema.parse(recorded.executionMode);
  const configuration = sessionConfiguration({ conversation: {},
    requestedMode: executionMode ?? 'memory_free',
    memoryEnabled: true });
  if (configuration.executionMode !== 'restricted') {
    throw new Error('Memory execution mode refused');
  }
  function ended(row: (typeof activity.conversation)[number]) {
    return row.event.type === 'conversation.closed' || closesDecisionTurn(row.event, claims.turn);
  }
  if (activity.conversation.some(ended)) throw new Error('Memory turn ended');
  return activity;
}

function requireLiveComputer(activity: Awaited<ReturnType<typeof decisionActivity>>,
  claims: ThreadIdentity) {
  if (activity.computer.control) throw new Error('Computer control is pending');
  const lifecycle = z.object({ computerId: identifier, generation: z.int() })
    .parse(activity.computer.lifecycle?.event.data);
  const start = activity.computer.firstStart;
  if (activity.computer.lifecycle?.event.type !== 'computer.ready' ||
      lifecycle.computerId !== claims.computer || lifecycle.generation !== claims.generation ||
      !start || start.event.source !== 'opencrane-server' || activity.computer.firstClose) {
    throw new Error('Memory turn ended');
  }
  return start;
}

export async function prepareMemoryContext(store: EventStore, binding: Binding,
  claims: ThreadIdentity, raw: string, headers: IncomingHttpHeaders, deadline: number,
  requestId: string, includeDispatch?: (...subjects: string[]) => void,
  prepared?: PreparedMemoryReads) {
  const parsed = parseMemoryRequest(raw, headers);
  const rights = await memoryRights(store, binding, claims, parsed, deadline,
    includeDispatch, prepared);
  const operation = parsed.input ? parsed.input.operation : parsed.request.method;
  const scopes = parsed.input ? [parsed.input.scopeId] : [];
  const callId = parsed.request.params._meta.callId;
  const payload = { ...claims, operation, scopes, contentAccess: 'private',
    bodyDigest: parsed.bodyDigest, callId, requestId, contextPosition: rights.contextPosition };
  return { payload, policy: rights.policy, contextDigest: rights.contextDigest, callId };
}

/** Bind the signed request to the actual dispatch and its original expiry. */
export function prepareMemorySend(payload: Awaited<ReturnType<typeof prepareMemoryContext>>['payload'] &
    { preparationId?: string; inputGeneration?: string },
  sign: (claims: typeof payload & { dispatch: MemoryDispatch }, expiresAt: number) => Promise<string>)
{
  function signContext(dispatch: MemoryDispatch, expiresAt: number) {
    const claims = { ...payload, dispatch };
    return sign(claims, expiresAt);
  }
  const operation = payload.operation;
  const method = operation === 'server/discover' || operation === 'tools/list'
    ? operation : 'tools/call';
  return { method, sign: signContext };
}

export async function loadedMemoryRights(store: EventStore, binding: Binding,
  claims: ThreadIdentity, scopeId: string, fresh: Awaited<ReturnType<typeof authorityFence>>,
  conversation: StoredEvent[], applied: (eventId: string) => Promise<boolean>,
  permissions?: AuthorityPermissions) {
  // Share immutable history across the two resources within this access check only.
  function savedHistory(subject: string, head: number, deadline: number) {
    return memoryHistoryAt(store, binding.silo, subject, head, deadline);
  }
  const readHistory = authorityHistoryReader(store, fresh, savedHistory);
  await currentAuthority(store, binding, claims.requester, claims.assistant,
    claims.conversation, 'mcp_server', 'memory', fresh, conversation, undefined,
    applied, readHistory, permissions);
  const selected = await selectedMemoryScope(store, binding, claims, scopeId, fresh,
    readHistory, applied);
  await requireRecordedGrants(readHistory, binding.silo, claims, 'mcp_server', 'memory', fresh);
  await currentAuthority(store, binding, claims.requester, claims.assistant,
    claims.conversation, 'memory_read', scopeId, fresh, conversation, undefined,
    applied, readHistory, permissions);
  await requireRecordedGrants(readHistory, binding.silo, claims, 'memory_read', scopeId,
    fresh, selected.requesterGroup);
}
