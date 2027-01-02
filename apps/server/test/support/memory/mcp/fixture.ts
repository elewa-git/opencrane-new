/** @file Start one real Memory gateway, fact store and backend per test, then close all three. */

import assert from 'node:assert/strict';
import { decodeJwt } from 'jose';
import { afterEach, beforeEach, vi, type TestContext } from 'vitest';
import { testAuthConfig } from '@opencrane/auth-fixture';
import { grantStream } from '@opencrane/authz/members';
import { readChatFacts } from '@opencrane/conversations-history-summary';
import { history } from '@opencrane/event-store/event-history';
import { envelope } from '@opencrane/event-store/model-event';
import type { MemoryIdentity } from '@opencrane/events-memory-records';
import { limits } from '@opencrane/memory-history/page-request';
import { listFacts } from '@opencrane/memory-history';
import { fixture, reviewCatalogue } from '@opencrane/models-runtime-fixture';
import { readToolPolicy } from '@opencrane/tools-review/choices';
import { readActiveMember } from '@opencrane/people-access/member-authority';
import { memoryProjection } from '@opencrane/projections-memory-facts';
import { memoryKeys, memoryScopeId } from '@opencrane/projections-memory-key-custody';
import { buildServer } from '../../../../src/server.ts';
import {
  AccessCase,
  ActorId,
  Execution,
  GrantResource,
  SharedEvent,
} from '../../../conversations/examples.ts';
import { DeliveryExample } from '../../../memory/delivery/examples.ts';
import { ordinaryMemberExample } from '../../../memory/examples.ts';
import {
  MemoryEvent,
  MemoryExample,
  MemoryScope,
  MemoryServer,
  MemoryStream,
  MemoryTime,
  MemoryTool,
  ToolMode,
} from '../../../memory/mcp/examples.ts';
import { memoryCatalogue, recallTool, rememberTool } from '../catalogue.ts';
import { memoryFixtureDirectory, memoryFixtureKeys } from '../facts/memory-directory.ts';
import { invoiceRecallFixtureText } from '../facts/memory-search.ts';
import { tokenTimeSchema } from './contracts.ts';
import type { EncryptedFact, MemoryHeaders } from './fixture.types.ts';

/** Exercise a Memory tool registered as a hosted server. */
const hostedServer = 'hosted';
/** Leave the registered tools in place when only policy changes. */
const unchangedCatalogue = 'unchanged';

declare module 'vitest' {
  interface TaskMeta {
    teamAssistant?: boolean;
    correctionExpiry?: boolean;
    correctionDependency?: boolean;
  }
}
/** Let a test pause encryption without replacing the real cipher. */
async function cryptoModule()
{
  const actual = await vi.importActual<typeof import('node:crypto')>('node:crypto');
  return { ...actual, createCipheriv: vi.fn(actual.createCipheriv) };
}

vi.mock('node:crypto', cryptoModule);

/** Expose the real filesystem methods to spies in this test worker. */
async function filesystem()
{
  const original = await vi.importActual<typeof import('node:fs')>('node:fs');
  return { ...original };
}

vi.mock('node:fs', filesystem);

/** Keep the real process launcher while observing test gateway restarts. */
async function processes()
{
  const original = await vi.importActual<typeof import('node:child_process')>('node:child_process');
  return { ...original };
}

vi.mock('node:child_process', processes);

/** Use only the live services installed for the current test. */
export let setup: Awaited<ReturnType<typeof fixture>>;
/** Send direct backend checks to the same server used by the local gateway. */
export let app: ReturnType<typeof buildServer>;
/** Keep the pass actually received at the Memory handler, excluding preparation calls. */
export let capability = '';

/** Discard the previous backend pass before checking for a refused request. */
export function clearCapability()
{
  capability = '';
}

/** Use this test’s private fact keys for projection and removal checks. */
export let keys: ReturnType<typeof memoryKeys>;
/** Select the personal collection owned by the test member. */
export const scopeId = memoryScopeId(MemoryExample.Silo, MemoryScope.Person, ActorId.Alice);
/** Send Memory requests to the private tool server. */
export const route = '/mcp/memory/server';
/** Start on this thread but allow a separate thread ID in tests for misplaced grants. */
const activeThread: string = DeliveryExample.Thread;
/** Bind a tool call to the thread created for the test. */
export const metadata = { threadId: activeThread, callId: 'memory-call',
  'io.modelcontextprotocol/protocolVersion': MemoryServer.Protocol,
  'io.modelcontextprotocol/clientCapabilities': {} };
