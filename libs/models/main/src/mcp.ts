/** @file Match the tool request and current turn to the silo's saved tool policy. */
import { jsonRpcVersion, requestIdSchema } from '@opencrane/tools-remote/request';
import { effectiveToolMode } from '@opencrane/events';
import { recordIdSchema } from '@opencrane/events/ids';
import { isToolPolicyAvailable } from '@opencrane/projections';
import { gatewayAdmission } from './admission/gateway-admission.ts';
import type { GatewayAcknowledgement } from '@opencrane/events';
import { z } from 'zod';
import type { IncomingHttpHeaders } from 'node:http';
import type { EventStore, StoredEvent } from '@opencrane/event-store';
import { isToolCallText } from '@opencrane/events/tool-call';
import { memoryWrittenDataSchema } from '@opencrane/events/memory';
import { memoryTextSchema } from '@opencrane/events/memory-text';
import { mcpServerDiscoveredDataSchema } from '@opencrane/events-tools-catalogue';
import { history } from '@opencrane/event-store';
import { losslessJson } from '@opencrane/events/lossless-json';
import { JsonKind, type JsonValue } from '@opencrane/events/lossless-json.types';
import { memoryHistory } from '@opencrane/memory/access-history';
import { readCatalogueState } from './catalogue-authority.ts';
import { toolPolicyFromRows } from './tool-policy.ts';
import type { PersonalToolContext } from './personal-account.ts';

const version = '2026-07-28';
const boundedText = z.string().max(200);
const clientInfoSchema = z.object({
  name: boundedText, version: boundedText, title: boundedText.optional(),
}).strict();
function boundedMetadataEntries(value: Record<string, unknown>) {
  return Object.keys(value).length <= 32;
}
function boundedCapabilities(value: Record<string, unknown>) {
  return boundedMetadataEntries(value) && JSON.stringify(value).length <= 16_384;
}
const metadataSchema = z.object({
  'io.modelcontextprotocol/protocolVersion': z.literal(version),
  'io.modelcontextprotocol/clientCapabilities':
    z.record(z.string(), z.unknown()).refine(boundedCapabilities),
  'io.modelcontextprotocol/clientInfo': clientInfoSchema.optional(),
  threadId: boundedText.min(1),
  callId: z.string().refine(isToolCallText),
  sessionId: boundedText.min(1).optional(),
  windowId: z.string().min(1).max(402).optional(),
  itemId: boundedText.min(1).optional(),
  progressToken: z.union([z.int(), boundedText]).optional(),
  'x-codex-turn-metadata': z.record(z.string().max(200),
    z.union([z.string().max(2000), z.number(), z.boolean()])).refine(boundedMetadataEntries).optional(),
}).strict();
const callSchema = z.object({
  jsonrpc: z.literal(jsonRpcVersion),
  id: requestIdSchema,
  method: z.literal('tools/call'),
  params: z.object({
    name: boundedText.min(1),
    arguments: z.record(z.string(), z.unknown()),
    _meta: metadataSchema,
  }).strict(),
}).strict();
export async function mcpPolicy(store: EventStore, silo: string, server: string,
  connection: string, parsed: ReturnType<typeof parseMcpCall>,
  headers: IncomingHttpHeaders, deadline = Infinity,
  acknowledged?: () => GatewayAcknowledgement | null,
  personal?: PersonalToolContext) {
  const { call, args } = parsed;
  if (headers['mcp-protocol-version'] !== version ||
      headers['mcp-method'] !== call.method || headers['mcp-name'] !== call.params.name) {
    throw new Error('MCP protocol refused');
  }
  // Use the same saved facts for policy and review details.
  const evidence = await readPolicyEvidence(store, silo, server, deadline);
  const rows = evidence.rows;
  const savedPolicy = evidence.policy;
  const gatewayBinding = await gatewayAdmission(store, silo, server, connection, rows,
    savedPolicy, headers, deadline, acknowledged);
  const policy = { ...savedPolicy, published: savedPolicy.published || gatewayBinding !== undefined };
  const personalAvailable = matchesPersonalPolicy(policy, personal, server, connection);
  if (!isToolPolicyAvailable(policy) || policy.connectionId !== connection ||
      (policy.accountMode !== 'none' && !personalAvailable)) {
    throw new Error('MCP context unavailable');
  }
  function hasRequestedName(tool: (typeof policy.tools)[number]) {
    return tool.name === call.params.name;
  }
  const tool = policy.tools.find(hasRequestedName);
  let decision = toolDecision(tool);
  const offeredMode = headers['x-opencrane-tool-mode'];
  requireOfferedMode(offeredMode);
  // Refuse changed Allow tools before creating an approval nobody can answer yet.
  if (offeredMode === 'allow' && decision.outcome === 'ask') {
    decision = { outcome: 'deny', reason: 'policy_block' };
  }
  const review = reviewMetadata(rows, call.params.name, policy.catalogue);
  const expectedApproval = expectedApprovalId(headers);
  return { ...decision, ...(gatewayBinding ? { gatewayBinding } : {}),
    ...(personalAvailable ? { personal } : {}),
    waitLimited: offeredMode === 'ask', expectedApproval,
    policy, revision: tool?.revision, name: call.params.name, args, ...review };
}

