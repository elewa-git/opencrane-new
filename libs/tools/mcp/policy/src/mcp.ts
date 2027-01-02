/** @file Match the tool request and current turn to the silo's saved tool policy. */
import { approvalRequired, DecisionOutcome } from '@opencrane/events-decisions';
import {
  callSchema, decodedJson, metadataSchema, parseMcpCall, toolCallMethod,
} from '@opencrane/protocol-tools-requests/call';
import { InventoryMethod } from '@opencrane/protocol-tools-requests/inventory';
import { inventoryToolName, toolProtocolVersion } from '@opencrane/protocol-tools-requests/request';
import { effectiveToolMode } from '@opencrane/events-tools-permissions';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { isToolPolicyAvailable } from '@opencrane/projections-tools-policy';
import { gatewayAdmission } from '@opencrane/tools-gateway-publication/admission';
import type { GatewayAcknowledgement } from '@opencrane/events-tools-gateway/types';
import { z } from 'zod';
import type { IncomingHttpHeaders } from 'node:http';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { memoryWrittenDataSchema } from '@opencrane/events-memory-records';
import { memoryTextSchema } from '@opencrane/events-memory-text';
import { mcpServerDiscoveredDataSchema } from '@opencrane/events-tools-catalogue';
import { ToolAccountMode } from '@opencrane/events-tools-catalogue/modes';
import { history } from '@opencrane/event-store/event-history';
import { losslessJson } from '@opencrane/events-json';
import { JsonKind } from '@opencrane/events-json/types';
import {
  MemoryTool, memoryPolicyConnectionId, memoryPolicyServerId,
} from '@opencrane/events-memory-recall/server';
import { memoryHistory } from '@opencrane/memory/access-history';
import { readCatalogueState } from '@opencrane/tools-catalogue-authority';
import { toolPolicyFromRows } from '@opencrane/tools-review/choices';
import type { PersonalToolContext } from '@opencrane/tools-credentials-selection/types';

const blockedByPolicy = 'policy_block';

interface CheckedTool
{
  server: string;
  connection: string;
  name: string;
  args: ReturnType<typeof parseMcpCall>['args'];
  headers: IncomingHttpHeaders;
  acknowledged?: (() => GatewayAcknowledgement | null) | undefined;
  personal?: PersonalToolContext | undefined;
}

/** Match the signed turn to the saved tool policy and refuse an unavailable account or tool. */
export async function mcpPolicy(store: EventStore, silo: string, server: string,
  connection: string, parsed: ReturnType<typeof parseMcpCall>,
  headers: IncomingHttpHeaders, deadline = Infinity,
  acknowledged?: () => GatewayAcknowledgement | null,
  personal?: PersonalToolContext) {
  const { call, args } = parsed;
  if (headers['mcp-protocol-version'] !== toolProtocolVersion ||
      headers['mcp-method'] !== call.method || headers['mcp-name'] !== call.params.name) {
    throw new Error('MCP protocol refused');
  }
  const tool = { server, connection, name: call.params.name, args, headers, acknowledged, personal };
  return savedToolPolicy(store, silo, tool, deadline);
}

/** Reuse the reviewed catalogue and grant checks after validating the request at its boundary. */
async function savedToolPolicy(store: EventStore, silo: string, selected: CheckedTool, deadline: number)
{
  const { server, connection, name, args, headers, acknowledged, personal } = selected;
  // Use the same saved facts for policy and review details.
  const evidence = await readPolicyEvidence(store, silo, server, deadline);
  const rows = evidence.rows;
  const savedPolicy = evidence.policy;
  const gatewayBinding = await gatewayAdmission(store, silo, server, connection, rows,
    savedPolicy, headers, deadline, acknowledged);
  const policy = { ...savedPolicy, published: savedPolicy.published || gatewayBinding !== undefined };
  const personalAvailable = matchesPersonalPolicy(policy, personal, server, connection);
  if (!isToolPolicyAvailable(policy) || policy.connectionId !== connection ||
      (policy.accountMode !== ToolAccountMode.None && !personalAvailable)) {
    throw new Error('MCP context unavailable');
  }
  /** Read only the reviewed settings for the requested tool. */
  function hasRequestedName(tool: (typeof policy.tools)[number])
  {
    return tool.name === name;
  }
  const tool = policy.tools.find(hasRequestedName);
  let decision = toolDecision(tool);
  const offeredMode = headers['x-opencrane-tool-mode'];
  requireOfferedMode(offeredMode);
  // Refuse changed Allow tools before creating an approval nobody can answer yet.
  if (offeredMode === DecisionOutcome.Allow && decision.outcome === DecisionOutcome.Ask) {
    decision = { outcome: DecisionOutcome.Deny, reason: blockedByPolicy };
  }
  const review = reviewMetadata(rows, name, policy.catalogue);
  const expectedApproval = expectedApprovalId(headers);
  return { ...decision, ...(gatewayBinding ? { gatewayBinding } : {}),
    ...(personalAvailable ? { personal } : {}),
    waitLimited: offeredMode === DecisionOutcome.Ask, expectedApproval,
    policy, revision: tool?.revision, name, args, ...review };
}

