/** @file Start Memory and Gateway with matching permissions and a fresh budget for each test. */

import assert from 'node:assert/strict';
import { afterEach, beforeEach } from 'vitest';
import { randomBytes } from 'node:crypto';
import { dirname } from 'node:path';
import { decodeJwt } from 'jose';
import { z } from 'zod';

import type { MemoryDispatch } from '@opencrane/memory-tools/tool-context.types';
import { grantStream } from '@opencrane/authz/members';
import { fixture, reviewCatalogue } from '@opencrane/models-runtime-fixture';
import { catalogueEvidence, toolEvidence } from '@opencrane/models-runtime-fixture/catalogue';
import { parseMemoryRequest } from '@opencrane/tools-mcp-policy';
import { readToolPolicy } from '@opencrane/tools-review/choices';
import { memoryKeys, memoryScopeId } from '@opencrane/projections-memory-key-custody';
import { memoryProjection } from '@opencrane/projections-memory-facts';
import { readChatFacts } from '@opencrane/conversations-history-summary';
import { testAuthConfig } from '@opencrane/auth-fixture';

import {
  writeLoadedMemoryChange,
} from './memory-dispatch-changes.ts';
import {
  LoadedChange, type MemoryChangeWriter,
} from './memory-dispatch-changes.types.ts';
import { buildServer } from '../../../../src/server.ts';
import {
  ActorId, GrantResource, SharedEvent, Execution, AccessRole,
} from '../../../conversations/examples.ts';
import { DeliveryExample } from '../../../memory/delivery/examples.ts';
import { IntegrationExample } from '../../../tools/integrations/support/examples.ts';
import {
  MemoryTool, ToolMode, MemoryScope, MemoryExample, MemoryServer, MemoryEvent,
  MemoryTime,
} from '../../../memory/mcp/examples.ts';
import { DispatchExample } from './examples.ts';

let stopFixture: (() => Promise<void>) | undefined;
let stopServer: (() => Promise<void>) | undefined;

/** Provide a temporary budget writer, Gateway and event store for this test. */
export let setup: Awaited<ReturnType<typeof fixture>>;

/** Send direct requests to the same Memory backend that Gateway calls. */
export let app: ReturnType<typeof buildServer>;
const noCapability = MemoryExample.EmptyPass;

/** Keep the last signed context so tests can try to use it again. */
export let capability: string = noCapability;

/** Count requests that passed preparation and reached the Memory backend. */
export let backendRequests = 0;

/** Count calls to prepare a Memory operation before signing. */
export let preparationRequests = 0;

/** Read Alice’s private Memory. */
export const scopeId = memoryScopeId(MemoryExample.Silo, MemoryScope.Person, ActorId.Alice);

/** Target the reviewed Memory server. */
export const route = '/mcp/memory/server';

/** Describe the approved read operation without an extra charge. */
export const recallTool = toolEvidence({ name: MemoryTool.Recall, reviewed: true, costCents: 0 });

/** Describe the approved write operation without an extra charge. */
export const rememberTool = toolEvidence({ name: MemoryTool.Remember, reviewed: true, costCents: 0 });

/** Pair the two reviewed tools with their shared catalogue revision. */
export const memoryCatalogue = catalogueEvidence([recallTool, rememberTool]);
const metadata = { threadId: 'thread', callId: 'memory-dispatch',
  'io.modelcontextprotocol/protocolVersion': MemoryServer.Protocol,
  'io.modelcontextprotocol/clientCapabilities': {} };

/** Keep the same private scope when testing a read or write request. */
function memoryRequest(name: typeof MemoryTool.Recall | typeof MemoryTool.Remember)
{
  const params = { name, arguments: { scopeId }, _meta: metadata };
  return { jsonrpc: '2.0', id: 1, method: 'tools/call', params };
}

/** Request the facts in the private scope. */
export const call = memoryRequest(MemoryTool.Recall);

/** Supply the protocol version and operation required at the Gateway. */
export const headers = { 'mcp-protocol-version': MemoryServer.Protocol, 'mcp-method': 'tools/call',
  'mcp-name': MemoryTool.Recall };

/** Identify the member who owns this request. */
export function memberId()
{
  return Promise.resolve(ActorId.Alice);
}