/** Allow refusal cases to vary the query without changing the signed call structure. */
const invoiceQuery: string = MemoryExample.Query;
/** Ask for matching personal facts under the active thread. */
export const call = { jsonrpc: '2.0', id: 1, method: 'tools/call', params: {
  name: MemoryTool.Recall, arguments: { scopeId, query: invoiceQuery }, _meta: metadata } };
/** Try a forged context so the test can prove that the gateway replaces it. */
export const headers: MemoryHeaders = { 'mcp-protocol-version': MemoryServer.Protocol,
  'mcp-method': 'tools/call',
  'mcp-name': MemoryTool.Recall, 'x-memory-context': 'forged-caller-context' };
/** Build exact search results by replaying the saved fact events. */
export const projection = memoryProjection({ decrypt });
/** Read a projected fact with the current test’s key directory. */
function decrypt(identity: MemoryIdentity, encrypted: EncryptedFact)
{
  return keys.decrypt(identity, encrypted);
}

/** Review and publish the tools, then apply member and assistant grants. */
export async function govern(target: Awaited<ReturnType<typeof fixture>>, recordedGrants = true)
{
  await target.append(DeliveryExample.Catalogue, 'mcp.server_registered', { serverId: DeliveryExample.Server,
    kind: hostedServer, locator: `registry.example.test/opencrane/server@sha256:${'a'.repeat(64)}`,
    registeredBy: ActorId.Alice });
  await target.append(DeliveryExample.Catalogue, 'mcp.server_discovered', { serverId: DeliveryExample.Server,
    connectionId: MemoryServer.Connection, accountMode: MemoryExample.None, ...memoryCatalogue });
  await reviewCatalogue(target, DeliveryExample.Server);
  await mode(target, ToolMode.Allow);
  const rememberPolicy = { serverId: DeliveryExample.Server, connectionId: MemoryServer.Connection,
    toolName: MemoryTool.Remember,
    toolRevision: rememberTool.revision, mode: ToolMode.Allow, setBy: ActorId.Alice };
  await target.append(DeliveryExample.Catalogue, MemoryEvent.ModeSet, rememberPolicy);
  await publishMemory(target);
  for (const granteeKind of [ordinaryMemberExample, MemoryExample.Assistant]) {
    const granteeId = granteeKind === ordinaryMemberExample ? ActorId.Alice : MemoryExample.Assistant;
    const subject = grantStream(GrantResource.ToolServer, DeliveryExample.Server);
    const fields = { resourceType: GrantResource.ToolServer, resourceId: DeliveryExample.Server,
      granteeKind, granteeId, grantedBy: ActorId.Alice };
    let grant = envelope(MemoryExample.Silo, subject, SharedEvent.GrantGiven, fields);
    if (recordedGrants)
      grant = await target.append(subject, SharedEvent.GrantGiven, fields);
    await target.auth.handler.handle(grant, target.db);
  }
}

/** Publish after a wider tool policy has cleared the earlier approval. */
export function publishMemory(target: Awaited<ReturnType<typeof fixture>>)
{
  return target.append(DeliveryExample.Catalogue, 'mcp.server_published',
    { serverId: DeliveryExample.Server, publishedBy: ActorId.Alice });
}

/** Change only the selected Recall policy for this gateway. */
export function mode(target: Awaited<ReturnType<typeof fixture>>,
  value: typeof ToolMode.Allow | typeof ToolMode.Ask | typeof ToolMode.Block)
{
  return target.append(DeliveryExample.Catalogue, MemoryEvent.ModeSet, { serverId: DeliveryExample.Server,
    connectionId: MemoryServer.Connection, toolName: MemoryTool.Recall, toolRevision: recallTool.revision,
    mode: value, setBy: ActorId.Alice });
}