/** Read the server's policy with the events that support it. */
async function readPolicyEvidence(store: EventStore, silo: string, server: string,
  deadline: number) {
  if (server === 'memory') {
    return readMemoryPolicyEvidence(store, silo, deadline);
  }
  const rows = await history(store, `mcp-${server}`, silo, deadline);
  const policy = toolPolicyFromRows(rows);
  return { rows, policy };
}

/** Read Memory's policy from its shorter saved history. */
async function readMemoryPolicyEvidence(store: EventStore, silo: string, deadline: number) {
  const state = await readCatalogueState(store, silo, 'memory', deadline);
  if (state.policy.publication === undefined) {
    const rows: StoredEvent[] = [];
    if (state.registration) {
      rows.push(state.registration);
    }
    return { rows, policy: state.policy };
  }
  // Keep every saved publication record for the gateway's managed binding checks.
  const rows = await memoryHistory(store, 'mcp-memory', silo, deadline);
  const policy = toolPolicyFromRows(rows);
  return { rows, policy };
}

/** Check that the personal connection is the one this policy was reviewed for. */
function matchesPersonalPolicy(policy: ReturnType<typeof toolPolicyFromRows>,
  personal: PersonalToolContext | undefined, server: string, connection: string) {
  if (policy.accountMode !== 'personal' || !personal) return false;
  return personal.serverId === server && personal.connectionId === connection &&
    personal.policyRevision === policy.policyRevision && personal.requesterId.length > 0;
}

/** Combine the reviewed tool policy and the member's choice, refusing any unpriced or paid call. */
export function toolDecision(
  tool: ReturnType<typeof toolPolicyFromRows>['tools'][number] | undefined,
  personalMode?: 'allow' | 'ask' | 'block' | null,
) {
  const adminMode = tool?.reviewed ? tool.mode : 'block';
  const mode = effectiveToolMode(adminMode, personalMode);
  if (mode === 'block') {
    return { outcome: 'deny', reason: blockedByPolicy } as const;
  }
  if (tool?.costCents !== 0) {
    return { outcome: 'deny', reason: 'unknown_cost' } as const;
  }
  if (mode === 'ask') {
    return { outcome: DecisionOutcome.Ask, reason: approvalRequired } as const;
  }
  return { outcome: 'allow', reason: 'policy_allow' } as const;
}
/** Gather the reviewed details shown to the person who approves the call. */
function reviewMetadata(rows: StoredEvent[], name: string,
  catalogue: ReturnType<typeof mcpServerDiscoveredDataSchema.parse> | null) {
  const discovery = mcpServerDiscoveredDataSchema.parse(catalogue);
  const review = discovery.tools?.find(t => t.name === name)?.review;
  const registered = rows.find(r => r.event.type === 'mcp.server_registered');
  const { kind, locator } = z.object({ kind: z.enum(['remote', 'hosted']), locator: z.string() }).parse(registered?.event.data);
  let destination = `Hosted: ${locator}`;
  if (kind === 'remote') {
    destination = new URL(locator).origin;
  }
  return { schemaDigest: discovery.schemaDigest, review, destination, serverKind: kind,
    ...(kind === 'remote' ? { locator } : {}) };
}

const memoryDiscovery = callSchema.extend({
  method: z.enum(InventoryMethod),
  params: z.strictObject({ _meta: metadataSchema }),
});
const recallInput = z.strictObject({ scopeId: z.string().regex(/^[a-f0-9]{64}$/u),
  query: z.string().default(''), cursor: z.string().max(2000).optional(),
  limit: z.int().min(1).max(20).default(20) });

const rememberInput = memoryWrittenDataSchema.pick({ kind: true, pinned: true,
  expiresAt: true, sources: true, dependsOn: true }).extend({
  scopeId: z.string().regex(/^[a-f0-9]{64}$/u), commandId: recordIdSchema,
  text: memoryTextSchema, recallProof: z.string().min(1).max(10000) }).strict();

const targetFields = rememberInput.pick({ scopeId: true, commandId: true, recallProof: true });
const forgetInput = targetFields.extend({ memoryId: recordIdSchema,
    expectedRevision: z.int().positive() });