/** Install, review and publish the two permitted Memory operations. */
export async function govern(target: typeof setup)
{
  const registration = { serverId: DeliveryExample.Server, kind: DispatchExample.Hosted,
    registeredBy: ActorId.Alice,
    locator: `registry.example.test/memory@sha256:${'a'.repeat(64)}` };
  await target.append(DeliveryExample.Catalogue, 'mcp.server_registered', registration);
  const discovery = { serverId: DeliveryExample.Server, connectionId: 'server',
    accountMode: IntegrationExample.NoAccount,
    ...memoryCatalogue };
  await target.append(DeliveryExample.Catalogue, 'mcp.server_discovered', discovery);
  await reviewCatalogue(target, DeliveryExample.Server);
  for (const tool of [recallTool, rememberTool]) {
    const mode = { serverId: DeliveryExample.Server, connectionId: 'server', toolName: tool.name,
      toolRevision: tool.revision, mode: ToolMode.Allow, setBy: ActorId.Alice };
    await target.append(DeliveryExample.Catalogue, MemoryEvent.ModeSet, mode);
  }
  const published = { serverId: DeliveryExample.Server, publishedBy: ActorId.Alice };
  await target.append(DeliveryExample.Catalogue, 'mcp.server_published', published);
}

/** Start the Gateway with a reviewed Memory service and fresh grants. */
async function prepare()
{
  capability = noCapability;
  backendRequests = 0;
  preparationRequests = 0;
  setup = await fixture(MemoryServer.DailyCents, MemoryServer.MonthlyCents, false, MemoryServer.Model,
    false, MemoryServer.Manual, 'sales', Execution.Restricted);
  stopFixture = setup.close.bind(setup);
  await setup.stopDispatch();
  await setup.runtime.stop();
  await govern(setup);
  const resources = [[GrantResource.ToolServer, DeliveryExample.Server], [DeliveryExample.Read,
    scopeId], [DeliveryExample.Write, scopeId]] as const;
  for (const [resourceType, resourceId] of resources) {
    for (const [granteeKind, granteeId] of [[AccessRole.Member, ActorId.Alice],
      [MemoryExample.Assistant, MemoryExample.Assistant]]) {
      const grant = { resourceType, resourceId, granteeKind, granteeId, grantedBy: ActorId.Alice };
      const saved = await setup.append(grantStream(resourceType, resourceId), SharedEvent.GrantGiven, grant);
      await setup.auth.handler.handle(saved, setup.db);
    }
  }
  const keyDirectory = dirname(setup.options.configFile);
  const keys = memoryKeys(keyDirectory);
  const projectionOptions = { decrypt: keys.decrypt };
  const projection = memoryProjection(projectionOptions);
  await setup.runner.initialise(projection);
  const memory = { silo: MemoryExample.Silo, store: setup.nats.store, db: setup.db,
    binding: setup.binding, feed: { memberId }, identity: setup.identity, keyDirectory,
    dispatchGeneration: MemoryServer.Generation };
  app = buildServer(testAuthConfig(), { memory });
  stopServer = app.close.bind(app);

  /** Count calls to preparation and record the context that reaches the backend. */
  function capture(request: import('fastify').FastifyRequest,
    _reply: import('fastify').FastifyReply, done: () => void)
  {
    if (request.url.endsWith('/prepare')) {
      preparationRequests += 1;
      done();
      return;
    }
    backendRequests += 1;
    capability = String(request.headers['x-memory-context'] ?? noCapability);
    done();
  }
  app.addHook('preHandler', capture);
  const address = await app.listen({ host: '127.0.0.1', port: 0 });
  const endpoint = new URL(address);
  const upstream = endpoint.host;
  const configured = { serverId: DeliveryExample.Server, connectionId: 'server', upstream,
    generation: MemoryServer.Generation, revisionHeader: 'x-opencrane-mcp-revision' as const };
  setup.options.mcpRoutes.push(configured);
  await setup.restart();
  const noTool = '';
  const discoveryHeaders = { ...headers, 'mcp-method': 'tools/list', 'mcp-name': noTool };
  const discovery = { ...call, method: 'tools/list', params: { _meta: metadata } };
  await setup.call(discoveryHeaders, discovery, route);
}