async function readPolicyEvidence(store: EventStore, silo: string, server: string,
  deadline: number) {
  if (server === 'memory') {
    return readMemoryPolicyEvidence(store, silo, deadline);
  }
  const rows = await history(store, `mcp-${server}`, silo, deadline);
  const policy = toolPolicyFromRows(rows);
  return { rows, policy };
}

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

function matchesPersonalPolicy(policy: ReturnType<typeof toolPolicyFromRows>,
  personal: PersonalToolContext | undefined, server: string, connection: string) {
  if (policy.accountMode !== 'personal' || !personal) return false;
  return personal.serverId === server && personal.connectionId === connection &&
    personal.policyRevision === policy.policyRevision && personal.requesterId.length > 0;
}
export function toolDecision(
  tool: ReturnType<typeof toolPolicyFromRows>['tools'][number] | undefined,
  personalMode?: 'allow' | 'ask' | 'block' | null,
) {
  const adminMode = tool?.reviewed ? tool.mode : 'block';
  const mode = effectiveToolMode(adminMode, personalMode);
  if (mode === 'block') {
    return { outcome: 'deny', reason: 'policy_block' } as const;
  }
  if (tool?.costCents !== 0) {
    return { outcome: 'deny', reason: 'unknown_cost' } as const;
  }
  if (mode === 'ask') {
    return { outcome: 'ask', reason: 'approval_required' } as const;
  }
  return { outcome: 'allow', reason: 'policy_allow' } as const;
}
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

function plain(node: JsonValue): z.core.util.JSONType {
  if (node.kind === JsonKind.Number) {
    return Number(node.canonical);
  }
  if (node.value instanceof Map) {
    const entries = [...node.value];
    const values = entries.map(plainEntry);
    return Object.fromEntries(values);
  }
  if (Array.isArray(node.value)) {
    return node.value.map(plain);
  }
  return node.value;
}

function plainEntry([name, node]: [string, JsonValue]): [string, z.core.util.JSONType] {
  return [name, plain(node)];
}

export function parseMcpCall(body: string) {
  const parsed = losslessJson(body);
  if (!(parsed.value instanceof Map) || parsed.value.get('jsonrpc')?.kind !== JsonKind.String) {
    throw new Error('JSON-RPC object required');
  }
  // Convert numbers for schema checks while keeping argument number text for approval binding.
  const call = callSchema.parse(plain(parsed));
  const params = parsed.value.get('params');
  const args = params?.value instanceof Map ? params.value.get('arguments') : undefined;
  if (!(params?.value instanceof Map) || params.value.get('name')?.kind !== JsonKind.String) {
    throw new Error('Tool name must be a string');
  }
  if (!args || !(args.value instanceof Map)) {
    throw new Error('Object arguments required');
  }
  return { call, args };
}

const memoryDiscovery = callSchema.extend({
  method: z.enum(['server/discover', 'tools/list']),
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

export function parseMemoryRequest(raw: string, headers: IncomingHttpHeaders) {
  if (Buffer.byteLength(raw) > 16384 || headers['mcp-session-id'] !== undefined) {
    throw new Error('Memory request refused');
  }
  const parsed = losslessJson(raw);
  const discovery = memoryDiscovery.safeParse(plain(parsed));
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
  const name = request.method === 'tools/call' ? request.params.name : '';
  if (headers['mcp-protocol-version'] !== version ||
      headers['mcp-method'] !== request.method || (headers['mcp-name'] ?? '') !== name) {
    throw new Error('Memory protocol refused');
  }
  return { request, input, bodyDigest: parsed.digest, headers };
}

function requireOfferedMode(mode: IncomingHttpHeaders['x-opencrane-tool-mode']) {
  if (mode !== undefined && mode !== '' && mode !== 'allow' && mode !== 'ask') {
    throw new Error('MCP turn mode refused');
  }
}
function expectedApprovalId(headers: IncomingHttpHeaders) {
  const value = headers['x-opencrane-approval-id'];
  if (value === undefined || value === '') return undefined;
  if (typeof value !== 'string' || !/^[a-f0-9]{64}$/u.test(value)) {
    throw new Error('MCP approval id refused');
  }
  return value;
}

export function requireMcpThread(call: ReturnType<typeof parseMcpCall>['call'], thread: string) {
  // Check both request thread references against the signed turn before reading tool policy.
  const metadata = call.params._meta;
  const metadataThread = metadata['x-codex-turn-metadata']?.['thread_id'];
  if (metadata.threadId !== thread) {
    throw new Error('MCP thread refused');
  }
  if (metadataThread !== undefined && metadataThread !== thread) {
    throw new Error('MCP metadata thread refused');
  }
}