/** Start a private gateway and backend with encrypted facts and a prepared turn. */
export async function prepare(team = false, correctionExpiry = false, correctionDependency = false)
{
  setup = undefined!;
  app = undefined!;
  setup = await fixture(MemoryServer.DailyCents, MemoryServer.MonthlyCents, false,
    MemoryServer.Model, team, MemoryServer.Manual, AccessCase.Sales,
    Execution.Restricted);
  await setup.stopDispatch();
  await setup.runtime.stop();
  await govern(setup);
  keys = memoryFixtureKeys(setup);
  await setup.runner.initialise(projection);
  for (const granteeKind of [ordinaryMemberExample, MemoryExample.Assistant]) {
    const granteeId = granteeKind === ordinaryMemberExample ? ActorId.Alice : MemoryExample.Assistant;
    const grant = await setup.append(grantStream(DeliveryExample.Read, scopeId), SharedEvent.GrantGiven, {
      resourceType: DeliveryExample.Read, resourceId: scopeId, granteeKind, granteeId,
      grantedBy: ActorId.Alice });
    await setup.auth.handler.handle(grant, setup.db);
  }
  for (let index = 0; index < 23; index++) {
    const number = String(index);
    const memoryId = `fact_${number.padStart(2, '0')}`;
    const identity = { silo: MemoryExample.Silo, scopeId, scopeKind: MemoryScope.Person,
      ownerId: ActorId.Alice, memoryId, revision: 1 };
    keys.provision(identity);
    const text = invoiceRecallFixtureText(index);
    const encrypted = keys.encrypt(identity, text);
    let expiresAt: string | null = null;
    if (index === 21 && correctionExpiry) {
      expiresAt = new Date(Date.now() + MemoryTime.FactLifetimeMs).toISOString();
    }
    const dependsOn: Pick<MemoryIdentity, 'scopeId' | 'memoryId' | 'revision'>[] = [];
    if (index === 22 && correctionDependency) {
      dependsOn.push({ scopeId, memoryId: MemoryExample.Target, revision: 1 });
    }
    await setup.append(`scope-${scopeId}`, MemoryExample.Written, {
      schemaVersion: 1, scopeId, scopeKind: MemoryScope.Person, ownerId: ActorId.Alice,
      memoryId, revision: 1, kind: DeliveryExample.Fact,
      pinned: index === 22, expiresAt,
      sources: [{ memberId: ActorId.Alice, commandId: 'original-statement' }], dependsOn,
      ...encrypted });
  }
  await setup.runner.run(projection);
  await prepareMemoryAccess(false);
  await prepareRecallPage(MemoryExample.Query);
  const memory = { silo: MemoryExample.Silo, store: setup.nats.store, db: setup.db,
    binding: setup.binding, feed: { memberId }, identity: setup.identity,
    dispatchGeneration: MemoryServer.Generation, keyDirectory: memoryFixtureDirectory(setup) };
  app = buildServer(testAuthConfig({ expectedOrgId: 'org-acme' }), { memory });
  app.addHook('preHandler', captureContext);
  const address = await app.listen({ host: '127.0.0.1', port: 0 });
  const upstream = new URL(address).host;
  setup.options.mcpRoutes.push({ serverId: DeliveryExample.Server,
    connectionId: MemoryServer.Connection, upstream,
    generation: MemoryServer.Generation, revisionHeader: 'x-opencrane-mcp-revision' });
  await restartMemoryGateway();
  // Check the gateway only after its access and data readers are ready.
  const discoveryHeaders = { ...headers, 'mcp-method': 'tools/list', 'mcp-name': '' };
  const discovery = { ...call, method: 'tools/list', params: { _meta: metadata } };
  const ready = await setup.call(discoveryHeaders, discovery, route);
  assert.equal(ready.status, 200, ready.text);
}

/** Return the member who owns the test turn. */
export function memberId()
{
  return Promise.resolve(ActorId.Alice);
}

/** Remember the pass and fail if the gateway forwards a private client credential. */
function captureContext(request: import('fastify').FastifyRequest,
  _reply: import('fastify').FastifyReply, done: () => void)
{
  if (request.url.endsWith('/prepare')) {
    done();
    return;
  }
  capability = String(request.headers['x-memory-context'] ?? MemoryExample.EmptyPass);
  for (const name of ['authorization', 'x-turn-token', 'session-id']) {
    assert.equal(request.headers[name], undefined);
  }
  done();
}

/** Replace a disposable gateway only when no call is in flight. */
export function restartMemoryGateway(target = setup)
{
  return target.restart('SIGKILL');
}

/** Close the active fixture and restore spies even when a test fails. */
export async function close()
{
  const currentApp = app;
  app = undefined!;
  const currentSetup = setup;
  setup = undefined!;
  try {
    await closeMemoryServices(currentSetup, currentApp);
  } finally {
    vi.restoreAllMocks();
  }
}

/** Stop accepting calls before disconnecting clients and releasing the test services. */
export async function closeMemoryServices(target: typeof setup | undefined,
  backend: typeof app | undefined)
{
  // Finish every call and assertion before disposal. Do not wait for gateway drain here.
  const child = target?.gatewayChild();
  child?.kill('SIGKILL');
  // Stop accepting connections before disconnecting clients, including incomplete requests.
  if (backend?.server.listening) {
    backend.server.close();
  }
  backend?.server.closeAllConnections();
  await backend?.close();
  await target?.close();
}