/** Release Server and its test installation, including when setup failed. */
async function close()
{
  try {
    await stopServer?.();
  } finally {
    stopServer = undefined;
    await stopFixture?.();
    stopFixture = undefined;
  }
}

/** Replace the turn token using the current credential clock. */
export async function renewCredentials()
{
  const claims = decodeJwt(setup.headers['x-turn-token']);
  const timestamp = z.int();
  const issuedAt = timestamp.parse(claims.iat);
  setup.credentialTime(Math.floor(Date.now() / MemoryTime.MillisecondCount) - issuedAt);
  const renewed = await setup.issue();
  Object.assign(setup.headers, renewed);
}

/** Give each selected test its own services and a new turn token. */
export function useMemoryDispatch()
{
  beforeEach(prepare, MemoryTime.SetupMs);
  beforeEach(renewCredentials);
  afterEach(close);
}

/** Discard requests made before the competing change. */
export function resetRequestCounts()
{
  capability = '';
  backendRequests = 0;
}

/** Bind one permission to the reviewed schema and backend revision. */
export async function memoryBinding(target: typeof setup): Promise<MemoryDispatch>
{
  const policy = await readToolPolicy(target.nats.store, MemoryExample.Silo, DeliveryExample.Server);
  const bytes = randomBytes(32);
  return { permitDigest: bytes.toString('hex'), backendGeneration: MemoryServer.Generation,
    schemaDigest: memoryCatalogue.schemaDigest, policyRevision: policy.policyRevision };
}

/** Send the signed preparation request without releasing any text. */
export async function prepareRecall(target: typeof setup, body = call, backend = app)
{
  const parsed = parseMemoryRequest(JSON.stringify(body), headers);
  const dispatch = await memoryBinding(target);
  const claims = { silo: MemoryExample.Silo, requester: ActorId.Alice, assistant: MemoryExample.Assistant,
    computer: MemoryExample.Computer, generation: 1, conversation: MemoryExample.Conversation,
      turn: MemoryExample.Turn,
    thread: 'thread', operation: MemoryTool.Recall, scopes: [scopeId], contentAccess: MemoryExample.Private,
    bodyDigest: parsed.bodyDigest, callId: body.params._meta.callId, dispatch,
    requestId: MemoryServer.RequestId, contextPosition: 0 };
  const preparationClaims = { ...claims, preparing: true };
  const preparing = await target.tokens.memoryContext(preparationClaims, Date.now() + MemoryTime.PassMs);
  const preparationRequest = { method: 'POST' as const, url: `${route}/prepare`, payload: body,
    headers: { ...headers, 'x-memory-context': preparing } };
  const response = await backend.inject(preparationRequest);
  return { claims, response };
}

type RecallOverride = { dispatch?: MemoryDispatch };

/** Sign the executable request using the returned preparation id. */
export async function signedRecall(target: typeof setup, overrides: RecallOverride = {},
  body = call, backend = app)
{
  const { claims, response } = await prepareRecall(target, body, backend);
  assert.equal(response.statusCode, 200, response.body);
  const text = z.string();
  const schema = z.strictObject({ preparationId: z.uuid(), inputGeneration: text.min(1) });
  const prepared = schema.parse(response.json());
  const finalClaims = { ...claims, ...prepared, ...overrides };
  return target.tokens.memoryContext(finalClaims, Date.now() + MemoryTime.PassMs);
}

/** Give the request a new call id while keeping its scope. */
export function recallCall(callId: string)
{
  const selectedMetadata = { ...metadata, callId };
  return { ...call, params: { ...call.params, _meta: selectedMetadata } };
}

/** Deliver a freshly prepared recall directly to the Memory backend. */
export async function directRecall(callId: string, limit = 20)
{
  const recalled = recallCall(callId);
  const body = { ...recalled, params: { ...recalled.params, arguments: { scopeId, limit } } };
  const token = await signedRecall(setup, {}, body);
  const requestHeaders = { ...headers, 'x-memory-context': token };
  const request = { method: 'POST' as const, url: route, headers: requestHeaders, payload: body };
  return app.inject(request);
}

/** Read the latest turn and its recorded Memory references. */
export async function savedContext()
{
  return readChatFacts(setup.nats.store, MemoryExample.Silo, MemoryExample.Conversation, MemoryExample.Turn);
}

