/** @file Match the tool request and current turn to the silo's saved tool policy. */
import { approvalRequired, DecisionOutcome } from '@opencrane/events-decisions';
import {
  callSchema, decodedJson, metadataSchema, parseMcpCall, toolCallMethod,
} from '@opencrane/protocol-tools-requests/call';
import { toolProtocolVersion } from '@opencrane/protocol-tools-requests/request';
import { effectiveToolMode } from '@opencrane/events-tools-permissions';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { isToolPolicyAvailable } from '@opencrane/projections/tool-policy';
import { gatewayAdmission } from './admission/gateway-admission.ts';
import type { GatewayAcknowledgement } from '@opencrane/events-tools-gateway/types';
import { z } from 'zod';
import type { IncomingHttpHeaders } from 'node:http';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { memoryWrittenDataSchema } from '@opencrane/events/memory';
import { memoryTextSchema } from '@opencrane/events-memory-text';
import { mcpServerDiscoveredDataSchema } from '@opencrane/events-tools-catalogue';
import { history } from '@opencrane/event-store/event-history';
import { losslessJson } from '@opencrane/events-json';
import { memoryHistory } from '@opencrane/memory/access-history';
import { readCatalogueState } from './catalogue-authority.ts';
import { toolPolicyFromRows } from './tool-policy.ts';
import type { PersonalToolContext } from './personal-account.ts';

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

/** Combine the reviewed tool policy and the member's choice, refusing any unpriced or paid call. */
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
    return { outcome: DecisionOutcome.Ask, reason: approvalRequired } as const;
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
  const name = request.method === toolCallMethod ? request.params.name : '';
  if (headers['mcp-protocol-version'] !== toolProtocolVersion ||
      headers['mcp-method'] !== request.method || (headers['mcp-name'] ?? '') !== name) {
    throw new Error('Memory protocol refused');
  }
  return { request, input, bodyDigest: parsed.digest, headers };
}

/** Refuse turn headers that offer a tool in a mode the gateway cannot honour. */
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