/** Refresh the live turn and catalogue before testing an independent expiry. */
export async function renewGatewayCredentials()
{
  // Keep each test on the same live turn with a fresh two-minute token.
  const claims = decodeJwt(setup.headers['x-turn-token']);
  const issuedAt = tokenTimeSchema.parse(claims.iat);
  const now = Math.floor(Date.now() / MemoryTime.MillisecondCount);
  setup.credentialTime(now - issuedAt);
  const renewed = await setup.issue();
  Object.assign(setup.headers, renewed);
  const policy = await readToolPolicy(setup.nats.store, MemoryExample.Silo, DeliveryExample.Server);
  if (!policy.catalogue) {
    throw new Error('Missing test memory catalogue');
  }
  const checkedAt = new Date().toISOString();
  const expiresAt = new Date(Date.parse(checkedAt) + MemoryTime.CatalogueLifetimeMs).toISOString();
  const check = { serverId: DeliveryExample.Server, outcome: unchangedCatalogue,
    schemaDigest: policy.catalogue.schemaDigest, checkedAt, expiresAt };
  // Keep catalogue expiry from hiding the memory check each test intends to exercise.
  await setup.append(DeliveryExample.Catalogue, 'mcp.catalogue_checked', check);
}

/** Choose the team, expiry and dependency examples before starting the test. */
async function prepareFixture(context: TestContext)
{
  await prepare(context.task.meta.teamAssistant === true, context.task.meta.correctionExpiry === true,
    context.task.meta.correctionDependency === true);
}

/** Run a request with the team assistant and its group permissions. */
export const teamFixture = { meta: { teamAssistant: true } };
beforeEach(prepareFixture, MemoryTime.SetupMs);

beforeEach(renewGatewayCredentials);

afterEach(close);

/** Wait for the projection and first exact lookup before starting the signed pass. */
export async function prepareRecallPage(query: string)
{
  const memory = { silo: MemoryExample.Silo, store: setup.nats.store, db: setup.db,
    binding: setup.binding, feed: { memberId } };
  const scope = { scopeId, scopeKind: MemoryScope.Person, ownerId: ActorId.Alice };
  const search = { q: query };
  const bounds = { pageFacts: 2, pageBytes: limits.pageBytes };
  const secret = testAuthConfig().cookieSecret;
  await listFacts(memory, ActorId.Alice, scope, search, { secret, bounds });
}

/** Finish cold membership and grant reads before the short signed deadline starts. */
export async function prepareMemoryAccess(includeMemoryWrite = true)
{
  const deadline = performance.now() + MemoryTime.PermissionReadMs;
  const checkApplied = setup.auth.applied.bind(setup.auth);
  await readActiveMember(setup.nats.store, setup.binding, ActorId.Alice, ordinaryMemberExample,
    checkApplied);
  await prepareConversationAccess(deadline);
  const resources: { resourceType: string; resourceId: string }[] = [
    { resourceType: GrantResource.ToolServer, resourceId: DeliveryExample.Server },
    { resourceType: DeliveryExample.Read, resourceId: scopeId },
  ];
  if (includeMemoryWrite) {
    const write = { resourceType: DeliveryExample.Write, resourceId: scopeId };
    resources.push(write);
  }
  for (const { resourceType, resourceId } of resources) {
    const subject = grantStream(resourceType, resourceId);
    const grants = await history(setup.nats.store, subject, MemoryExample.Silo, deadline);
    for (const grant of grants) {
      const applied = await setup.auth.applied(grant.event.id);
      assert.equal(applied, true);
    }
    const requester = await setup.auth.use(MemoryScope.Person, ActorId.Alice, resourceType, resourceId);
    assert.equal(requester.allowed, true);
    const assistant = await setup.auth.use(MemoryExample.Assistant, MemoryExample.Assistant,
      resourceType, resourceId);
    assert.equal(assistant.allowed, true);
  }
}

/** Check participation and load the active turn before testing a signed request. */
async function prepareConversationAccess(deadline: number)
{
  const creations = [
    { subject: MemoryStream.Assistant, eventType: SharedEvent.AssistantCreated },
    { subject: MemoryStream.Conversation, eventType: SharedEvent.ConversationCreated },
  ];
  for (const { subject, eventType } of creations) {
    const rows = await history(setup.nats.store, subject, MemoryExample.Silo, deadline);
    for (const row of rows) {
      if (row.event.type === eventType) {
        const applied = await setup.auth.applied(row.event.id);
        assert.equal(applied, true);
      }
    }
  }
  const acting = await setup.auth.actsFor(ActorId.Alice, MemoryExample.Assistant);
  assert.equal(acting.allowed, true);
  const participation = await setup.auth.conversation(ActorId.Alice, MemoryExample.Conversation, 'post');
  assert.equal(participation.allowed, true);
  // Load the initial chat summary before the signed pass starts its short access checks.
  await readChatFacts(setup.nats.store, MemoryExample.Silo, MemoryExample.Conversation, MemoryExample.Turn);
}