const correctFields = rememberInput.pick({ text: true, kind: true, pinned: true,
  expiresAt: true, dependsOn: true });
const correctInput = forgetInput.extend(correctFields.shape);

/** Check a Memory operation or discovery request and bind the original body to its digest. */
export function parseMemoryRequest(raw: string, headers: IncomingHttpHeaders) {
  if (Buffer.byteLength(raw) > 16384 || headers['mcp-session-id'] !== undefined) {
    throw new Error('Memory request refused');
  }
  const parsed = losslessJson(raw);
  const discovery = memoryDiscovery.safeParse(decodedJson(parsed));
  let request;
  let input;
  if (discovery.success) {
    request = discovery.data;
  } else {
    request = parseMcpCall(raw).call;
    if (request.params.name === 'recall') {
      input = { operation: 'recall' as const, ...recallInput.parse(request.params.arguments) };
    } else if (request.params.name === 'remember') {
      input = { operation: 'remember' as const, ...rememberInput.parse(request.params.arguments) };
    } else if (request.params.name === 'forget') {
      input = { operation: 'forget' as const, ...forgetInput.parse(request.params.arguments) };
    } else if (request.params.name === 'correct') {
      input = { operation: 'correct' as const, ...correctInput.parse(request.params.arguments) };
    } else {
      throw new Error('Memory tool refused');
    }
  }
  const name = request.method === toolCallMethod ? request.params.name : inventoryToolName;
  const suppliedName = headers['mcp-name'] ?? inventoryToolName;
  if (headers['mcp-protocol-version'] !== toolProtocolVersion ||
      headers['mcp-method'] !== request.method || suppliedName !== name) {
    throw new Error('Memory protocol refused');
  }
  return { request, input, bodyDigest: parsed.digest, headers };
}

type ReadScope = Pick<z.infer<typeof recallInput>, 'scopeId'>;

/**
 * Describe a local read for the initial turn or its preview. Omit the scope to
 * check discovery only. Validate identifiers just as for a received Recall.
 */
export function memoryReadPermission(thread: string, scope?: ReadScope)
{
  const threadId = metadataSchema.shape.threadId.parse(thread);
  if (scope === undefined)
    return { threadId, input: undefined };

  const selected = { scopeId: scope.scopeId };
  const parameters = recallInput.parse(selected);
  const input = { operation: MemoryTool.Recall, ...parameters };
  return { threadId, input };
}

type MemoryPermission = ReturnType<typeof parseMemoryRequest> | ReturnType<typeof memoryReadPermission>;

/** Preserve the exact argument representation used by existing tool approvals. */
function memoryArguments(input: MemoryPermission['input'])
{
  const normalised = JSON.stringify(input ?? {});
  const { kind, value, canonical } = losslessJson(normalised);
  if (kind !== JsonKind.Object)
    throw new Error('Object arguments required');
  return { kind, value, canonical };
}

/** Look up a Memory permission locally. Discovery uses Recall without selecting any facts. */
export function savedMemoryPolicy(
  store: EventStore, silo: string, permission: MemoryPermission, deadline: number,
)
{
  const name = permission.input?.operation ?? MemoryTool.Recall;
  const source = 'headers' in permission ? permission.headers : {
    'mcp-protocol-version': toolProtocolVersion,
  };
  if (source['mcp-protocol-version'] !== toolProtocolVersion)
    throw new Error('MCP protocol refused');
  const headers: IncomingHttpHeaders = {
    ...source,
    'mcp-method': toolCallMethod,
    'mcp-name': name,
  };
  // Correct and Forget must still report Ask when the caller offered Allow.
  if (name === MemoryTool.Correct || name === MemoryTool.Forget)
    delete headers['x-opencrane-tool-mode'];
  const selected = {
    server: memoryPolicyServerId,
    connection: memoryPolicyConnectionId,
    name,
    args: memoryArguments(permission.input),
    headers,
  };
  return savedToolPolicy(store, silo, selected, deadline);
}

/** Refuse turn headers that offer a tool in a mode the gateway cannot honour. */
function requireOfferedMode(mode: IncomingHttpHeaders['x-opencrane-tool-mode']) {
  if (mode !== undefined && mode !== '' && mode !== 'allow' && mode !== 'ask') {
    throw new Error('MCP turn mode refused');
  }
}
/** Read the approval id from the request, refusing one that is malformed. */
function expectedApprovalId(headers: IncomingHttpHeaders) {
  const value = headers['x-opencrane-approval-id'];
  if (value === undefined || value === '') return undefined;
  if (typeof value !== 'string' || !/^[a-f0-9]{64}$/u.test(value)) {
    throw new Error('MCP approval id refused');
  }
  return value;
}