/** Encrypt a fact with the requested dependencies and lifetime. */
export async function seedRecallFact(
  memoryId: string = DispatchExample.PrivateFact,
  expiresAt: string | null = null,
  dependsOn: { scopeId: string; memoryId: string; revision: number }[] = [])
{
  const keys = memoryKeys(dirname(setup.options.configFile));
  const identity = { silo: MemoryExample.Silo, scopeId, scopeKind: MemoryScope.Person,
    ownerId: ActorId.Alice, memoryId, revision: 1 };
  keys.provision(identity);
  const data = { ...identity, schemaVersion: 1, kind: DeliveryExample.Fact, pinned: false,
    expiresAt, sources: [], dependsOn, ...keys.encrypt(identity, 'Private canary') };
  const { silo: _silo, ...fields } = data;
  await setup.append(`scope-${scopeId}`, MemoryExample.Written, fields);
  const projectionOptions = { decrypt: keys.decrypt };
  const projection = memoryProjection(projectionOptions);
  await setup.runner.run(projection);
}

/** Save one change to a loaded fact or its permissions. */
export async function changeLoadedMemory(
  change: LoadedChange,
  memoryId: string = DispatchExample.PrivateFact,
  saveChange: MemoryChangeWriter = setup.append)
{
  await writeLoadedMemoryChange(saveChange, scopeId, change, memoryId);
}

const externalTool = toolEvidence({ name: 'read', reviewed: true, costCents: 0 });

/** Send an empty request to the unrelated tool. */
export const toolCall = { ...call, params: { ...call.params, name: 'read', arguments: {} } };

/** Select the remote read operation. */
export const toolHeaders = { ...headers, 'mcp-name': 'read' };

/** Address the reviewed remote test connection. */
export const toolRoute = '/mcp/fixture/installed';

/** Give both participants permission to use a second tool. */
export async function prepareExternalTool()
{
  const registration = { serverId: 'fixture', kind: DispatchExample.Remote, registeredBy: ActorId.Alice,
    locator: 'https://fixture.example.test/mcp' };
  await setup.append('mcp-fixture', 'mcp.server_registered', registration);
  const discovery = { serverId: 'fixture', connectionId: 'installed',
    accountMode: IntegrationExample.NoAccount,
    ...catalogueEvidence([externalTool]) };
  await setup.append('mcp-fixture', 'mcp.server_discovered', discovery);
  await reviewCatalogue(setup);
  const mode = { serverId: 'fixture', connectionId: 'installed', toolName: 'read',
    toolRevision: externalTool.revision, mode: ToolMode.Allow, setBy: ActorId.Alice };
  await setup.append('mcp-fixture', MemoryEvent.ModeSet, mode);
  await setup.append('mcp-fixture', 'mcp.server_published',
    { serverId: 'fixture', publishedBy: ActorId.Alice });
  for (const [granteeKind, granteeId] of [[AccessRole.Member, ActorId.Alice], [MemoryExample.Assistant,
    MemoryExample.Assistant]]) {
    const grant = { resourceType: GrantResource.ToolServer, resourceId: 'fixture',
      granteeKind, granteeId, grantedBy: ActorId.Alice };
    const saved = await setup.append(grantStream(GrantResource.ToolServer, 'fixture'),
      SharedEvent.GrantGiven, grant);
    await setup.auth.handler.handle(saved, setup.db);
  }
}

/** Ask the private decision endpoint to authorise this Memory call. */
export async function memoryPass(body: typeof call, toolName: string)
{
  const requestHeaders = { ...setup.headers, ...headers, 'mcp-name': toolName };
  const request = { method: 'POST', headers: requestHeaders, body: JSON.stringify(body) };
  const response = await fetch(`${setup.options.decisionUrl}/authorize${route}`, request);
  assert.equal(response.status, 200, await response.text());
  const permit = response.headers.get('x-opencrane-mcp-permit');
  assert.ok(permit);
  return permit;
}

/** Present a permission to dispatch the exact request it covers. */
export function dispatchMemory(permit: string, body: typeof call)
{
  const requestHeaders = { 'content-type': 'application/json',
    'x-opencrane-mcp-permit': permit };
  const request = { method: 'POST', headers: requestHeaders, body: JSON.stringify(body) };
  return fetch(`${setup.options.dispatchUrl}/dispatch${route}`, request);
}
