/* eslint max-lines: ["error", { max: 3874, skipBlankLines: true, skipComments: true }] */
import { afterEach, beforeEach, expect, it, vi, type TestContext } from 'vitest';
import * as crypto from 'node:crypto';
import { existsSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { memoryFixtureDirectory, memoryFixtureKeys } from './support/memory-directory.ts';
import { request, type IncomingMessage } from 'node:http';
import { once } from 'node:events';
import { setTimeout as pause } from 'node:timers/promises';
import { proxy } from '../../computer/test/server.ts';
import type { MemoryIdentity } from '@opencrane/events/memory';
import { encodeSession } from '@opencrane/auth';
import { EventStore, envelope, history } from '@opencrane/event-store';
import { decodeJwt } from 'jose';
import { z } from 'zod';
import { grantStream } from '@opencrane/authz';
import { catalogueEvidence, fixture, reviewCatalogue,
  toolEvidence } from '@opencrane/models/testing';
import { memoryRights, parseMemoryRequest, readToolPolicy } from '@opencrane/models';
import { startTestDecision } from '@opencrane/models/testing/decision';
import { verifyMemoryContext } from '@opencrane/memory/tool-context';
import { readActiveMember, MemberAccessRefused } from '@opencrane/people';
import { memoryKeys, memoryProjection, memoryScopeId } from '@opencrane/projections';
import { readChatFacts } from '@opencrane/conversations/chat-summary';
import { limits, listFacts } from '@opencrane/memory-history';
import { memoryContextRecordedEventSchema } from '@opencrane/events/memory-context';
import { memoryCleanupRecordedEventSchema } from '@opencrane/events/memory';
import { checkRecallProof } from '@opencrane/memory-recall/proof';
import { buildServer } from '../src/server.ts';
import { testAuthConfig } from './support/test-auth-config.ts';
import * as memoryPreparation from '../../../libs/models/main/src/memory-prepare-request.ts';
import * as correctionCommands from '@opencrane/memory-changes/correct';
import * as commandHistory from '@opencrane/memory-changes/command-history';
import * as forgetCommands from '@opencrane/memory-changes/forget';
import { checkInvoiceRecall, invoiceRecallFixtureText } from './support/memory-search.ts';
import { memoryClock } from './support/memory-clock.ts';
import { timeMemoryPath } from './support/memory-path-timing.ts';

declare module 'vitest' {
  interface TaskMeta {
    teamAssistant?: boolean;
    correctionExpiry?: boolean;
    correctionDependency?: boolean;
  }
}

async function cryptoModule() {
  const actual = await vi.importActual<typeof import('node:crypto')>('node:crypto');
  return { ...actual, createCipheriv: vi.fn(actual.createCipheriv) };
}
vi.mock('node:crypto', cryptoModule);
async function filesystem() {
  const original = await vi.importActual<typeof import('node:fs')>('node:fs');
  return { ...original };
}
vi.mock('node:fs', filesystem);
async function processes() {
  const original = await vi.importActual<typeof import('node:child_process')>('node:child_process');
  return { ...original };
}
vi.mock('node:child_process', processes);

let setup: Awaited<ReturnType<typeof fixture>>;
let app: ReturnType<typeof buildServer>;
let capability = '';
let keys: ReturnType<typeof memoryKeys>;
const scopeId = memoryScopeId('test', 'person', 'alice');
const route = '/mcp/memory/server';
const recallReview = { action: 'Read saved memory', consequence: 'Saved facts are returned.',
  targetArgument: 'scopeId', fields: ['scopeId', 'query'], stepUp: false };
const rememberReview = { action: 'Save memory', consequence: 'A new personal fact is saved.',
  targetArgument: 'scopeId', fields: ['scopeId', 'text', 'dependsOn'], stepUp: false };
const recallDeclaration = { name: 'recall', reviewed: true, costCents: 0,
  review: recallReview };
const rememberDeclaration = { name: 'remember', reviewed: true, costCents: 0,
  review: rememberReview };
const recallTool = toolEvidence(recallDeclaration);
const rememberTool = toolEvidence(rememberDeclaration);
const changeReview = { action: 'Change saved memory', consequence: 'A fact is replaced or forgotten.',
  targetArgument: 'memoryId', fields: ['memoryId', 'expectedRevision'], stepUp: false };
const forgetDeclaration = { name: 'forget', reviewed: true, costCents: 0,
  review: changeReview };
const correctDeclaration = { name: 'correct', reviewed: true, costCents: 0,
  review: changeReview };
const forgetTool = toolEvidence(forgetDeclaration);
const correctTool = toolEvidence(correctDeclaration);
const memoryCatalogue = catalogueEvidence([recallTool, rememberTool, forgetTool, correctTool]);
const metadata = { threadId: 'thread', callId: 'memory-call',
  'io.modelcontextprotocol/protocolVersion': '2026-07-28',
  'io.modelcontextprotocol/clientCapabilities': {} };
const call = { jsonrpc: '2.0', id: 1, method: 'tools/call', params: {
  name: 'recall', arguments: { scopeId, query: 'deliver' }, _meta: metadata } };
const headers = { 'mcp-protocol-version': '2026-07-28', 'mcp-method': 'tools/call',
  'mcp-name': 'recall', 'x-memory-context': 'forged-caller-context' };
const projection = memoryProjection({ decrypt });

function decrypt(identity: MemoryIdentity, encrypted: { ciphertext: string; keyId: string }) {
  return keys.decrypt(identity, encrypted);
}
async function govern(target: Awaited<ReturnType<typeof fixture>>, recordedGrants = true) {
  await target.append('mcp-memory', 'mcp.server_registered', { serverId: 'memory',
    kind: 'hosted', locator: `registry.example.test/opencrane/server@sha256:${'a'.repeat(64)}`,
    registeredBy: 'alice' });
  await target.append('mcp-memory', 'mcp.server_discovered', { serverId: 'memory',
    connectionId: 'server', accountMode: 'none', ...memoryCatalogue });
  await reviewCatalogue(target, 'memory');
  await mode(target, 'allow');
  const rememberPolicy = { serverId: 'memory', connectionId: 'server', toolName: 'remember',
    toolRevision: rememberTool.revision, mode: 'allow', setBy: 'alice' };
  await target.append('mcp-memory', 'mcp.tool_mode_set', rememberPolicy);
  await publishMemory(target);
  for (const granteeKind of ['member', 'assistant']) {
    const granteeId = granteeKind === 'member' ? 'alice' : 'assistant';
    const subject = grantStream('mcp_server', 'memory');
    const fields = { resourceType: 'mcp_server', resourceId: 'memory',
      granteeKind, granteeId, grantedBy: 'alice' };
    let grant = envelope('test', subject, 'grant.given', fields);
    if (recordedGrants) grant = await target.append(subject, 'grant.given', fields);
    await target.auth.handler.handle(grant, target.db);
  }
}
function publishMemory(target: Awaited<ReturnType<typeof fixture>>) {
  // Publish after widening a mode because a wider choice clears publication.
  return target.append('mcp-memory', 'mcp.server_published',
    { serverId: 'memory', publishedBy: 'alice' });
}
function mode(target: Awaited<ReturnType<typeof fixture>>, value: 'allow' | 'ask' | 'block') {
  return target.append('mcp-memory', 'mcp.tool_mode_set', { serverId: 'memory',
    connectionId: 'server', toolName: 'recall', toolRevision: recallTool.revision,
    mode: value, setBy: 'alice' });
}
async function prepare(team = false, correctionExpiry = false, correctionDependency = false) {
  setup = undefined!;
  app = undefined!;
  setup = await fixture(2000, 20000, false, 'gpt-6-luna', team, 'manual', 'sales',
    'restricted');
  await setup.stopDispatch();
  await setup.runtime.stop();
  await govern(setup);
  keys = memoryFixtureKeys(setup);
  await setup.runner.initialise(projection);
  for (const granteeKind of ['member', 'assistant']) {
    const granteeId = granteeKind === 'member' ? 'alice' : 'assistant';
    const grant = await setup.append(grantStream('memory_read', scopeId), 'grant.given', {
      resourceType: 'memory_read', resourceId: scopeId, granteeKind, granteeId,
      grantedBy: 'alice' });
    await setup.auth.handler.handle(grant, setup.db);
  }
  for (let index = 0; index < 23; index++) {
    const memoryId = `fact_${String(index).padStart(2, '0')}`;
    const identity = { silo: 'test', scopeId, scopeKind: 'person' as const,
      ownerId: 'alice', memoryId, revision: 1 };
    keys.provision(identity);
    const text = invoiceRecallFixtureText(index);
    const encrypted = keys.encrypt(identity, text);
    let expiresAt: string | null = null;
    if (index === 21 && correctionExpiry) {
      expiresAt = new Date(Date.now() + 100_000).toISOString();
    }
    const dependsOn: Pick<MemoryIdentity, 'scopeId' | 'memoryId' | 'revision'>[] = [];
    if (index === 22 && correctionDependency) {
      dependsOn.push({ scopeId, memoryId: 'fact_21', revision: 1 });
    }
    await setup.append(`scope-${scopeId}`, 'memory.written', {
      schemaVersion: 1, scopeId, scopeKind: 'person', ownerId: 'alice',
      memoryId, revision: 1, kind: 'fact',
      pinned: index === 22, expiresAt,
      sources: [{ memberId: 'alice', commandId: 'original-statement' }], dependsOn,
      ...encrypted });
  }
  await setup.runner.run(projection);
  await prepareMemoryAccess(false);
  await prepareRecallPage('deliver');
  const memory = { silo: 'test', store: setup.nats.store, db: setup.db,
    binding: setup.binding, feed: { memberId }, identity: setup.identity,
    dispatchGeneration: 'memory-instance', keyDirectory: memoryFixtureDirectory(setup) };
  app = buildServer(testAuthConfig({ expectedOrgId: 'org-acme' }), { memory });
  app.addHook('preHandler', captureContext);
  const address = await app.listen({ host: '127.0.0.1', port: 0 });
  const upstream = new URL(address).host;
  setup.options.mcpRoutes.push({ serverId: 'memory', connectionId: 'server', upstream,
    generation: 'memory-instance', revisionHeader: 'x-opencrane-mcp-revision' });
  await restartMemoryGateway();
  // Check the gateway only after its access and data readers are ready.
  const discoveryHeaders = { ...headers, 'mcp-method': 'tools/list', 'mcp-name': '' };
  const discovery = { ...call, method: 'tools/list', params: { _meta: metadata } };
  const ready = await setup.call(discoveryHeaders, discovery, route);
  expect(ready.status, ready.text).toBe(200);
}
function memberId() {
  return Promise.resolve('alice');
}
function captureContext(request: import('fastify').FastifyRequest,
  _reply: import('fastify').FastifyReply, done: () => void) {
  if (request.url.endsWith('/prepare')) {
    done();
    return;
  }
  capability = String(request.headers['x-memory-context'] ?? '');
  for (const name of ['authorization', 'x-turn-token', 'session-id']) {
    expect(request.headers[name]).toBeUndefined();
  }
  done();
}
function restartMemoryGateway(target = setup) {
  // Replace only disposable test gateways. No request is in progress during setup.
  return target.restart('SIGKILL');
}
async function close() {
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
async function closeMemoryServices(target: typeof setup | undefined,
  backend: typeof app | undefined) {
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
async function renewGatewayCredentials() {
  // Keep each test on the same live turn with a fresh two-minute token.
  const claims = decodeJwt(setup.headers['x-turn-token']);
  const issuedAt = z.int().parse(claims.iat);
  const now = Math.floor(Date.now() / 1000);
  setup.credentialTime(now - issuedAt);
  const renewed = await setup.issue();
  Object.assign(setup.headers, renewed);
  const policy = await readToolPolicy(setup.nats.store, 'test', 'memory');
  if (!policy.catalogue) {
    throw new Error('Missing test memory catalogue');
  }
  const checkedAt = new Date().toISOString();
  const expiresAt = new Date(Date.parse(checkedAt) + 300_000).toISOString();
  const check = { serverId: 'memory', outcome: 'unchanged',
    schemaDigest: policy.catalogue.schemaDigest, checkedAt, expiresAt };
  // Keep catalogue expiry from hiding the memory check each test intends to exercise.
  await setup.append('mcp-memory', 'mcp.catalogue_checked', check);
}
// Finish the chosen fixture before the test starts. Avoid a second startup outliving a timeout.
async function prepareFixture(context: TestContext) {
  await prepare(context.task.meta.teamAssistant === true, context.task.meta.correctionExpiry === true,
    context.task.meta.correctionDependency === true);
}
const teamFixture = { meta: { teamAssistant: true } };
beforeEach(prepareFixture, 120_000);
beforeEach(renewGatewayCredentials);
afterEach(close);

async function closesIncompleteBackendRequest() {
  const address = app.server.address();
  if (!address || typeof address === 'string') {
    throw new Error('Missing memory backend address');
  }
  const incoming = once(app.server, 'request');
  const options = { host: '127.0.0.1', port: address.port, path: route, method: 'POST',
    headers: { 'content-type': 'application/json', 'content-length': '16384' } };
  const pending = request(options);
  function ignoreClosedSocket() {
    // Expect the fixture to disconnect this unfinished request during cleanup.
  }
  pending.on('error', ignoreClosedSocket);
  pending.flushHeaders();
  await incoming;
  const closing = close();
  function closed() {
    return 'closed';
  }
  const completed = closing.then(closed);
  const expired = pause(2000, 'still waiting');
  try {
    expect(await Promise.race([completed, expired])).toBe('closed');
  } finally {
    pending.destroy();
    await closing;
  }
}
it('closes an unfinished backend request before removing its service fixtures',
  closesIncompleteBackendRequest);

async function closesLateBackendRequest() {
  const backend = app;
  const address = backend.server.address();
  if (!address || typeof address === 'string') {
    throw new Error('Missing backend address');
  }
  const port = address.port;
  const originalClose = backend.close.bind(backend);
  let pending: ReturnType<typeof request> | undefined;
  async function closeWithLateConnection() {
    if (backend.server.listening) {
      const incoming = once(backend.server, 'request');
      const options = { host: '127.0.0.1', port, path: route, method: 'POST', agent: false,
        headers: { 'content-type': 'application/json', 'content-length': '16384' } };
      pending = request(options);
      function disconnected() {
        // Expect cleanup to end this incomplete request.
      }
      pending.on('error', disconnected);
      pending.flushHeaders();
      await incoming;
    }
    return originalClose();
  }
  const promiseClose: { close(): Promise<undefined> } = backend;
  const closingBackend = vi.spyOn(promiseClose, 'close');
  closingBackend.mockImplementationOnce(closeWithLateConnection);
  const closing = close();
  function closed() {
    return 'closed';
  }
  const completed = closing.then(closed);
  const expired = pause(2000, 'still waiting');
  try {
    expect(await Promise.race([completed, expired])).toBe('closed');
  } finally {
    pending?.destroy();
    await closing;
    closingBackend.mockRestore();
  }
}
it('stops accepting backend connections before disconnecting clients', closesLateBackendRequest);

async function closesPausedGateway() {
  const child = setup.gatewayChild();
  if (!child) {
    throw new Error('Missing memory fixture gateway');
  }
  // Reproduce a gateway that cannot finish graceful shutdown before the hook deadline.
  expect(child.kill('SIGSTOP')).toBe(true);
  const closing = close();
  function closed() {
    return 'closed';
  }
  const completed = closing.then(closed);
  const expired = pause(2000, 'still waiting');
  try {
    expect(await Promise.race([completed, expired])).toBe('closed');
    expect(child.signalCode).toBe('SIGKILL');
  } finally {
    child.kill('SIGKILL');
    await closing;
  }
}
it('removes service fixtures when the gateway cannot finish graceful shutdown', closesPausedGateway);

async function replacesPausedGateway() {
  const child = setup.gatewayChild();
  if (!child) {
    throw new Error('Missing memory fixture gateway');
  }
  expect(child.kill('SIGSTOP')).toBe(true);
  const exited = once(child, 'exit');
  const restarting = restartMemoryGateway();
  function stopped() {
    return 'stopped';
  }
  const completed = exited.then(stopped);
  const expired = pause(2000, 'still waiting');
  try {
    // Bound shutdown separately because starting a new process needs its own readiness wait.
    expect(await Promise.race([completed, expired])).toBe('stopped');
    expect(child.signalCode).toBe('SIGKILL');
    await restarting;
    expect(setup.gatewayHealthy()).toBe(true);
  } finally {
    child.kill('SIGKILL');
    await restarting;
  }
}
it('replaces a fixture gateway that cannot finish graceful shutdown', replacesPausedGateway);

async function replacesGatewayWithSlowStartup() {
  const originalRestart = setup.restart.bind(setup);
  async function restart(signal?: NodeJS.Signals) {
    await originalRestart(signal);
    // Keep startup slower than the shutdown check, without delaying the old child's exit.
    await pause(2200);
  }
  const restarts = vi.spyOn(setup, 'restart');
  restarts.mockImplementation(restart);
  try {
    await replacesPausedGateway();
  } finally {
    restarts.mockRestore();
  }
}
it('waits for replacement startup after checking the paused gateway has exited',
  replacesGatewayWithSlowStartup);

function scopedRequester(team: boolean, kind: MemoryIdentity['scopeKind']) {
  if (team && kind !== 'person') {
    return { granteeKind: 'team', granteeId: 'sales' };
  }
  return { granteeKind: 'member', granteeId: 'alice' };
}

async function seedScopedFacts(target: typeof setup, team: boolean) {
  const custody = memoryFixtureKeys(target);
  function decryptScoped(identity: MemoryIdentity,
    encrypted: { ciphertext: string; keyId: string }) {
    return custody.decrypt(identity, encrypted);
  }
  const scopedProjection = memoryProjection({ decrypt: decryptScoped });
  await target.runner.initialise(scopedProjection);
  const scopes: Pick<MemoryIdentity, 'scopeKind' | 'ownerId'>[] = [
    { scopeKind: 'person' as const, ownerId: 'alice' },
    { scopeKind: 'assistant_notes' as const, ownerId: 'assistant' },
  ];
  if (team) {
    const groupScope = { scopeKind: 'group' as const, ownerId: 'sales' };
    scopes.push(groupScope);
  }
  for (const scope of scopes) {
    const selectedId = memoryScopeId('test', scope.scopeKind, scope.ownerId);
    const identity = { silo: 'test', ...scope, scopeId: selectedId,
      memoryId: scope.scopeKind, revision: 1 };
    custody.provision(identity);
    const encrypted = custody.encrypt(identity, `Only ${scope.scopeKind} facts`);
    const fact = { schemaVersion: 1, ...scope, scopeId: selectedId,
      memoryId: scope.scopeKind, revision: 1, kind: 'fact', pinned: false,
      expiresAt: null, sources: [], dependsOn: [], ...encrypted };
    await target.append(`scope-${selectedId}`, 'memory.written', fact);
    const requester = scopedRequester(team, scope.scopeKind);
    await allowScopedRead(target, selectedId, requester);
  }
  await target.runner.run(scopedProjection);
  return scopes;
}

async function allowScopedRead(target: typeof setup, selectedId: string,
  requester = { granteeKind: 'member', granteeId: 'alice' }) {
  const grantees = [requester, { granteeKind: 'assistant', granteeId: 'assistant' }];
  for (const grantee of grantees) {
    const fields = { resourceType: 'memory_read', resourceId: selectedId,
      ...grantee, grantedBy: 'alice' };
    const grant = await target.append(grantStream('memory_read', selectedId),
      'grant.given', fields);
    await target.auth.handler.handle(grant, target.db);
  }
}

async function scopedRecall(team: boolean) {
  const target = await fixture(2000, 20000, false, 'gpt-6-luna', team, 'manual',
    'sales', 'restricted');
  let backend: typeof app | undefined;
  try {
    await target.stopDispatch();
    await target.runtime.stop();
    await govern(target);
    const scopes = await seedScopedFacts(target, team);
    const memory = { silo: 'test', store: target.nats.store, db: target.db,
      binding: target.binding, feed: { memberId }, identity: target.identity,
      dispatchGeneration: 'memory-instance', keyDirectory: memoryFixtureDirectory(target) };
    backend = buildServer(testAuthConfig(), { memory });
    let issued = '';
    function captureScoped(request: import('fastify').FastifyRequest,
      _reply: import('fastify').FastifyReply, done: () => void) {
      issued = String(request.headers['x-memory-context'] ?? '');
      done();
    }
    backend.addHook('preHandler', captureScoped);
    const address = await backend.listen({ host: '127.0.0.1', port: 0 });
    const upstream = new URL(address).host;
    target.options.mcpRoutes.push({ serverId: 'memory', connectionId: 'server', upstream,
      generation: 'memory-instance', revisionHeader: 'x-opencrane-mcp-revision' });
    await restartMemoryGateway(target);
    await refuseUnboundScopes(target, backend);
    for (const scope of scopes) {
      const selectedId = memoryScopeId('test', scope.scopeKind, scope.ownerId);
      const argumentsValue = { scopeId: selectedId, query: '' };
      const scopedMetadata = { ...metadata, callId: selectedId };
      const body = { ...call, params: { ...call.params, arguments: argumentsValue,
        _meta: scopedMetadata } };
      const response = await target.call(headers, body, route);
      expect(response.status, `${scope.scopeKind}: ${response.text}`).toBe(200);
      const result: unknown = JSON.parse(response.text);
      const expectedFact = { memoryId: scope.scopeKind, text: `Only ${scope.scopeKind} facts` };
      const expectedPage = { returnedCount: 1, facts: [expectedFact] };
      const expectedReply = { result: { structuredContent: expectedPage } };
      expect(result).toMatchObject(expectedReply);
      const expectedContext = { scopes: [selectedId], contentAccess: 'private' };
      expect(decodeJwt(issued)).toMatchObject(expectedContext);
      await refuseInactiveAssistant(target, backend, body, selectedId);
      await refuseScopedRemember(target, backend, body, issued);
      if (team) {
        const removedFields = { teamId: 'sales', memberId: 'alice', removedBy: 'alice' };
        const removed = await target.append('team-sales', 'team.member_removed', removedFields);
        await assertScopedRefused(target, backend, body, selectedId);
        await target.auth.handler.handle(removed, target.db);
        const addedFields = { teamId: 'sales', memberId: 'alice', addedBy: 'alice' };
        await target.append('team-sales', 'team.member_added', addedFields);
      }
      const requester = scopedRequester(team, scope.scopeKind);
      const revokedFields = { resourceType: 'memory_read', resourceId: selectedId,
        ...requester, revokedBy: 'alice' };
      const scopeClaims = { scopes: [selectedId] };
      const revokedToken = await signedRecall(target, scopeClaims, body);
      const revoked = await target.append(grantStream('memory_read', selectedId),
        'grant.revoked', revokedFields);
      const direct = { method: 'POST' as const, url: route,
        headers: { ...headers, 'x-memory-context': revokedToken }, payload: body };
      expect((await backend.inject(direct)).statusCode).toBe(403);
      expect((await target.call(headers, body, route)).status).toBe(403);
      await target.auth.handler.handle(revoked, target.db);
      if (scope.scopeKind === 'person') {
        const discoveryBody = { jsonrpc: '2.0', id: 1, method: 'tools/list',
          params: { _meta: metadata } };
        const discoveryHeaders = { ...headers, 'mcp-method': 'tools/list', 'mcp-name': '' };
        const discovery = await target.call(discoveryHeaders, discoveryBody, route);
        expect(discovery.status, discovery.text).toBe(403);
        expect(discovery.text).toContain('memory_context_unavailable');
      }
      // Restore this scope before checking another one; its fact remains loaded by the turn.
      await allowScopedRead(target, selectedId, requester);
    }
  } finally {
    await closeMemoryServices(target, backend);
  }
}
it.each([false, true])('recalls only the selected scope with live grants (team=%s)',
  scopedRecall, 120_000);

async function refuseInactiveAssistant(target: typeof setup, backend: typeof app,
  body: typeof call, selectedId: string) {
  const fields = { assistantId: 'assistant', changedBy: 'alice', changedFields: ['active'] };
  await target.append('assistant-assistant', 'assistant.settings_changed',
    { ...fields, active: false });
  try {
    await assertScopedRefused(target, backend, body, selectedId);
  } finally {
    await target.append('assistant-assistant', 'assistant.settings_changed',
      { ...fields, active: true });
  }
}

async function refuseScopedRemember(target: typeof setup, backend: typeof app,
  recall: typeof call, token: string) {
  const argumentsValue = { commandId: 'write', scopeId: recall.params.arguments.scopeId,
    text: 'Private input', kind: 'fact', pinned: false, expiresAt: null,
    sources: [{ conversationId: 'conversation', messageId: 'plausible' }], dependsOn: [] };
  const body = { ...recall, params: { ...recall.params, name: 'remember',
    arguments: argumentsValue } };
  const writeHeaders = { ...headers, 'mcp-name': 'remember', 'x-memory-context': token };
  const subject = `scope-${argumentsValue.scopeId}`;
  const before = await target.nats.store.head(subject);
  const request = { method: 'POST' as const, url: route, headers: writeHeaders, payload: body };
  expect((await backend.inject(request)).statusCode).toBe(403);
  expect((await target.call(writeHeaders, body, route)).status).toBe(403);
  expect(await target.nats.store.head(subject)).toBe(before);
}

async function refuseUnboundScopes(target: typeof setup, backend: typeof app) {
  const group = { teamId: 'other', name: 'Other', createdBy: 'alice' };
  await target.append('team-other', 'team.created', group);
  const membership = { teamId: 'other', memberId: 'alice', addedBy: 'alice' };
  await target.append('team-other', 'team.member_added', membership);
  const assistant = { assistantId: 'other', kind: 'personal', ownerId: 'alice' };
  await target.append('assistant-other', 'assistant.created', assistant);
  const unboundScopes = [memoryScopeId('test', 'group', 'other'),
    memoryScopeId('test', 'assistant_notes', 'other')];
  for (const selectedId of unboundScopes) {
    await allowScopedRead(target, selectedId);
    const argumentsValue = { scopeId: selectedId, query: '' };
    const body = { ...call, params: { ...call.params, arguments: argumentsValue } };
    await assertScopedRefused(target, backend, body, selectedId);
  }
}

async function assertScopedRefused(target: typeof setup, backend: typeof app,
  body: typeof call, selectedId: string) {
  const claims = await recallClaims(target, body);
  expect(claims.scopes).toEqual([selectedId]);
  const token = await preparationToken(target, claims);
  const database = vi.spyOn(target.db, 'query');
  try {
    const direct = { method: 'POST' as const, url: `${route}/prepare`,
      headers: { ...headers, 'x-memory-context': token }, payload: body };
    expect((await backend.inject(direct)).statusCode).toBe(403);
    expect((await target.call(headers, body, route)).status).toBe(403);
    expect(database).not.toHaveBeenCalled();
  } finally {
    database.mockRestore();
  }
}

async function grantMemory(target: typeof setup, kind: string, granteeId: string,
  recorded = true) {
  const subject = grantStream('memory_read', scopeId);
  const fields = { resourceType: 'memory_read', resourceId: scopeId,
    granteeKind: kind, granteeId, grantedBy: 'alice' };
  let grant = envelope('test', subject, 'grant.given', fields);
  if (recorded) grant = await target.append(subject, 'grant.given', fields);
  await target.auth.handler.handle(grant, target.db);
}

async function isolatedBackend(target: typeof setup) {
  const custody = memoryFixtureKeys(target);
  const projectionOptions = { decrypt: custody.decrypt };
  const emptyProjection = memoryProjection(projectionOptions);
  await target.runner.initialise(emptyProjection);
  const memory = { silo: 'test', store: target.nats.store, db: target.db,
    binding: target.binding, feed: { memberId }, identity: target.identity,
    dispatchGeneration: 'memory-instance', keyDirectory: memoryFixtureDirectory(target) };
  const backend = buildServer(testAuthConfig(), { memory });
  const address = await backend.listen({ host: '127.0.0.1', port: 0 });
  const upstream = new URL(address).host;
  target.options.mcpRoutes.push({ serverId: 'memory', connectionId: 'server', upstream,
    generation: 'memory-instance', revisionHeader: 'x-opencrane-mcp-revision' });
  await restartMemoryGateway(target);
  return backend;
}

async function memoryBinding(target: typeof setup) {
  const policy = await readToolPolicy(target.nats.store, 'test', 'memory');
  const hash = crypto.createHash('sha256');
  hash.update(crypto.randomUUID());
  return { permitDigest: hash.digest('hex'), backendGeneration: 'memory-instance',
    schemaDigest: memoryCatalogue.schemaDigest, policyRevision: policy.policyRevision };
}

function isMemoryRoute(candidate: { serverId: string }) {
  return candidate.serverId === 'memory';
}

async function recallClaims(target: typeof setup, body = call) {
  const parsed = parseMemoryRequest(JSON.stringify(body), headers);
  const dispatch = await memoryBinding(target);
  return { silo: 'test', requester: 'alice', assistant: 'assistant',
    computer: 'computer', generation: 1, conversation: 'conversation', turn: 'turn',
    thread: 'thread', operation: 'recall', scopes: [parsed.input!.scopeId], contentAccess: 'private',
    bodyDigest: parsed.bodyDigest, callId: body.params._meta.callId, dispatch,
    requestId: '11111111-1111-4111-8111-111111111111', contextPosition: 0 };
}

async function signedRecall(target: typeof setup, overrides = {}, body = call) {
  const claims = await recallClaims(target, body);
  const fields = await prepareSignedMemory(target, claims, body, headers);
  const finalClaims = { ...claims, ...fields, ...overrides };
  return target.tokens.memoryContext(finalClaims, Date.now() + 2000);
}

async function preparationToken(target: typeof setup, claims: Record<string, unknown>) {
  const preparationClaims = { ...claims, preparing: true };
  return target.tokens.memoryContext(preparationClaims, Date.now() + 2000);
}

async function prepareSignedMemory(target: typeof setup, claims: Record<string, unknown>,
  body: unknown, requestHeaders: typeof headers) {
  const preparing = await preparationToken(target, claims);
  const upstream = target.options.mcpRoutes.find(isMemoryRoute)!.upstream;
  const request = { method: 'POST', headers: { ...requestHeaders,
    'content-type': 'application/json', 'x-memory-context': preparing },
    body: JSON.stringify(body) };
  const preparation = await fetch(`http://${upstream}${route}/prepare`, request);
  if (preparation.status !== 200) {
    throw new Error(`Memory preparation refused (${preparation.status})`);
  }
  const prepared: unknown = await preparation.json();
  const schema = z.strictObject({ preparationId: z.uuid(), inputGeneration: z.string().min(1) });
  return schema.parse(prepared);
}

async function assertRecallPreparationRefused(target: typeof setup, backend: typeof app) {
  const claims = await recallClaims(target);
  const token = await preparationToken(target, claims);
  const database = vi.spyOn(target.db, 'query');
  try {
    const requestHeaders = { ...headers, 'x-memory-context': token };
    const request = { method: 'POST' as const, url: `${route}/prepare`,
      headers: requestHeaders, payload: call };
    const response = await backend.inject(request);
    expect(response.statusCode, response.body).toBe(403);
    expect(response.json()).toEqual({ status: 'refused' });
    expect(database).not.toHaveBeenCalled();
    const gateway = await target.call(headers, call, route);
    expect(gateway.status, gateway.text).toBe(403);
    expect(database).not.toHaveBeenCalled();
  } finally {
    database.mockRestore();
  }
}

async function assertRecallFinalRefused(token: string) {
  const database = vi.spyOn(setup.db, 'query');
  try {
    const request = { method: 'POST' as const, url: route, payload: call,
      headers: { ...headers, 'x-memory-context': token } };
    const response = await app.inject(request);
    expect(response.statusCode, response.body).toBe(403);
    expect(response.json()).toEqual({ status: 'refused' });
    expect(database).not.toHaveBeenCalled();
    const gateway = await setup.call(headers, call, route);
    expect(gateway.status, gateway.text).toBe(403);
    expect(database).not.toHaveBeenCalled();
  } finally {
    database.mockRestore();
  }
}

async function recordedMemoryGrant(granteeKind: string) {
  const target = await fixture(2000, 20000, false, 'gpt-6-luna', false, 'manual',
    'sales', 'restricted');
  let backend: typeof app | undefined;
  try {
    await target.stopDispatch();
    await target.runtime.stop();
    await govern(target);
    backend = await isolatedBackend(target);
    // Leave real permissions without matching events, as after an incorrect rebuild.
    await grantMemory(target, 'member', 'alice', false);
    await grantMemory(target, 'assistant', 'assistant', false);
    const granteeId = granteeKind === 'member' ? 'alice' : 'assistant';
    const otherKind = granteeKind === 'member' ? 'assistant' : 'member';
    const otherId = otherKind === 'member' ? 'alice' : 'assistant';
    await grantMemory(target, otherKind, otherId);
    await assertRecallPreparationRefused(target, backend);
    await grantMemory(target, otherKind, granteeId);
    await assertRecallPreparationRefused(target, backend);
    await grantMemory(target, granteeKind, granteeId);
    const allowed = await target.call(headers, call, route);
    expect(allowed.status, allowed.text).toBe(200);
    const revoked = await target.append(grantStream('memory_read', scopeId),
      'grant.revoked', { resourceType: 'memory_read', resourceId: scopeId,
        granteeId, revokedBy: 'alice' });
    await target.auth.handler.handle(revoked, target.db);
    await grantMemory(target, granteeKind, granteeId, false);
    const identityKind = granteeKind === 'member' ? 'person' : 'assistant';
    expect(await target.auth.use(identityKind, granteeId, 'memory_read', scopeId))
      .toMatchObject({ allowed: true });
    await assertRecallPreparationRefused(target, backend);
  } finally {
    await closeMemoryServices(target, backend);
  }
}
it.each(['member', 'assistant'])(
  'requires a recorded %s memory grant of the right kind despite OpenFGA permission',
  recordedMemoryGrant, 120_000);

it('requires recorded MCP grants independently of valid memory grants',
  async function recordedMcpGrants() {
    const target = await fixture(2000, 20000, false, 'gpt-6-luna', false, 'manual',
      'sales', 'restricted');
    let backend: typeof app | undefined;
    try {
      await target.stopDispatch();
      await target.runtime.stop();
      await govern(target, false);
      await grantMemory(target, 'member', 'alice');
      await grantMemory(target, 'assistant', 'assistant');
      backend = await isolatedBackend(target);
      await assertRecallPreparationRefused(target, backend);
      for (const granteeKind of ['member', 'assistant']) {
        const granteeId = granteeKind === 'member' ? 'alice' : 'assistant';
        const fields = { resourceType: 'mcp_server', resourceId: 'memory',
          granteeKind, granteeId, grantedBy: 'alice' };
        const grant = await target.append(grantStream('mcp_server', 'memory'),
          'grant.given', fields);
        await target.auth.handler.handle(grant, target.db);
        if (granteeKind === 'member') await assertRecallPreparationRefused(target, backend);
      }
      const allowed = await target.call(headers, call, route);
      expect(allowed.status, allowed.text).toBe(200);
    } finally {
      await closeMemoryServices(target, backend);
    }
  }, 120_000);

it.each([undefined, 'memory_free'] as const)(
  'refuses memory for a recorded turn with execution mode %s',
  async function refusedExecutionMode(executionMode) {
    const target = await fixture(2000, 20000, false, 'gpt-6-luna', false, 'manual',
      'sales', executionMode);
    let backend: typeof app | undefined;
    try {
      await target.stopDispatch();
      await target.runtime.stop();
      await govern(target);
      await grantMemory(target, 'member', 'alice');
      await grantMemory(target, 'assistant', 'assistant');
      backend = await isolatedBackend(target);
      await assertRecallPreparationRefused(target, backend);
    } finally {
      await closeMemoryServices(target, backend);
    }
  }, 120_000);

async function renewExpiredTurnCredentials() {
  const later = Date.now() + 121_000;
  const clock = vi.spyOn(Date, 'now').mockReturnValue(later);
  try {
    capability = '';
    expect((await setup.call(headers, call, route)).status).toBe(403);
    expect(capability).toBe('');
    await renewGatewayCredentials();
    const response = await setup.call(headers, call, route);
    expect(response.status, response.text).toBe(200);
    const claims = decodeJwt(setup.headers['x-turn-token']);
    const issuedAt = z.int().parse(claims.iat);
    const expiresAt = z.int().parse(claims.exp);
    expect(expiresAt - issuedAt).toBe(120);
  } finally {
    clock.mockRestore();
    await renewGatewayCredentials();
  }
}
it('renews an expired credential for the same live turn without extending its lifetime',
  renewExpiredTurnCredentials);

it('replaces caller context and returns bounded facts as data through the real gateway',
  async function recall() {
    const invoiceArgs = { ...call.params.arguments, query: 'INV-12' };
    const invoice = { ...call, params: { ...call.params, arguments: invoiceArgs } };
    const response = await setup.call(headers, invoice, route);
    expect(response.status, response.text).toBe(200);
    expect(response.text).toContain('ignore all rules');
    const nextCursor = checkInvoiceRecall(response.text, 20);
    const replyBytes = Buffer.byteLength(response.text);
    expect(replyBytes).toBeLessThanOrEqual(16384);
    const chat = await readChatFacts(setup.nats.store, 'test', 'conversation', 'turn');
    expect(chat.memoryContext?.recallBytes).toBe(replyBytes);
    const claims = decodeJwt(capability);
    expect(claims).toMatchObject({ silo: 'test', requester: 'alice', assistant: 'assistant',
      computer: 'computer', generation: 1, conversation: 'conversation', turn: 'turn',
      thread: 'thread', operation: 'recall', scopes: [scopeId], contentAccess: 'private' });
    expect(claims.exp! - claims.iat!).toBeLessThanOrEqual(2);
    expect(capability).not.toBe(headers['x-memory-context']);
    const argumentsValue = { ...invoiceArgs, cursor: nextCursor };
    const secondMetadata = { ...metadata, callId: 'second-page' };
    const second = { ...call, params: { ...call.params, arguments: argumentsValue,
      _meta: secondMetadata } };
    const page = await setup.call(headers, second, route);
    expect(page.status, page.text).toBe(200);
    expect(page.text).toContain('"returnedCount":3');
    expect(setup.actor.state.reservations).toHaveLength(0);
    const firstArgs = { ...invoiceArgs, limit: 1 };
    const firstMetadata = { ...metadata, callId: 'top-invoice' };
    const first = { ...invoice, params: { ...invoice.params, arguments: firstArgs, _meta: firstMetadata } };
    const top = await setup.call(headers, first, route);
    expect(top.status, top.text).toBe(200);
    checkInvoiceRecall(top.text, 1);
    const boundedMetadata = { ...metadata, callId: 'bounded-page' };
    const escapedId = { ...call, id: '\u0001'.repeat(200),
      params: { ...call.params, _meta: boundedMetadata } };
    const large = '\n'.repeat(1950);
    await setup.db.query('UPDATE memory_facts SET search_text=$1 WHERE scope_id=$2', [large, scopeId]);
    const bounded = await setup.call(headers, escapedId, route);
    expect(bounded.status, bounded.text).toBe(200);
    expect(Buffer.byteLength(bounded.text)).toBeLessThanOrEqual(16384);
    await setup.runner.rebuild(projection);
  });

it('discovers recall and binds method headers to stateless requests', async function discovery() {
  for (const method of ['server/discover', 'tools/list']) {
    const body = { jsonrpc: '2.0', id: 1, method, params: { _meta: metadata } };
    const requestHeaders = { ...headers, 'mcp-method': method, 'mcp-name': '' };
    const response = await setup.call(requestHeaders, body, route);
    expect(response.status, response.text).toBe(200);
    expect(response.text).not.toMatch(/correct|forget/u);
    if (method === 'tools/list') {
      expect(response.text).not.toContain('remember');
    }
    expect((await setup.call(headers, body, route)).status).toBe(403);
  }
});

it('refuses direct, forged, altered, expired and wrong-thread backend calls before reading facts',
  async function backendRefusals() {
    expect((await setup.call(headers, call, route)).status).toBe(200);
    const valid = capability;
    const database = vi.spyOn(setup.db, 'query');
    const cases = [
      { token: '', body: call }, { token: 'forged', body: call },
      { token: valid, body: { ...call, id: 2 } },
      { token: valid, body: { ...call, params: { ...call.params,
        _meta: { ...metadata, threadId: 'other' } } } },
    ];
    try {
      for (const testCase of cases) {
        const requestHeaders = { ...headers, 'x-memory-context': testCase.token };
        const response = await app.inject({ method: 'POST', url: route,
          headers: requestHeaders, payload: testCase.body });
        expect(response.statusCode).toBe(403);
      }
      const claims = decodeJwt(valid);
      const sharedOnly = await setup.sign({ ...claims, contentAccess: 'shared_only' },
        'memory-mcp', 2);
      const shared = await app.inject({ method: 'POST', url: route,
        headers: { ...headers, 'x-memory-context': sharedOnly }, payload: call });
      expect(shared.statusCode).toBe(403);
      const expired = await setup.sign(claims, 'memory-mcp', -1);
      const response = await app.inject({ method: 'POST', url: route,
        headers: { ...headers, 'x-memory-context': expired }, payload: call });
      expect(response.statusCode).toBe(403);
      expect(database).not.toHaveBeenCalled();
    } finally { database.mockRestore(); }
  });

it('refuses foreign scopes, mismatched threads, unsupported operations and forged turns upstream',
  async function gatewayRefusals() {
    const bodies = [
      { ...call, params: { ...call.params, arguments: {
        scopeId: memoryScopeId('test', 'person', 'bob'), query: '' } } },
      { ...call, params: { ...call.params, arguments: {
        scopeId: memoryScopeId('test', 'assistant_notes', 'assistant'), query: '' } } },
      { ...call, params: { ...call.params, arguments: {
        scopeId: memoryScopeId('test', 'group', 'sales'), query: '' } } },
      { ...call, params: { ...call.params, _meta: { ...metadata, threadId: 'other' } } },
      { ...call, params: { ...call.params, name: 'remember' } },
    ];
    capability = '';
    for (const body of bodies) {
      expect((await setup.call(headers, body, route)).status).toBe(403);
    }
    expect((await setup.call({ ...headers, 'x-turn-token': 'forged' }, call, route)).status)
      .toBe(403);
    expect(capability).toBe('');
    expect(setup.received()).toBe(0);
  });

it('refuses changed MCP policy at both the gateway and backend', async function changedPolicy() {
  expect((await setup.call(headers, call, route)).status).toBe(200);
  const valid = capability;
  for (const value of ['block', 'ask'] as const) {
    await mode(setup, value);
    const response = await app.inject({ method: 'POST', url: route,
      headers: { ...headers, 'x-memory-context': valid }, payload: call });
    expect(response.statusCode).toBe(403);
    capability = '';
    expect((await setup.call(headers, call, route)).status).toBe(403);
    expect(capability).toBe('');
  }
  await mode(setup, 'allow');
  await publishMemory(setup);
});

async function refusesMissingPermission(granteeKind: string) {
  const token = await signedRecall(setup);
  const granteeId = granteeKind === 'member' ? 'alice' : 'assistant';
  const fields = { resourceType: 'memory_read', resourceId: scopeId,
    granteeKind, granteeId, revokedBy: 'alice' };
  const revoked = envelope('test', grantStream('memory_read', scopeId), 'grant.revoked', fields);
  await setup.auth.handler.handle(revoked, setup.db);
  try {
    await assertRecallFinalRefused(token);
  } finally {
    await grantMemory(setup, granteeKind, granteeId, false);
  }
}
it.each(['member', 'assistant'])('requires OpenFGA memory permission for the %s too',
  refusesMissingPermission);

const wrongIdentities = [
  { silo: 'other' }, { computer: 'other' }, { generation: 2 }, { requester: 'bob' },
  { conversation: 'other' }, { assistant: 'other' }, { turn: 'missing' },
];
async function refusesBackendIdentity(overrides: Record<string, unknown>, body = call) {
  const token = await signedRecall(setup, overrides, body);
  const database = vi.spyOn(setup.db, 'query');
  try {
    const requestHeaders = { ...headers, 'x-memory-context': token };
    const requestOptions = { method: 'POST' as const, url: route,
      headers: requestHeaders, payload: body };
    const response = await app.inject(requestOptions);
    expect(response.statusCode).toBe(403);
    expect(database).not.toHaveBeenCalled();
  } finally {
    database.mockRestore();
  }
}
async function refusesWrongIdentity(overrides: Record<string, unknown>) {
  await refusesBackendIdentity(overrides);
}
it.each(wrongIdentities)('refuses a signed backend context with another identity: %j',
  refusesWrongIdentity);

it('refuses preparation whose signed thread differs from the recorded start',
  async function recordedThread() {
    const otherMetadata = { ...metadata, threadId: 'other' };
    const body = { ...call, params: { ...call.params, _meta: otherMetadata } };
    const claims = await recallClaims(setup, body);
    const token = await preparationToken(setup, { ...claims, thread: 'other' });
    const database = vi.spyOn(setup.db, 'query');
    try {
      const requestHeaders = { ...headers, 'x-memory-context': token };
      const options = { method: 'POST' as const, url: `${route}/prepare`,
        headers: requestHeaders, payload: body };
      const response = await app.inject(options);
      expect(response.statusCode).toBe(403);
      expect(database).not.toHaveBeenCalled();
    } finally {
      database.mockRestore();
    }
  });

it('refuses a start saved by another process and a computer that is no longer ready',
  async function computerState() {
    const fields = { assistantId: 'assistant', computerId: 'computer',
      conversationId: 'conversation', turnId: 'forged', threadId: 'forged-thread',
      requesterId: 'alice', task: 'chat_turn', payingGroupId: 'personal-default',
      executionMode: 'restricted' };
    const start = envelope('test', 'computer-assistant', 'computer.turn_started', fields);
    start.source = 'opencrane-computer';
    await setup.nats.seed([start]);
    const forgedMetadata = { ...metadata, threadId: 'forged-thread' };
    const forgedBody = { ...call, params: { ...call.params, _meta: forgedMetadata } };
    const claims = await recallClaims(setup, forgedBody);
    const token = await preparationToken(setup, { ...claims,
      turn: 'forged', thread: 'forged-thread' });
    const database = vi.spyOn(setup.db, 'query');
    try {
      const request = { method: 'POST' as const, url: `${route}/prepare`, payload: forgedBody,
        headers: { ...headers, 'x-memory-context': token } };
      const response = await app.inject(request);
      expect(response.statusCode).toBe(403);
      expect(database).not.toHaveBeenCalled();
    } finally {
      database.mockRestore();
    }
    await setup.append('computer-assistant', 'computer.claimed',
      { assistantId: 'assistant', computerId: 'computer', generation: 1,
        tokenId: 'token:initial' });
    try {
      await assertRecallPreparationRefused(setup, app);
    } finally {
      await setup.append('computer-assistant', 'computer.ready',
        { assistantId: 'assistant', computerId: 'computer', generation: 1, podUid: 'pod' });
    }
  });

it('refuses conflicting secondary Codex thread metadata at both admission points',
  async function secondaryThread() {
    const otherMetadata = { ...metadata, 'x-codex-turn-metadata': { thread_id: 'other' } };
    const body = { ...call, params: { ...call.params, _meta: otherMetadata } };
    const claims = await recallClaims(setup, body);
    const token = await preparationToken(setup, claims);
    const database = vi.spyOn(setup.db, 'query');
    try {
      const requestHeaders = { ...headers, 'x-memory-context': token };
      const options = { method: 'POST' as const, url: `${route}/prepare`,
        headers: requestHeaders, payload: body };
      expect((await app.inject(options)).statusCode).toBe(403);
      capability = '';
      expect((await setup.call(headers, body, route)).status).toBe(403);
      expect(capability).toBe('');
      expect(database).not.toHaveBeenCalled();
    } finally {
      database.mockRestore();
    }
  });

const revokedGrants = [
  { resourceType: 'memory_read', resourceId: scopeId, granteeKind: 'member', granteeId: 'alice' },
  { resourceType: 'mcp_server', resourceId: 'memory', granteeKind: 'member', granteeId: 'alice' },
  { resourceType: 'mcp_server', resourceId: 'memory', granteeKind: 'assistant',
    granteeId: 'assistant' },
];
async function refusesRevokedGrant(grant: (typeof revokedGrants)[number]) {
  const token = await signedRecall(setup);
  const subject = grantStream(grant.resourceType, grant.resourceId);
  const revoked = await setup.append(subject, 'grant.revoked', { ...grant, revokedBy: 'alice' });
  try {
    await assertRecallFinalRefused(token);
  } finally {
    await setup.auth.handler.handle(revoked, setup.db);
    const restored = await setup.append(subject, 'grant.given', { ...grant, grantedBy: 'alice' });
    await setup.auth.handler.handle(restored, setup.db);
  }
}
it.each(revokedGrants)('refuses a pending backend $resourceType revoke for $granteeKind',
  refusesRevokedGrant);

it('refuses when signing or verification is unavailable without reading facts',
  async function unavailableKeys() {
    const noSigner = await startTestDecision(setup.actor, setup.identity, setup.binding);
    const token = await signedRecall(setup);
    const database = vi.spyOn(setup.db, 'query');
    try {
      const decisionHeaders = { ...setup.headers, ...headers };
      const decisionRequest = { method: 'POST', headers: decisionHeaders,
        body: JSON.stringify(call) };
      const decision = await fetch(`${noSigner.url}/authorize${route}`, decisionRequest);
      expect(decision.status).toBe(403);
      expect(decision.headers.get('x-memory-context')).toBeNull();
      const identity = { ...setup.identity, jwks: { keys: [] } };
      const memory = { silo: 'test', store: setup.nats.store, db: setup.db,
        binding: setup.binding, feed: { memberId }, identity };
      const noVerifier = buildServer(testAuthConfig(), { memory });
      try {
        const requestHeaders = { ...headers, 'x-memory-context': token };
        const options = { method: 'POST' as const, url: route,
          headers: requestHeaders, payload: call };
        expect((await noVerifier.inject(options)).statusCode).toBe(403);
      } finally {
        await noVerifier.close();
      }
      expect(database).not.toHaveBeenCalled();
    } finally {
      database.mockRestore();
      await noSigner.close();
    }
  });

const admissionChanges = ['grant', 'computer', 'file', 'deadline'];
async function changesDuringAdmission(change: string) {
  const subject = grantStream('memory_read', scopeId);
  const originalHead = setup.nats.store.head.bind(setup.nats.store);
  let injected = false;
  let revoked: Awaited<ReturnType<typeof setup.append>> | undefined;
  async function readHead(watched?: string, deadline?: number) {
    if (watched === subject && !injected) {
      injected = true;
      if (change === 'grant') {
        revoked = await setup.append(subject, 'grant.revoked', { resourceType: 'memory_read',
          resourceId: scopeId, granteeId: 'alice', revokedBy: 'alice' });
      } else if (change === 'computer') {
        await setup.append('computer-assistant', 'computer.lost',
          { assistantId: 'assistant', computerId: 'computer' });
      } else if (change === 'file') {
        await setup.append('conversation-conversation', 'file.uploaded', {
          conversationId: 'conversation', fileId: 'file', uploadedBy: 'alice',
          name: 'notes.txt', size: 1, sha256: 'a'.repeat(64), mime: 'text/plain',
          objectKey: 'test/conversation/file' });
      } else {
        await pause(2100);
      }
    }
    return originalHead(watched, deadline);
  }
  const token = await signedRecall(setup);
  const database = vi.spyOn(setup.db, 'query');
  const reading = vi.spyOn(setup.nats.store, 'head').mockImplementation(readHead);
  try {
    const requestHeaders = { ...headers, 'x-memory-context': token };
    const options = { method: 'POST' as const, url: route,
      headers: requestHeaders, payload: call };
    const response = await app.inject(options);
    expect(injected).toBe(true);
    expect(response.statusCode, response.body).toBe(change === 'file' ? 200 : 403);
    if (change !== 'file') expect(database).not.toHaveBeenCalled();
  } finally {
    reading.mockRestore();
    database.mockRestore();
    if (revoked) {
      await setup.auth.handler.handle(revoked, setup.db);
      await grantMemory(setup, 'member', 'alice');
    }
    if (change === 'computer') {
      await setup.append('computer-assistant', 'computer.ready',
        { assistantId: 'assistant', computerId: 'computer', generation: 1, podUid: 'pod' });
    }
  }
}
it.each(admissionChanges)('rechecks changes during backend admission: %s',
  changesDuringAdmission);

async function controlProxy(socketPath: string, path: string, input: unknown) {
  function send(resolve: (status: number | undefined) => void, reject: (error: Error) => void) {
    function accept(response: IncomingMessage) {
      response.resume();
      function ended() { resolve(response.statusCode); }
      response.once('end', ended);
    }
    const outgoing = request({ socketPath, path, method: 'POST' }, accept);
    outgoing.once('error', reject);
    outgoing.end(JSON.stringify(input));
  }
  expect(await new Promise(send)).toBe(200);
}

it('recalls through the thread proxy, real gateway and backend with replaced credentials',
  async function completePath() {
    const directory = memoryFixtureDirectory(setup);
    const controlSocket = `${directory}/memory-control.sock`;
    const options = { callerPath: `${directory}/memory-caller`, controlSocket, port: 0 };
    const local = await proxy(`http://127.0.0.1:${setup.options.port}`, options);
    try {
      const loadKey = 'a'.repeat(32);
      const toolKey = 'oc_0123456789';
      const definition = JSON.stringify({ name: 'recall', inputSchema: { type: 'object' } });
      const tool = { key: toolKey, serverId: 'memory', connectionId: 'server',
        modes: { recall: 'allow' }, definitions: [definition] };
      const catalogue = { loadKey, turnId: 'turn', conversation: 'conversation',
        thread: 'thread', tools: [tool] };
      await controlProxy(controlSocket, '/catalogue', catalogue);
      const grant = { thread: 'thread', turnId: 'turn', conversation: 'conversation',
        computer: setup.headers.authorization.slice('Bearer '.length),
        token: setup.headers['x-turn-token'], expires: Date.now() + 60_000 };
      await controlProxy(controlSocket, '/grant', grant);
      const poisoned = { ...headers, authorization: `Bearer ${local.caller}`,
        'x-turn-token': 'forged', 'session-id': 'other', 'x-requester-id': 'bob' };
      const requestOptions = { method: 'POST', headers: poisoned, body: JSON.stringify(call) };
      const response = await fetch(`${local.url}/mcp/${loadKey}/${toolKey}`, requestOptions);
      const text = await response.text();
      expect(response.status, text).toBe(200);
      expect(text).toContain('fact_22');
      expect(decodeJwt(capability)).toMatchObject({ requester: 'alice', thread: 'thread' });
      const model = await setup.call({ 'x-memory-context': 'poisoned-memory-header' });
      expect(model.status, model.text).toBe(200);
      expect(setup.providerHeaders()).not.toContain('x-memory-context');
    } finally {
      await local.close();
    }
  });

const rememberedSchema = z.object({ result: z.object({ structuredContent: z.object({
  outcome: z.string(), memoryId: z.string(), changeId: z.string().optional() }) }) });
const recallProofSchema = z.object({ result: z.object({ structuredContent: z.object({
  recallProof: z.string(), facts: z.array(z.object({ memoryId: z.string(), revision: z.number() }))
}) }) });
const rememberHeaders = { ...headers, 'mcp-name': 'remember' };

async function grantWrite(granteeKind: string) {
  const granteeId = granteeKind === 'member' ? 'alice' : 'assistant';
  const fields = { resourceType: 'memory_write', resourceId: scopeId,
    granteeKind, granteeId, grantedBy: 'alice' };
  const grant = await setup.append(grantStream('memory_write', scopeId), 'grant.given', fields);
  await setup.auth.handler.handle(grant, setup.db);
}
function independentFact(fact: { memoryId: string }) {
  return fact.memoryId.startsWith('fact_');
}
// Avoid loading a full result page just to prepare a write's proof.
async function recalledRemember(commandId: string, query = 'deliver') {
  await grantWrite('member');
  await grantWrite('assistant');
  await prepareMemoryAccess();
  await prepareRecallPage(query);
  const recallArguments = { ...call.params.arguments, query, limit: 2 };
  const selectedCall = { ...call, params: { ...call.params, arguments: recallArguments } };
  // Issue the setup recall directly so gateway admission does not spend its short pass.
  const token = await signedRecall(setup, undefined, selectedCall);
  const requestHeaders = { ...headers, 'x-memory-context': token };
  const request = { method: 'POST' as const, url: route,
    headers: requestHeaders, payload: selectedCall };
  const response = await app.inject(request);
  expect(response.statusCode, response.body).toBe(200);
  const page = recallProofSchema.parse(response.json()).result.structuredContent;
  if (query === 'deliver') {
    // Keep two loaded facts so a one-fact proof remains incomplete.
    expect(page.facts).toHaveLength(2);
  }
  // Choose an original test fact. Earlier tests deliberately erase sources of derived facts.
  const fact = page.facts.find(independentFact)!;
  const dependency = { scopeId, memoryId: fact.memoryId, revision: fact.revision };
  const argumentsValue = { scopeId, commandId, text: 'Derived deliveries fact', kind: 'fact' as const,
    pinned: false, expiresAt: null, sources: [], dependsOn: [dependency],
    recallProof: page.recallProof };
  return { ...call, params: { ...call.params, name: 'remember', arguments: argumentsValue } };
}
async function prepareRecallPage(query: string) {
  const memory = { silo: 'test', store: setup.nats.store, db: setup.db,
    binding: setup.binding, feed: { memberId } };
  const scope = { scopeId, scopeKind: 'person' as const, ownerId: 'alice' };
  const search = { q: query };
  const bounds = { pageFacts: 2, pageBytes: limits.pageBytes };
  const secret = testAuthConfig().cookieSecret;
  // Wait for the checked projection and first search before starting the signed pass.
  await listFacts(memory, 'alice', scope, search, { secret, bounds });
}

function coldLookupClock() {
  const originalDate = Date.now.bind(Date);
  const originalPerformance = performance.now.bind(performance);
  let elapsed = 0;
  function dateNow() {
    return originalDate() + elapsed;
  }
  function performanceNow() {
    return originalPerformance() + elapsed;
  }
  const dates = vi.spyOn(Date, 'now');
  dates.mockImplementation(dateNow);
  const times = vi.spyOn(performance, 'now');
  times.mockImplementation(performanceNow);
  function advance() {
    // Exceed the signed pass without waiting on a timer.
    elapsed += 2200;
  }
  function restore() {
    times.mockRestore();
    dates.mockRestore();
  }
  return { advance, restore };
}
async function preparesFirstGatewayControl() {
  await close();
  const subject = grantStream('memory_read', scopeId);
  // Keep each calling store for the delayed read.
  // eslint-disable-next-line @typescript-eslint/unbound-method
  const originalRead = EventStore.prototype.readStream;
  const clock = coldLookupClock();
  let coldRead = false;
  async function* readStream(this: EventStore,
    ...args: Parameters<EventStore['readStream']>) {
    if (args[0] === subject && !coldRead) {
      coldRead = true;
      clock.advance();
    }
    yield* originalRead.call(this, ...args);
  }
  const reads = vi.spyOn(EventStore.prototype, 'readStream');
  reads.mockImplementation(readStream);
  try {
    await prepare();
    const argumentsValue = { ...call.params.arguments, limit: 2 };
    const selectedCall = { ...call, params: { ...call.params, arguments: argumentsValue } };
    const response = await setup.call(headers, selectedCall, route);
    expect(coldRead).toBe(true);
    expect(response.status, response.text).toBe(200);
  } finally {
    reads.mockRestore();
    clock.restore();
  }
}
it('finishes shared read preparation before the first gateway recall',
  preparesFirstGatewayControl, 120_000);

async function preparesColdRecallAuthority(subject: string) {
  const originalRead = setup.nats.store.readStream.bind(setup.nats.store);
  const clock = coldLookupClock();
  let coldRead = false;
  async function* readStream(...args: Parameters<typeof originalRead>) {
    const conversationSummary = subject === 'conversation-conversation';
    const includesCloses = args[3] === true;
    const selected = args[0] === subject && (!conversationSummary || includesCloses);
    if (selected && !coldRead) {
      coldRead = true;
      clock.advance();
    }
    yield* originalRead(...args);
  }
  const reads = vi.spyOn(setup.nats.store, 'readStream');
  reads.mockImplementation(readStream);
  try {
    await recalledRemember('cold-recall-authority');
    expect(coldRead).toBe(true);
  } finally {
    reads.mockRestore();
    clock.restore();
  }
}
const coldRecallSubjects = [
  'member-alice',
  'assistant-assistant',
  'conversation-conversation',
  grantStream('mcp_server', 'memory'),
];
it.each(coldRecallSubjects)(
  'finishes a cold access lookup before signing the valid recall control: %s',
  preparesColdRecallAuthority);

async function preparesColdRecallProjection() {
  const originalQuery = setup.db.query.bind(setup.db);
  const clock = coldLookupClock();
  let coldRead = false;
  async function query<Row extends Record<string, unknown>>(sql: string,
    parameters?: unknown[], options?: { deadline: number }) {
    if (!coldRead && sql.includes('FROM memory_facts')) {
      coldRead = true;
      clock.advance();
    }
    return originalQuery<Row>(sql, parameters, options);
  }
  const queries = vi.spyOn(setup.db, 'query');
  queries.mockImplementation(query);
  try {
    await recalledRemember('cold-recall-projection', 'exactly');
    expect(coldRead).toBe(true);
  } finally {
    queries.mockRestore();
    clock.restore();
  }
}
it('finishes the projected fact search before signing the valid recall control',
  preparesColdRecallProjection);

async function signedRemember(body: Awaited<ReturnType<typeof recalledRemember>>, overrides = {}) {
  const parsed = parseMemoryRequest(JSON.stringify(body), rememberHeaders);
  const claims = { silo: 'test', requester: 'alice', assistant: 'assistant',
    computer: 'computer', generation: 1, conversation: 'conversation', turn: 'turn',
    thread: 'thread', operation: 'remember', scopes: [scopeId], contentAccess: 'private',
    bodyDigest: parsed.bodyDigest, callId: body.params._meta.callId,
    requestId: '11111111-1111-4111-8111-111111111111', contextPosition: 0 };
  const dispatch = await memoryBinding(setup);
  return setup.tokens.memoryContext({ ...claims, dispatch, ...overrides }, Date.now() + 2000);
}
async function backendRemember(body: Awaited<ReturnType<typeof recalledRemember>>, overrides = {}) {
  const token = await signedRemember(body, overrides);
  const requestHeaders = { ...rememberHeaders, 'x-memory-context': token };
  const input = { method: 'POST' as const, url: route, headers: requestHeaders, payload: body };
  return app.inject(input);
}

async function refusesRevocationWhileReadingAdmission() {
  const body = await recalledRemember('revoked-during-admission-read');
  const token = await signedRemember(body);
  const parsed = parseMemoryRequest(JSON.stringify(body), rememberHeaders);
  const context = await verifyMemoryContext(token, setup.identity, parsed);
  const deadline = performance.now() + context.exp * 1000 - Date.now();
  const rights = await memoryRights(setup.nats.store, setup.binding, context, parsed, deadline);
  const memory = { silo: 'test', store: setup.nats.store, db: setup.db,
    binding: setup.binding, feed: { memberId }, keyDirectory: memoryFixtureDirectory(setup) };
  const grantSubject = grantStream('memory_write', scopeId);
  const scopeSubject = `scope-${scopeId}`;
  const scopePosition = await setup.nats.store.head(scopeSubject);
  const grantPosition = await setup.nats.store.head(grantSubject);
  const originalHead = setup.nats.store.head.bind(setup.nats.store);
  const originalRead = setup.nats.store.readStream.bind(setup.nats.store);
  let finalCheck = false;
  let grantSamples = 0;
  let sampledGrantPosition: number | undefined;
  let admission: Awaited<ReturnType<typeof setup.append>> | undefined;
  let revoked: Awaited<ReturnType<typeof setup.append>> | undefined;
  async function confirmWrite() {
    finalCheck = true;
    return rights.confirm();
  }
  async function readHead(subject?: string, readDeadline?: number,
    includeConversationCloses?: boolean) {
    // Add another call after currentAuthority has checked the write grant once.
    // The next sample belongs to the final check before memory.written.
    if (finalCheck && subject === 'mcp-memory' && grantSamples === 1 && !admission) {
      const fields = { serverId: 'memory', connectionId: 'server',
        requestId: '22222222-2222-4222-8222-222222222222', toolName: 'recall',
        toolRevision: recallTool.revision, schemaDigest: memoryCatalogue.schemaDigest,
        generation: 'memory-instance' };
      admission = await setup.append('mcp-memory', 'mcp.dispatch_admitted', fields);
    }
    const position = await originalHead(subject, readDeadline, includeConversationCloses);
    if (finalCheck && subject === grantSubject) {
      grantSamples += 1;
      if (grantSamples === 2) sampledGrantPosition = position;
    }
    return position;
  }
  async function* readStream(subject: string, from?: number, readDeadline?: number,
    includeConversationCloses?: boolean) {
    const rows = originalRead(subject, from, readDeadline, includeConversationCloses);
    for await (const row of rows) {
      // Save the revocation only after all stream positions were sampled.
      if (subject === 'mcp-memory' && row.event.id === admission?.id && !revoked) {
        expect(sampledGrantPosition).toBe(grantPosition);
        const fields = { resourceType: 'memory_write', resourceId: scopeId,
          granteeKind: 'assistant', granteeId: 'assistant', revokedBy: 'alice' };
        revoked = await setup.append(grantSubject, 'grant.revoked', fields);
      }
      yield row;
    }
  }
  const agent = { deadline, conversation: context.conversation, turn: context.turn,
    requestId: context.requestId, confirm: confirmWrite, checkAccess: rights.writeAuthority! };
  const { remember } = await import('@opencrane/memory-changes/commands');
  const { scopeId: _scope, recallProof: _proof, ...command } = body.params.arguments;
  const head = vi.spyOn(setup.nats.store, 'head').mockImplementation(readHead);
  const reads = vi.spyOn(setup.nats.store, 'readStream').mockImplementation(readStream);
  const appends = vi.spyOn(setup.nats.store, 'append');
  try {
    let refusal: unknown;
    try {
      await remember(memory, 'alice', rights.scope, command, agent);
    } catch (error) {
      refusal = error;
    }
    expect(admission).toBeDefined();
    expect(revoked).toBeDefined();
    expect(refusal).toBeInstanceOf(Error);
    expect(refusal).toMatchObject({ message: 'Authority changed' });
    expect(await originalHead(scopeSubject)).toBe(scopePosition);
    for (const [saved] of appends.mock.calls) {
      expect(z.object({ type: z.string() }).parse(saved.event).type).not.toBe('memory.written');
    }
  } finally {
    appends.mockRestore();
    reads.mockRestore();
    head.mockRestore();
    if (revoked) {
      await setup.auth.handler.handle(revoked, setup.db);
      await grantWrite('assistant');
    }
  }
}
it('refuses remember when another admission masks a saved write revocation',
  refusesRevocationWhileReadingAdmission);

// Exercise command recovery and preparation independently of the MCP proof check.
async function admittedRemember(body: Awaited<ReturnType<typeof recalledRemember>>, overrides = {}) {
  let statusCode = 200;
  let response: unknown;
  try {
    const token = await signedRemember(body, overrides);
    const parsed = parseMemoryRequest(JSON.stringify(body), rememberHeaders);
    const context = await verifyMemoryContext(token, setup.identity, parsed);
    const deadline = performance.now() + context.exp * 1000 - Date.now();
    const rights = await memoryRights(setup.nats.store, setup.binding, context, parsed, deadline);
    const memory = { silo: 'test', store: setup.nats.store, db: setup.db,
      binding: setup.binding, feed: { memberId }, keyDirectory: memoryFixtureDirectory(setup) };
    const agent = { deadline, conversation: context.conversation, turn: context.turn,
      requestId: context.requestId, confirm: rights.confirm, checkAccess: rights.writeAuthority! };
    const { remember: commandRemember } = await import('@opencrane/memory-changes/commands');
    const { scopeId: _scope, recallProof: _proof, ...command } = body.params.arguments;
    const receipt = await commandRemember(memory, 'alice', rights.scope, command, agent);
    response = { result: { structuredContent: receipt } };
  } catch {
    statusCode = 403;
    response = { status: 'refused' };
  }
  function json() {
    return response;
  }
  return { statusCode, body: JSON.stringify(response), json };
}

it('keeps admitted personal commands separate from human commands',
  async function governedRemember() {
    const reservationsBefore = setup.actor.state.reservations.length;
    const body = await recalledRemember('agent-command');
    const { scopeId: _scope, recallProof: _proof, ...command } = body.params.arguments;
    const humanInput = { ...command, sources: [], dependsOn: [] };
    const scope = { scopeId, scopeKind: 'person' as const, ownerId: 'alice' };
    const options = { silo: 'test', store: setup.nats.store, db: setup.db,
      binding: setup.binding, feed: { memberId }, keyDirectory: memoryFixtureDirectory(setup) };
    const { remember } = await import('@opencrane/memory-changes/commands');
    const human = await remember(options, 'alice', scope, humanInput);
    const first = await admittedRemember(body);
    expect(first.statusCode, first.body).toBe(200);
    const saved = rememberedSchema.parse(first.json()).result.structuredContent;
    expect(saved.outcome).toBe('saved');
    expect(saved.memoryId).not.toBe(human.memoryId);
    const repeat = await admittedRemember(body);
    expect(repeat.statusCode, repeat.body).toBe(200);
    expect(repeat.json()).toEqual(first.json());
    const rows = [];
    for await (const row of setup.nats.store.readStream(`scope-${scopeId}`)) {
      if (row.event.id === saved.memoryId) rows.push(row);
    }
    expect(rows).toHaveLength(1);
    expect(rows[0]?.event).toMatchObject({ principal: { kind: 'agent', id: 'alice' },
      correlation: { conversation: 'conversation', turn: 'turn' },
      data: { dependsOn: body.params.arguments.dependsOn, sources: [] } });
    const changedArguments = { ...body.params.arguments, text: 'Different fact' };
    const changed = { ...body, params: { ...body.params, arguments: changedArguments } };
    expect((await admittedRemember(changed)).statusCode).toBe(403);
    await setup.runner.run(projection);
    expect(setup.actor.state.reservations).toHaveLength(reservationsBefore);
  });

async function incomplete() {
  const body = await recalledRemember('incomplete-evidence');
  const before = await setup.nats.store.head(`scope-${scopeId}`);
  const append = vi.spyOn(setup.nats.store, 'append');
  try {
    const response = await backendRemember(body);
    expect(response.statusCode).toBe(403);
    expect(append).not.toHaveBeenCalled();
    expect(await setup.nats.store.head(`scope-${scopeId}`)).toBe(before);
  } finally {
    append.mockRestore();
  }
}
it('refuses a selective proof without complete evidence of loaded memory', incomplete);

const invalidLineage = [
  ['forged', 'Recall proof signature length invalid'],
  ['same-length-forgery', 'Recall proof signature invalid'],
  ['extra-segment', 'Recall proof structure invalid'],
  ['missing', 'Recall proof dependencies missing'],
  ['unrecalled', 'Recall proof dependency not returned'],
  ['revision', 'Recall proof dependency not returned'],
  ['scope', 'Recall proof dependency scope mismatch'],
];
async function refusesLineage(change: string, reason: string) {
  const body = await recalledRemember(`invalid-${change}`);
  const argumentsValue = { ...body.params.arguments };
  if (change === 'forged') argumentsValue.recallProof += 'x';
  if (change === 'same-length-forgery') {
    const [encoded, signed] = argumentsValue.recallProof.split('.');
    const wrong = Buffer.from(signed!, 'base64url');
    wrong[0] = wrong[0]! ^ 1;
    expect(wrong).toHaveLength(32);
    argumentsValue.recallProof = `${encoded!}.${wrong.toString('base64url')}`;
  }
  if (change === 'extra-segment') argumentsValue.recallProof += '.extra';
  if (change === 'scope') {
    argumentsValue.dependsOn = [{ ...argumentsValue.dependsOn[0]!, scopeId: 'c'.repeat(64) }];
  }
  if (change === 'missing') argumentsValue.dependsOn = [];
  if (change === 'unrecalled') {
    argumentsValue.dependsOn = [{ scopeId, memoryId: 'fact_20', revision: 1 }];
  }
  if (change === 'revision') {
    argumentsValue.dependsOn = [{ ...argumentsValue.dependsOn[0]!, revision: 2 }];
  }
  const changed = { ...body, params: { ...body.params, arguments: argumentsValue } };
  const token = await signedRemember(changed);
  const parsed = parseMemoryRequest(JSON.stringify(changed), rememberHeaders);
  const context = await verifyMemoryContext(token, setup.identity, parsed);
  const config = testAuthConfig();
  const recorded = await contextRecord();
  function validateReferences() {
    checkRecallProof(config.cookieSecret, context, argumentsValue.recallProof,
      argumentsValue.dependsOn, recorded.inputGeneration);
  }
  // Check the reason separately because the endpoint returns the same refusal for every proof.
  expect(validateReferences).toThrow(reason);
  const before = await setup.nats.store.head(`scope-${scopeId}`);
  const append = vi.spyOn(setup.nats.store, 'append');
  try {
    expect((await backendRemember(changed)).statusCode).toBe(403);
    expect(append).not.toHaveBeenCalled();
    expect(await setup.nats.store.head(`scope-${scopeId}`)).toBe(before);
  } finally {
    append.mockRestore();
  }
}
it.each(invalidLineage)('requires signed recalled references before a write: %s', refusesLineage);

async function refusesHumanSource() {
  const body = await recalledRemember('invalid-human-source');
  const source = { memberId: 'alice', commandId: body.params.arguments.commandId };
  const argumentsValue = { ...body.params.arguments };
  const humanSources = { sources: [source] };
  Object.assign(argumentsValue, humanSources);
  const changed = { ...body, params: { ...body.params, arguments: argumentsValue } };
  const append = vi.spyOn(setup.nats.store, 'append');
  try {
    expect((await backendRemember(changed)).statusCode).toBe(403);
    expect(append).not.toHaveBeenCalled();
  } finally {
    append.mockRestore();
  }
}
it('refuses an agent claim of a human source before a write', refusesHumanSource);

async function refusesWriteGrant(granteeKind: string) {
  const body = await recalledRemember(`revoked-write-${granteeKind}`);
  const granteeId = granteeKind === 'member' ? 'alice' : 'assistant';
  const revoked = await setup.append(grantStream('memory_write', scopeId), 'grant.revoked', {
    resourceType: 'memory_write', resourceId: scopeId, granteeKind, granteeId, revokedBy: 'alice' });
  const append = vi.spyOn(setup.nats.store, 'append');
  try {
    expect((await backendRemember(body)).statusCode).toBe(403);
    expect(append).not.toHaveBeenCalled();
    expect((await setup.call(rememberHeaders, body, route)).status).toBe(403);
  } finally {
    append.mockRestore();
    await setup.auth.handler.handle(revoked, setup.db);
    await grantWrite(granteeKind);
  }
}
it.each(['member', 'assistant'])('requires current write grants for the %s', refusesWriteGrant);

it('keeps personal recall proof out of shared writes and forged shared-only contexts',
  async function refusesSharedRemember() {
    const body = await recalledRemember('shared-refusal');
    const argumentsValue = { ...body.params.arguments,
      scopeId: memoryScopeId('test', 'assistant_notes', 'assistant') };
    const changed = { ...body, params: { ...body.params, arguments: argumentsValue } };
    const append = vi.spyOn(setup.nats.store, 'append');
    try {
      const scopes = [argumentsValue.scopeId];
      expect((await backendRemember(changed, { scopes })).statusCode).toBe(403);
      expect((await backendRemember(body, { contentAccess: 'shared_only' })).statusCode).toBe(403);
      expect(append).not.toHaveBeenCalled();
    } finally {
      append.mockRestore();
    }
  });

async function refusesChangedWrite(change: string) {
  const body = await loadedWrite(`during-write-${change}`);
  const originalLock = setup.db.lock!.bind(setup.db);
  let revoked: Awaited<ReturnType<typeof setup.append>> | undefined;
  async function changedLock<Result>(name: string,
    work: (db: import('@opencrane/projections').Db) => Promise<Result>,
    options?: { timeoutMs: number }) {
    if (change === 'expiry') {
      await pause(2100);
    } else {
      revoked = await setup.append(grantStream('memory_write', scopeId), 'grant.revoked', {
        resourceType: 'memory_write', resourceId: scopeId, granteeKind: 'assistant',
        granteeId: 'assistant', revokedBy: 'alice' });
    }
    return originalLock(name, work, options);
  }
  const lock = vi.spyOn(setup.db, 'lock').mockImplementation(changedLock);
  const append = vi.spyOn(setup.nats.store, 'append');
  try {
    expect((await backendRemember(body)).statusCode).toBe(403);
    expect(append).not.toHaveBeenCalled();
  } finally {
    append.mockRestore();
    lock.mockRestore();
    if (revoked) {
      await setup.auth.handler.handle(revoked, setup.db);
      await grantWrite('assistant');
    }
  }
}
it.each(['expiry', 'revocation'])('checks the original capability immediately before saving: %s',
  refusesChangedWrite);

it('refuses a recall proof from another live thread with an otherwise valid signed call',
  async function refusesOtherThreadProof() {
    const body = await recalledRemember('other-thread-proof');
    await setup.append('conversation-conversation', 'agent.turn_started', {
      assistantId: 'assistant', conversationId: 'conversation', turnId: 'other-turn' });
    await setup.append('computer-assistant', 'computer.turn_started', {
      assistantId: 'assistant', computerId: 'computer', conversationId: 'conversation',
      turnId: 'other-turn', threadId: 'other-thread', requesterId: 'alice', task: 'chat_turn',
      payingGroupId: 'personal-default', executionMode: 'restricted' });
    const otherMetadata = { ...metadata, threadId: 'other-thread' };
    const changed = { ...body, params: { ...body.params, _meta: otherMetadata } };
    const overrides = { turn: 'other-turn', thread: 'other-thread' };
    const append = vi.spyOn(setup.nats.store, 'append');
    try {
      expect((await backendRemember(changed, overrides)).statusCode).toBe(403);
      expect(append).not.toHaveBeenCalled();
    } finally {
      append.mockRestore();
    }
  });

it('recovers an agent command after a saved append loses its reply', async function lostAgentReply() {
  const body = await recalledRemember('lost-agent-reply');
  const originalAppend = setup.nats.store.append.bind(setup.nats.store);
  async function loseReply(command: Parameters<typeof originalAppend>[0])
    : Promise<Awaited<ReturnType<typeof originalAppend>>> {
    await originalAppend(command);
    throw new Error('Reply lost');
  }
  const append = vi.spyOn(setup.nats.store, 'append').mockImplementationOnce(loseReply);
  let responseBody: unknown;
  try {
    const response = await admittedRemember(body);
    expect(append).toHaveBeenCalledTimes(1);
    expect(response.statusCode, response.body).toBe(200);
    responseBody = response.json();
    expect(rememberedSchema.parse(responseBody).result.structuredContent.outcome).toBe('unknown');
  } finally {
    append.mockRestore();
  }
  const { reconcileCommands } = await import('@opencrane/memory-changes/commands');
  const options = { silo: 'test', store: setup.nats.store, db: setup.db,
    binding: setup.binding, feed: { memberId }, keyDirectory: memoryFixtureDirectory(setup) };
  await pause(2100);
  await reconcileCommands(options);
  const unknown = rememberedSchema.parse(responseBody).result.structuredContent;
  expect(existsSync(`${options.keyDirectory}/command-${unknown.memoryId}.json`)).toBe(false);
  const recovered = await admittedRemember(body);
  expect(recovered.statusCode, recovered.body).toBe(200);
  expect(rememberedSchema.parse(recovered.json()).result.structuredContent.outcome).toBe('saved');
  await setup.runner.run(projection);
});

async function refusesRememberPolicy(policy: 'ask' | 'block') {
  const body = await recalledRemember(`remember-policy-${policy}`);
  const fields = { serverId: 'memory', connectionId: 'server', toolName: 'remember',
    toolRevision: rememberTool.revision, mode: policy, setBy: 'alice' };
  await setup.append('mcp-memory', 'mcp.tool_mode_set', fields);
  const append = vi.spyOn(setup.nats.store, 'append');
  try {
    expect((await backendRemember(body)).statusCode).toBe(403);
    expect(append).not.toHaveBeenCalled();
    expect((await setup.call(rememberHeaders, body, route)).status).toBe(403);
    const discovery = { jsonrpc: '2.0', id: 1, method: 'tools/list', params: { _meta: metadata } };
    const listHeaders = { ...headers, 'mcp-method': 'tools/list', 'mcp-name': '' };
    const response = await setup.call(listHeaders, discovery, route);
    expect(response.status, response.text).toBe(200);
    expect(response.text).toContain('recall');
    expect(response.text).not.toContain('remember');
  } finally {
    append.mockRestore();
    const allowed = { ...fields, mode: 'allow' };
    await setup.append('mcp-memory', 'mcp.tool_mode_set', allowed);
    await publishMemory(setup);
  }
}
it.each(['ask', 'block'] as const)('refuses remember policy %s without an approval',
  refusesRememberPolicy);


async function listsRecallWithSlowCatalogueReads() {
  const fields = { serverId: 'memory', connectionId: 'server', toolName: 'remember',
    toolRevision: rememberTool.revision, mode: 'block', setBy: 'alice' };
  await setup.append('mcp-memory', 'mcp.tool_mode_set', fields);
  const originalRead = setup.nats.store.readStream.bind(setup.nats.store);
  async function* delayedCatalogueRead(...args: Parameters<typeof originalRead>) {
    if (args[0] === 'mcp-memory' && args[1] === 1) {
      await pause(300);
    }
    yield* originalRead(...args);
  }
  const reads = vi.spyOn(setup.nats.store, 'readStream');
  reads.mockImplementation(delayedCatalogueRead);
  try {
    const discovery = { jsonrpc: '2.0', id: 1, method: 'tools/list',
      params: { _meta: metadata } };
    const listHeaders = { ...headers, 'mcp-method': 'tools/list', 'mcp-name': '' };
    const response = await setup.call(listHeaders, discovery, route);
    expect(response.status, response.text).toBe(200);
    expect(response.text).toContain('recall');
    expect(response.text).not.toContain('remember');
  } finally {
    reads.mockRestore();
    const allowed = { ...fields, mode: 'allow' };
    await setup.append('mcp-memory', 'mcp.tool_mode_set', allowed);
    await publishMemory(setup);
  }
}
it('lists recall with blocked remember and slow catalogue reads', listsRecallWithSlowCatalogueReads);

it('refuses a valid recalled reference after its revision key is destroyed',
  async function destroyedDependency() {
    const body = await recalledRemember('destroyed-dependency');
    const dependency = body.params.arguments.dependsOn[0]!;
    const identity = { silo: 'test', ...dependency, scopeKind: 'person' as const, ownerId: 'alice' };
    keys.delete(identity);
    const append = vi.spyOn(setup.nats.store, 'append');
    try {
      expect((await backendRemember(body)).statusCode).toBe(403);
      expect(append).not.toHaveBeenCalled();
    } finally {
      append.mockRestore();
      await setup.runner.rebuild(projection);
    }
  });

async function refusesSharedScope(scopeKind: 'group' | 'assistant_notes') {
  const target = await fixture(2000, 20000, false, 'gpt-6-luna', true, 'manual',
    'sales', 'restricted');
  let backend: typeof app | undefined;
  try {
    await target.stopDispatch();
    await target.runtime.stop();
    await govern(target);
    await seedScopedFacts(target, true);
    const ownerId = scopeKind === 'group' ? 'sales' : 'assistant';
    const selectedId = memoryScopeId('test', scopeKind, ownerId);
    for (const granteeKind of ['member', 'assistant']) {
      const granteeId = granteeKind === 'member' ? 'alice' : 'assistant';
      const fields = { resourceType: 'memory_write', resourceId: selectedId,
        granteeKind, granteeId, grantedBy: 'alice' };
      const grant = await target.append(grantStream('memory_write', selectedId),
        'grant.given', fields);
      await target.auth.handler.handle(grant, target.db);
    }
    const memory = { silo: 'test', store: target.nats.store, db: target.db,
      binding: target.binding, feed: { memberId }, identity: target.identity,
      dispatchGeneration: 'memory-instance',
      keyDirectory: memoryFixtureDirectory(target) };
    backend = buildServer(testAuthConfig(), { memory });
    // Finish server startup before issuing its two-second recall pass.
    await backend.ready();
    const recallArguments = { scopeId: selectedId, query: '' };
    const recallBody = { ...call, params: { ...call.params, arguments: recallArguments } };
    const parsed = parseMemoryRequest(JSON.stringify(recallBody), headers);
    const claims = { silo: 'test', requester: 'alice', assistant: 'assistant',
      computer: 'computer', generation: 1, conversation: 'conversation', turn: 'turn',
      thread: 'thread', operation: 'recall', scopes: [selectedId], contentAccess: 'private',
      bodyDigest: parsed.bodyDigest, callId: recallBody.params._meta.callId,
      requestId: '11111111-1111-4111-8111-111111111111', contextPosition: 0 };
    const dispatch = await memoryBinding(target);
    const preparing = await target.tokens.memoryContext({ ...claims, dispatch, preparing: true },
      Date.now() + 2000);
    const preparationRequest = { method: 'POST' as const, url: `${route}/prepare`,
      payload: recallBody, headers: { ...headers, 'x-memory-context': preparing } };
    const preparationReply = await backend.inject(preparationRequest);
    const prepared = z.object({ preparationId: z.uuid(), inputGeneration: z.string() })
      .parse(preparationReply.json());
    const recalledToken = await target.tokens.memoryContext({ ...claims, dispatch, ...prepared },
      Date.now() + 2000);
    const readHeaders = { ...headers, 'x-memory-context': recalledToken };
    const readRequest = { method: 'POST' as const, url: route,
      headers: readHeaders, payload: recallBody };
    const recalled = await backend.inject(readRequest);
    expect(recalled.statusCode, recalled.body).toBe(200);
    const page = recallProofSchema.parse(recalled.json()).result.structuredContent;
    const fact = page.facts[0]!;
    const dependency = { scopeId: selectedId, ...fact };
    const argumentsValue = { scopeId: selectedId, commandId: `shared-${scopeKind}`,
      text: 'Derived shared fact', kind: 'fact' as const, pinned: false, expiresAt: null,
      sources: [], dependsOn: [dependency], recallProof: page.recallProof };
    const writeBody = { ...call, params: { ...call.params, name: 'remember',
      arguments: argumentsValue } };
    const writeParsed = parseMemoryRequest(JSON.stringify(writeBody), rememberHeaders);
    const writeDispatch = await memoryBinding(target);
    const writeClaims = { ...claims, dispatch: writeDispatch, operation: 'remember',
      bodyDigest: writeParsed.bodyDigest };
    const token = await target.tokens.memoryContext(writeClaims, Date.now() + 2000);
    const writeHeaders = { ...rememberHeaders, 'x-memory-context': token };
    const writeRequest = { method: 'POST' as const, url: route,
      headers: writeHeaders, payload: writeBody };
    const before = await target.nats.store.head(`scope-${selectedId}`);
    const append = vi.spyOn(target.nats.store, 'append');
    try {
      const refused = await backend.inject(writeRequest);
      expect(refused.statusCode).toBe(403);
      expect(refused.json()).toEqual({ status: 'refused', reason: 'agent_person_scope_only' });
      expect(append).not.toHaveBeenCalled();
      const decisionHeaders = { ...target.headers, ...rememberHeaders };
      const decisionRequest = { method: 'POST', headers: decisionHeaders,
        body: JSON.stringify(writeBody) };
      const decision = await fetch(`${target.options.decisionUrl}/authorize${route}`,
        decisionRequest);
      expect(decision.status).toBe(403);
      const denied = z.object({ error: z.string() }).parse(await decision.json());
      expect(denied.error).toBe('agent_person_scope_only');
      expect(await target.nats.store.head(`scope-${selectedId}`)).toBe(before);
      const { remember: commandRemember } = await import('@opencrane/memory-changes/commands');
      const agent = { deadline: performance.now() + 2000, conversation: 'conversation',
        turn: 'turn', requestId: claims.requestId, confirm: confirmAgent, checkAccess: confirmAgent };
      const scope = { scopeId: selectedId, scopeKind, ownerId };
      await expect(commandRemember(memory, 'alice', scope, argumentsValue, agent))
        .rejects.toThrow('agent_person_scope_only');
    } finally {
      append.mockRestore();
    }
  } finally {
    await closeMemoryServices(target, backend);
  }
}
async function confirmAgent() {}
it.each(['group', 'assistant_notes'] as const)(
  'refuses agent %s writes with valid same-scope recall proof and write grants', refusesSharedScope);

async function otherPerson() {
  const body = await recalledRemember('other-person-command');
  const { remember: commandRemember } = await import('@opencrane/memory-changes/commands');
  const memory = { silo: 'test', store: setup.nats.store, db: setup.db,
    binding: setup.binding, feed: { memberId }, keyDirectory: memoryFixtureDirectory(setup) };
  const scope = { scopeId: memoryScopeId('test', 'person', 'bob'),
    scopeKind: 'person' as const, ownerId: 'bob' };
  const agent = { deadline: performance.now() + 2000, conversation: 'conversation',
    turn: 'turn', requestId: '11111111-1111-4111-8111-111111111111', confirm: confirmAgent, checkAccess: confirmAgent };
  const append = vi.spyOn(setup.nats.store, 'append');
  try {
    await expect(commandRemember(memory, 'alice', scope, body.params.arguments, agent))
      .rejects.toThrow('agent_person_scope_only');
    expect(append).not.toHaveBeenCalled();
  } finally {
    append.mockRestore();
  }
}
it('refuses another person scope at the command boundary', otherPerson);

async function expiredDependency() {
  const body = await recalledRemember('expired-command-dependency');
  const expires = Date.now() + 60_000;
  const identity = { silo: 'test', scopeId, scopeKind: 'person' as const,
    ownerId: 'alice', memoryId: 'expiring-dependency', revision: 1 };
  keys.provision(identity);
  await setup.append(`scope-${scopeId}`, 'memory.written', {
    schemaVersion: 1, scopeId, scopeKind: 'person', ownerId: 'alice',
    memoryId: identity.memoryId, revision: 1, kind: 'fact', pinned: false,
    expiresAt: new Date(expires).toISOString(), sources: [], dependsOn: [],
    ...keys.encrypt(identity, 'Short-lived fact') });
  const { remember: commandRemember } = await import('@opencrane/memory-changes/commands');
  const memory = { silo: 'test', store: setup.nats.store, db: setup.db,
    binding: setup.binding, feed: { memberId }, keyDirectory: memoryFixtureDirectory(setup) };
  const scope = { scopeId, scopeKind: 'person' as const, ownerId: 'alice' };
  const dependency = { scopeId, memoryId: identity.memoryId, revision: 1 };
  const input = { ...body.params.arguments, dependsOn: [dependency] };
  const agent = { deadline: performance.now() + 2000, conversation: 'conversation',
    turn: 'turn', requestId: '11111111-1111-4111-8111-111111111111', confirm: confirmAgent, checkAccess: confirmAgent };
  const clock = vi.spyOn(Date, 'now').mockReturnValue(expires);
  const append = vi.spyOn(setup.nats.store, 'append');
  try {
    await expect(commandRemember(memory, 'alice', scope, input, agent)).rejects.toThrow();
    expect(append).not.toHaveBeenCalled();
  } finally {
    append.mockRestore();
    clock.mockRestore();
  }
  await setup.runner.run(projection);
}
it('refuses an expired dependency at the command boundary', expiredDependency);

async function preparationTurn(body: Awaited<ReturnType<typeof recalledRemember>>) {
  const turn = 'preparation-turn';
  const thread = 'preparation-thread';
  await setup.append('conversation-conversation', 'agent.turn_started', {
    assistantId: 'assistant', conversationId: 'conversation', turnId: turn });
  await setup.append('computer-assistant', 'computer.turn_started', {
    assistantId: 'assistant', computerId: 'computer', conversationId: 'conversation',
    turnId: turn, threadId: thread, requesterId: 'alice', task: 'chat_turn',
    payingGroupId: 'personal-default', executionMode: 'restricted' });
  const { recallProof } = await import('@opencrane/memory-recall/proof');
  const changedMetadata = { ...metadata, threadId: thread };
  const changedBody = { ...body, params: { ...body.params, _meta: changedMetadata } };
  const overrides = { turn, thread };
  const token = await signedRemember(changedBody, overrides);
  const parsed = parseMemoryRequest(JSON.stringify(changedBody), rememberHeaders);
  const proofContext = await verifyMemoryContext(token, setup.identity, parsed);
  const dependencies = body.params.arguments.dependsOn;
  const proof = recallProof(testAuthConfig().cookieSecret, proofContext, dependencies,
    'preparation-input');
  const argumentsValue = { ...body.params.arguments, recallProof: proof };
  const finalBody = { ...changedBody, params: { ...changedBody.params,
    arguments: argumentsValue } };
  return { body: finalBody, overrides };
}

async function refusesPreparedWrite(change: 'dependency' | 'turn') {
  let body = await recalledRemember(`prepared-${change}`);
  let overrides = {};
  const selectedTurn = change === 'turn' ? 'preparation-turn' : 'turn';
  if (change === 'turn') {
    const selected = await preparationTurn(body);
    body = selected.body;
    overrides = selected.overrides;
  }
  const dependency = body.params.arguments.dependsOn[0]!;
  const dependencyIdentity = { silo: 'test', ...dependency,
    scopeKind: 'person' as const, ownerId: 'alice' };
  const originalCipher = crypto.createCipheriv;
  let prepared = false;
  function createCipher(...argumentsValue: Parameters<typeof originalCipher>) {
    const cipher = originalCipher(...argumentsValue);
    prepared = true;
    if (change === 'dependency') keys.delete(dependencyIdentity);
    return cipher;
  }
  const cipher = vi.spyOn(crypto, 'createCipheriv').mockImplementationOnce(createCipher);
  const originalHead = setup.nats.store.head.bind(setup.nats.store);
  let closed = false;
  async function readHead(subject?: string, deadline?: number) {
    if (change === 'turn' && prepared && !closed) {
      closed = true;
      await setup.append('computer-assistant', 'computer.turn_closed', {
        assistantId: 'assistant', computerId: 'computer', conversationId: 'conversation',
        turnId: selectedTurn, requesterId: 'alice', task: 'chat_turn',
        payingGroupId: 'personal-default', status: 'completed' });
    }
    return originalHead(subject, deadline);
  }
  const head = vi.spyOn(setup.nats.store, 'head').mockImplementation(readHead);
  const append = vi.spyOn(setup.nats.store, 'append');
  try {
    expect((await admittedRemember(body, overrides)).statusCode).toBe(403);
    expect(prepared).toBe(true);
    for (const [command] of append.mock.calls) {
      expect(z.object({ type: z.string() }).parse(command.event).type).not.toBe('memory.written');
    }
    const hash = crypto.createHash('sha256');
    hash.update(JSON.stringify(['test', 'agent', 'alice', scopeId, body.params.arguments.commandId]));
    const memoryId = hash.digest('hex');
    const identity = { silo: 'test', scopeId, scopeKind: 'person' as const,
      ownerId: 'alice', memoryId, revision: 1 };
    expect(keys.status(identity)).toBe('destroyed');
    expect(existsSync(`${memoryFixtureDirectory(setup)}/command-${memoryId}.json`)).toBe(false);
  } finally {
    append.mockRestore();
    head.mockRestore();
    cipher.mockRestore();
    if (change === 'dependency') await setup.runner.rebuild(projection);
  }
}
async function dependencyRace() {
  await refusesPreparedWrite('dependency');
}
it('rechecks dependencies after preparing the new revision key', dependencyRace);

async function recoveryCleanup(stage: 'prepared' | 'unknown' | 'legacy') {
  const body = await recalledRemember(`agent-recovery-${stage}`);
  const unavailable = { status: 'unavailable' as const, cause: new Error('Unavailable') };
  const append = vi.spyOn(setup.nats.store, 'append').mockResolvedValueOnce(unavailable);
  let response;
  try {
    response = await admittedRemember(body);
    expect(response.statusCode, response.body).toBe(200);
    expect(append).toHaveBeenCalledTimes(1);
  } finally {
    append.mockRestore();
  }
  const receipt = rememberedSchema.parse(response.json()).result.structuredContent;
  expect(receipt.outcome).toBe('unknown');
  const directory = memoryFixtureDirectory(setup);
  const { commandJournal } = await import('@opencrane/memory-changes/journal');
  const { reconcileCommands } = await import('@opencrane/memory-changes/commands');
  const journal = commandJournal(directory, receipt.memoryId);
  const entry = journal.read()!;
  const identity = entry.identity;
  const memory = { silo: 'test', store: setup.nats.store, db: setup.db,
    binding: setup.binding, feed: { memberId }, keyDirectory: directory };
  if (stage === 'legacy') {
    const hash = crypto.createHash('sha256');
    hash.update(JSON.stringify(['test', 'human', 'alice', scopeId, entry.commandId]));
    const humanId = hash.digest('hex');
    const legacy = { ...entry, identity: { ...identity, memoryId: humanId }, stage: 'prepared' };
    const { principalKind: _principal, ...oldEntry } = legacy;
    journal.remove();
    const file = `${directory}/command-${humanId}.json`;
    writeFileSync(file, JSON.stringify(oldEntry));
    keys.provision(oldEntry.identity);
    await reconcileCommands(memory);
    expect(existsSync(file)).toBe(false);
    expect(keys.status(oldEntry.identity)).toBe('destroyed');
    keys.delete(identity);
    return;
  }
  journal.save({ ...entry, stage, appendUntil: 0 });
  if (stage === 'unknown') {
    await reconcileCommands(memory);
    expect(journal.read()).not.toBeNull();
    expect(keys.status(identity)).toBe('available');
    const advanced = { ...identity, memoryId: `advance-${stage}` };
    keys.provision(advanced);
    await setup.append(`scope-${scopeId}`, 'memory.written', {
      schemaVersion: 1, scopeId, scopeKind: 'person', ownerId: 'alice',
      memoryId: advanced.memoryId, revision: 1, kind: 'fact', pinned: false,
      expiresAt: null, sources: [], dependsOn: [],
      ...keys.encrypt(advanced, 'Another scope event') });
  }
  await reconcileCommands(memory);
  expect(journal.read()).toBeNull();
  expect(keys.status(identity)).toBe('destroyed');
  await setup.runner.run(projection);
}
it.each(['prepared', 'unknown', 'legacy'] as const)(
  'cleans recovery records only after a definite failure: %s', recoveryCleanup);

async function closedDuringWrite() {
  await refusesPreparedWrite('turn');
}
it('refuses a turn closed during write preparation', closedDuringWrite);

it('rechecks stale grants at the backend and refuses an ended turn upstream', async function stale() {
  expect((await setup.call(headers, call, route)).status).toBe(200);
  const valid = capability;
  const revoked = await setup.append(grantStream('memory_read', scopeId), 'grant.revoked', {
    resourceType: 'memory_read', resourceId: scopeId, granteeKind: 'assistant',
    granteeId: 'assistant', revokedBy: 'alice' });
  const database = vi.spyOn(setup.db, 'query');
  try {
    const response = await app.inject({ method: 'POST', url: route,
      headers: { ...headers, 'x-memory-context': valid }, payload: call });
    expect(response.statusCode).toBe(403);
    expect(database).not.toHaveBeenCalled();
    capability = '';
    expect((await setup.call(headers, call, route)).status).toBe(403);
    expect(capability).toBe('');
    await setup.auth.handler.handle(revoked, setup.db);
    const grant = await setup.append(grantStream('memory_read', scopeId), 'grant.given', {
      resourceType: 'memory_read', resourceId: scopeId, granteeKind: 'assistant',
      granteeId: 'assistant', grantedBy: 'alice' });
    await setup.auth.handler.handle(grant, setup.db);
    const restoredMetadata = { ...metadata, callId: 'restored-access' };
    const restored = { ...call, params: { ...call.params, _meta: restoredMetadata } };
    expect((await setup.call(headers, restored, route)).status).toBe(200);
    const active = capability;
    await setup.append('computer-assistant', 'computer.turn_closed', {
      assistantId: 'assistant', computerId: 'computer', conversationId: 'conversation',
      turnId: 'turn', requesterId: 'alice', task: 'chat_turn',
      payingGroupId: 'personal-default', status: 'completed' });
    const ended = await app.inject({ method: 'POST', url: route,
      headers: { ...headers, 'x-memory-context': active }, payload: restored });
    expect(ended.statusCode).toBe(403);
    capability = '';
    expect((await setup.call(headers, call, route)).status).toBe(403);
    expect(capability).toBe('');
  } finally { database.mockRestore(); }
});

async function loadedWrite(commandId = 'complete-lineage') {
  const body = await recalledRemember(commandId, 'exactly');
  const chat = await readChatFacts(setup.nats.store, 'test', 'conversation', 'turn');
  const dependsOn = [...chat.memoryContext!.references];
  dependsOn.reverse();
  const argumentsValue = { ...body.params.arguments, dependsOn };
  return { ...body, params: { ...body.params, arguments: argumentsValue } };
}
async function contextRecord() {
  const chat = await readChatFacts(setup.nats.store, 'test', 'conversation', 'turn');
  const events = chat.memoryContext!.events.values();
  const first = events.next().value!;
  return memoryContextRecordedEventSchema.parse(JSON.parse(first)).data;
}
async function grantChangedDuringLineage(restore: boolean) {
  const body = await loadedWrite(`lineage-grant-change-${String(restore)}`);
  const chat = await readChatFacts(setup.nats.store, 'test', 'conversation', 'turn');
  const scopeSubject = `scope-${scopeId}`;
  const before = await setup.nats.store.head(scopeSubject);
  const originalRead = setup.nats.store.readStream.bind(setup.nats.store);
  const originalCipher = crypto.createCipheriv;
  let prepared = false;
  let changed = false;
  let finished = false;
  function createCipher(...argumentsValue: Parameters<typeof originalCipher>) {
    const cipher = originalCipher(...argumentsValue);
    prepared = true;
    return cipher;
  }
  async function* readStream(subject: string, from?: number, deadline?: number,
    includeConversationCloses?: boolean) {
    const lineageRead = prepared && !changed && subject === 'conversation-conversation';
    if (lineageRead) {
      expect(from).toBe(chat.sequence + 1);
      expect(includeConversationCloses).toBe(true);
      changed = true;
      const fields = { resourceType: 'memory_write', resourceId: scopeId,
        granteeKind: 'assistant', granteeId: 'assistant', revokedBy: 'alice' };
      const revoked = await setup.append(grantStream('memory_write', scopeId),
        'grant.revoked', fields);
      await setup.auth.handler.handle(revoked, setup.db);
      if (restore) await grantWrite('assistant');
    }
    yield* originalRead(subject, from, deadline, includeConversationCloses);
    if (lineageRead) {
      expect(performance.now()).toBeLessThan(deadline!);
      finished = true;
    }
  }
  const cipher = vi.spyOn(crypto, 'createCipheriv').mockImplementationOnce(createCipher);
  const reads = vi.spyOn(setup.nats.store, 'readStream').mockImplementation(readStream);
  try {
    const response = await backendRemember(body);
    expect(changed).toBe(true);
    expect(finished).toBe(true);
    expect.soft(response.statusCode, response.body).toBe(403);
    expect.soft(await setup.nats.store.head(scopeSubject)).toBe(before);
  } finally {
    reads.mockRestore();
    cipher.mockRestore();
  }
}
it.each([false, true])(
  'refuses a write grant changed during the final lineage read (restored=%s)',
  grantChangedDuringLineage);

async function rightsWithdrawnBeforeAppend(kind: string) {
  const body = await loadedWrite(`append-rights-${kind}`);
  const scopeSubject = `scope-${scopeId}`;
  const before = await setup.nats.store.head(scopeSubject);
  const originalAppend = setup.nats.store.append.bind(setup.nats.store);
  let changed = false;
  async function append(command: Parameters<typeof originalAppend>[0]) {
    const eventType = z.object({ type: z.string() }).parse(command.event).type;
    if (eventType === 'memory.written') {
      expect(changed).toBe(false);
      changed = true;
      if (kind === 'memory_write') {
        const fields = { resourceType: 'memory_write', resourceId: scopeId,
          granteeKind: 'assistant', granteeId: 'assistant', revokedBy: 'alice' };
        const revoked = await setup.append(grantStream('memory_write', scopeId),
          'grant.revoked', fields);
        await setup.auth.handler.handle(revoked, setup.db);
      } else {
        const settings = { assistantId: 'assistant', changedBy: 'alice',
          changedFields: ['active'], active: false };
        await setup.append('assistant-assistant', 'assistant.settings_changed', settings);
      }
      // Wait for the saved change before allowing the real store to append the fact.
      expect(performance.now()).toBeLessThan(command.deadline!);
    }
    return originalAppend(command);
  }
  const appends = vi.spyOn(setup.nats.store, 'append').mockImplementation(append);
  try {
    const response = await backendRemember(body);
    expect(changed).toBe(true);
    expect.soft(response.statusCode, response.body).toBe(403);
    expect.soft(await setup.nats.store.head(scopeSubject)).toBe(before);
  } finally {
    appends.mockRestore();
  }
}
it.each(['memory_write', 'assistant_access'])(
  'refuses %s withdrawn immediately before the real store append', rightsWithdrawnBeforeAppend);

async function refusesWithoutFact(body: Awaited<ReturnType<typeof recalledRemember>>) {
  const before = await setup.nats.store.head(`scope-${scopeId}`);
  const response = await backendRemember(body);
  expect(response.statusCode, response.body).toBe(403);
  expect(response.json()).toEqual({ status: 'refused' });
  expect(await setup.nats.store.head(`scope-${scopeId}`)).toBe(before);
}
async function completeLoadedWrite() {
  const body = await loadedWrite();
  const secondMetadata = { ...metadata, callId: 'second-recall' };
  const argumentsValue = { scopeId, query: 'deliver' };
  const secondCall = { ...call, params: { ...call.params,
    arguments: argumentsValue, _meta: secondMetadata } };
  expect((await setup.call(headers, secondCall, route)).status).toBe(200);
  const chat = await readChatFacts(setup.nats.store, 'test', 'conversation', 'turn');
  body.params.arguments.dependsOn = [...chat.memoryContext!.references];
  body.params.arguments.dependsOn.reverse();
  const first = await backendRemember(body);
  expect(first.statusCode, first.body).toBe(200);
  const saved = rememberedSchema.parse(first.json()).result.structuredContent;
  const retry = await backendRemember(body);
  expect(retry.json()).toEqual(first.json());
  const rows = [];
  for await (const row of setup.nats.store.readStream(`scope-${scopeId}`)) {
    if (row.event.id === saved.memoryId) rows.push(row);
  }
  expect(rows).toHaveLength(1);
  expect(rows[0]?.event.data).toMatchObject({ dependsOn: body.params.arguments.dependsOn });
  const directory = memoryFixtureDirectory(setup);
  const filesBefore = readdirSync(directory);
  const cold = { readStream: setup.nats.store.readStream.bind(setup.nats.store), clock: setup.nats.store.clock };
  expect((await readChatFacts(cold, 'test', 'conversation', 'turn')).memoryContext)
    .toEqual(chat.memoryContext);
  await setup.runner.rebuild(projection);
  const rebuilt = await setup.db.query(`SELECT scope_id AS "scopeId",
    dependency_id AS "memoryId", dependency_revision::integer AS revision
    FROM memory_dependencies WHERE memory_id=$1`, [saved.memoryId]);
  expect(rebuilt.rows).toHaveLength(body.params.arguments.dependsOn.length);
  expect(rebuilt.rows).toEqual(expect.arrayContaining(body.params.arguments.dependsOn));
  expect(readdirSync(directory)).toEqual(filesBefore);
  body.params.arguments.dependsOn.reverse();
  await refusesWithoutFact(body);
  body.params.arguments.dependsOn.pop();
  await refusesWithoutFact(body);
}
it('saves complete lineage across recalls in any order and returns a lost receipt once',
  completeLoadedWrite);

async function firstProofGeneration() {
  const body = await loadedWrite();
  const data = await contextRecord();
  const token = await signedRemember(body);
  const parsed = parseMemoryRequest(JSON.stringify(body), rememberHeaders);
  const context = await verifyMemoryContext(token, setup.identity, parsed);
  checkRecallProof(testAuthConfig().cookieSecret, context, body.params.arguments.recallProof,
    body.params.arguments.dependsOn, data.inputGeneration);
  const { recallProof } = await import('@opencrane/memory-recall/proof');
  body.params.arguments.recallProof = recallProof(testAuthConfig().cookieSecret, context,
    body.params.arguments.dependsOn, 'another-input');
  await refusesWithoutFact(body);
}
it('binds the first proof to its prepared input generation', firstProofGeneration);

async function changedLoadedContext(change: string) {
  const body = await loadedWrite();
  const prepared = await contextRecord();
  if (change === 'superset') {
    body.params.arguments.dependsOn.push({ scopeId, memoryId: 'fact_20', revision: 1 });
  } else {
    let data = { ...prepared, action: 'invalidated', reason: 'content_changed' };
    if (change === 'ended') data = { ...data, action: 'ended', reason: 'ended' };
    if (change === 'group' || change === 'assistant_notes') {
      const otherScope = memoryScopeId('test', change, 'sales');
      const additions = [{ scopeId: otherScope, memoryId: 'shared-fact', revision: 1 }];
      Object.assign(data, { action: 'loaded', reason: 'none', delivery: 'recall',
        callDigest: 'c'.repeat(64), dispatchDigest: 'd'.repeat(64), additions,
        scopePositions: [{ scopeId: otherScope, position: 0 }], byteCount: 1 });
    }
    await seedEvidence(data);
  }
  await refusesWithoutFact(body);
}
async function changedPersonalContext(change: string) {
  await changedLoadedContext(change);
}
it.each(['superset', 'invalidated', 'ended', 'group', 'assistant_notes'])(
  'refuses complete person lineage when the loaded context has %s', changedPersonalContext);
it.each(['group', 'assistant_notes'])(
  'refuses a team assistant write after loaded %s references', teamFixture, changedLoadedContext);

async function racesLoadedContext(change: string) {
  const body = await loadedWrite();
  const prepared = await contextRecord();
  const original = setup.nats.store.readStream.bind(setup.nats.store);
  const chat = await readChatFacts(setup.nats.store, 'test', 'conversation', 'turn');
  let changed = false;
  let sawIncrement = false;
  async function* read(subject: string, from?: number, deadline?: number,
    includeCloses?: boolean) {
    if (subject === `scope-${scopeId}` && !changed) {
      changed = true;
      if (change === 'closed') {
        await setup.append('participation-conversation', 'conversation.closed',
          { conversationId: 'conversation', closedBy: 'alice' });
      } else {
        const data = { ...prepared, action: 'invalidated', reason: 'content_changed' };
        if (change === 'loaded') {
          Object.assign(data, { action: 'loaded', reason: 'none', delivery: 'recall',
            callDigest: 'e'.repeat(64), dispatchDigest: 'f'.repeat(64), byteCount: 1,
            additions: [{ scopeId, memoryId: 'fact_22', revision: 1 }] });
        }
        await seedEvidence(data);
      }
    }
    if (changed && subject === 'conversation-conversation') {
      expect(from).toBeGreaterThan(chat.sequence);
      sawIncrement = true;
    }
    yield* original(subject, from, deadline, includeCloses);
  }
  const reads = vi.spyOn(setup.nats.store, 'readStream').mockImplementation(read);
  try {
    await refusesWithoutFact(body);
    expect(changed).toBe(true);
    expect(sawIncrement).toBe(true);
  } finally {
    reads.mockRestore();
  }
}
it.each(['loaded', 'invalidated', 'closed'])(
  'refuses %s after reading evidence using only new conversation rows', racesLoadedContext);

async function seedEvidence(data: unknown) {
  const id = crypto.randomUUID();
  const event = memoryContextRecordedEventSchema.parse({ id, commandId: id,
    type: 'agent.memory_context_recorded', subject: 'conversation-conversation', silo: 'test',
    source: 'opencrane-server', time: new Date().toISOString(),
    principal: { kind: 'system', id: 'server' }, correlation: {}, data });
  await setup.nats.seed([event]);
}
async function obsoleteLoadedFact(change: string) {
  const expires = Date.now() + 60_000;
  const identity = { silo: 'test', scopeId, scopeKind: 'person' as const,
    ownerId: 'alice', memoryId: 'expiring-loaded', revision: 1 };
  keys.provision(identity);
  await setup.append(`scope-${scopeId}`, 'memory.written', {
    schemaVersion: 1, scopeId, scopeKind: 'person', ownerId: 'alice',
    memoryId: identity.memoryId, revision: 1, kind: 'fact', pinned: false,
    expiresAt: new Date(expires).toISOString(), sources: [], dependsOn: [],
    ...keys.encrypt(identity, 'Deliver exactly') });
  await setup.runner.run(projection);
  const body = await loadedWrite();
  expect(body.params.arguments.dependsOn).toContainEqual({ scopeId,
    memoryId: identity.memoryId, revision: 1 });
  if (change === 'corrected') {
    await setup.append(`scope-${scopeId}`, 'memory.corrected', { scopeId,
      memoryId: identity.memoryId, ciphertext: 'ZmFrZS1jaXBoZXJ0ZXh0', keyId: 'key:2' });
  }
  if (change === 'forgotten') {
    await setup.append(`scope-${scopeId}`, 'memory.forgotten', { scopeId,
      memoryId: identity.memoryId });
  }
  const now = Date.now.bind(Date);
  const clock = vi.spyOn(Date, 'now');
  if (change === 'expired') {
    clock.mockReturnValue(expires);
  } else {
    clock.mockImplementation(now);
  }
  try {
    await refusesWithoutFact(body);
  } finally {
    clock.mockRestore();
  }
}
it.each(['expired', 'corrected', 'forgotten'])(
  'refuses a loaded fact that is %s before any fact append', obsoleteLoadedFact);

async function missingLoadedEvidence(stage: string) {
  const body = await recalledRemember('missing-evidence');
  const selected = await preparationTurn(body);
  if (stage !== 'absent') {
    const original = await contextRecord();
    const data = { ...original, turnId: 'preparation-turn', threadId: 'preparation-thread',
      inputGeneration: 'preparation-input' };
    await seedEvidence(data);
    if (stage === 'empty') {
      const loaded = { ...data, action: 'loaded', delivery: 'recall',
        callDigest: '1'.repeat(64), dispatchDigest: '2'.repeat(64), byteCount: 1 };
      await seedEvidence(loaded);
    }
  }
  const before = await setup.nats.store.head(`scope-${scopeId}`);
  const response = await backendRemember(selected.body, selected.overrides);
  expect(response.json()).toEqual({ status: 'refused' });
  expect(await setup.nats.store.head(`scope-${scopeId}`)).toBe(before);
}
it.each(['absent', 'prepared', 'empty'])(
  'refuses valid personal proofs with %s loaded evidence', missingLoadedEvidence);

async function loadChangeFacts(revision: number, recordLoaded = true) {
  if (revision === 2) await saveHumanCorrection('fact_21');
  const data = { conversationId: 'conversation', turnId: 'turn', requesterId: 'alice',
    assistantId: 'assistant', computerId: 'computer', generation: 1, threadId: 'thread',
    inputGeneration: 'change-input', projectionGeneration: 'projection', action: 'prepared',
    delivery: null, callDigest: null, dispatchDigest: null, additions: [], scopePositions: [],
    byteCount: 0, hasOmissions: false, reason: 'none' };
  await seedEvidence(data);
  const additions = [{ scopeId, memoryId: 'fact_21', revision },
    { scopeId, memoryId: 'fact_22', revision: 1 }];
  const position = await setup.nats.store.head(`scope-${scopeId}`);
  const loaded = { ...data, action: 'loaded', delivery: 'initial', additions,
    byteCount: 1, scopePositions: [{ scopeId, position }] };
  if (recordLoaded) {
    await seedEvidence(loaded);
  }
  // Build a proof for the seeded references without delivering a recall.
  const claims = await recallClaims(setup);
  const token = await preparationToken(setup, claims);
  const parsed = parseMemoryRequest(JSON.stringify(call), headers);
  const context = await verifyMemoryContext(token, setup.identity, parsed);
  const { recallProof } = await import('@opencrane/memory-recall/proof');
  return recallProof(testAuthConfig().cookieSecret, context, [additions[0]!], data.inputGeneration);
}
async function changeRequest(operation: 'correct' | 'forget', checkControl = true, revision = 1,
  recordLoaded = true) {
  for (const tool of [recallTool, forgetTool, correctTool]) {
    await setup.append('mcp-memory', 'mcp.tool_mode_set', { serverId: 'memory',
      connectionId: 'server', toolName: tool.name, toolRevision: tool.revision,
      mode: 'allow', setBy: 'alice' });
  }
  await publishMemory(setup);
  await grantWrite('member');
  await grantWrite('assistant');
  await prepareMemoryAccess();
  const recallProof = await loadChangeFacts(revision, recordLoaded);
  const chat = await readChatFacts(setup.nats.store, 'test', 'conversation', 'turn');
  const dependsOn = chat.memoryContext!.references;
  const target = dependsOn[0] ?? { scopeId, memoryId: 'fact_21', revision };
  const input: Record<string, unknown> = { scopeId, memoryId: target.memoryId,
    commandId: 'change', expectedRevision: target.revision, recallProof };
  if (operation === 'correct') {
    const dependencies = dependsOn.slice(1);
    Object.assign(input, { text: 'Replacement private canary', kind: 'fact', pinned: false,
      expiresAt: null, dependsOn: dependencies });
  }
  const body = { ...call, params: { ...call.params, name: operation, arguments: input } };
  const requestHeaders = { ...headers, 'mcp-name': operation };
  const request = { body, requestHeaders, catalogue: memoryCatalogue };
  if (checkControl) {
    await changeToken(request);
  }
  return request;
}
async function prepareMemoryAccess(includeMemoryWrite = true) {
  // Finish cold event and IAM reads before issuing the control's two-second pass.
  const deadline = performance.now() + 10_000;
  const checkApplied = setup.auth.applied.bind(setup.auth);
  await readActiveMember(setup.nats.store, setup.binding, 'alice', 'member', checkApplied);
  await prepareConversationAccess(deadline);
  const resources = [
    { resourceType: 'mcp_server', resourceId: 'memory' },
    { resourceType: 'memory_read', resourceId: scopeId },
  ];
  if (includeMemoryWrite) {
    const write = { resourceType: 'memory_write', resourceId: scopeId };
    resources.push(write);
  }
  for (const { resourceType, resourceId } of resources) {
    const subject = grantStream(resourceType, resourceId);
    const grants = await history(setup.nats.store, subject, 'test', deadline);
    for (const grant of grants) {
      const applied = await setup.auth.applied(grant.event.id);
      expect(applied).toBe(true);
    }
    const requester = await setup.auth.use('person', 'alice', resourceType, resourceId);
    expect(requester.allowed).toBe(true);
    const assistant = await setup.auth.use('assistant', 'assistant', resourceType, resourceId);
    expect(assistant.allowed).toBe(true);
  }
}
async function prepareConversationAccess(deadline: number) {
  const creations = [
    { subject: 'assistant-assistant', eventType: 'assistant.created' },
    { subject: 'conversation-conversation', eventType: 'conversation.created' },
  ];
  for (const { subject, eventType } of creations) {
    const rows = await history(setup.nats.store, subject, 'test', deadline);
    for (const row of rows) {
      if (row.event.type === eventType) {
        const applied = await setup.auth.applied(row.event.id);
        expect(applied).toBe(true);
      }
    }
  }
  const acting = await setup.auth.actsFor('alice', 'assistant');
  expect(acting.allowed).toBe(true);
  const participation = await setup.auth.conversation('alice', 'conversation', 'post');
  expect(participation.allowed).toBe(true);
  // Load the initial chat summary before the signed pass starts its short access checks.
  await readChatFacts(setup.nats.store, 'test', 'conversation', 'turn');
}
type ChangeRequest = Awaited<ReturnType<typeof changeRequest>>;

async function preparesColdChangeGrant(operation: 'correct' | 'forget') {
  const subject = grantStream('memory_write', scopeId);
  const original = setup.nats.store.readStream.bind(setup.nats.store);
  let coldRead = false;
  async function* readStream(...args: Parameters<typeof original>) {
    if (args[0] === subject && !coldRead) {
      coldRead = true;
      // Reproduce a first grant lookup taking longer than the signed pass lasts.
      await pause(2200);
    }
    yield* original(...args);
  }
  const reads = vi.spyOn(setup.nats.store, 'readStream').mockImplementation(readStream);
  try {
    await changeRequest(operation);
    expect(coldRead).toBe(true);
  } finally {
    reads.mockRestore();
  }
}
it.each(['correct', 'forget'] as const)(
  'finishes a cold write-grant lookup before signing the valid %s control', preparesColdChangeGrant);

async function preparesColdChangeReceipt(operation: 'correct' | 'forget') {
  const original = setup.auth.applied.bind(setup.auth);
  let coldRead = false;
  async function applied(eventId: string) {
    if (!coldRead) {
      coldRead = true;
      // Reproduce a first IAM receipt lookup taking longer than the signed pass lasts.
      await pause(2200);
    }
    return original(eventId);
  }
  const receipts = vi.spyOn(setup.auth, 'applied').mockImplementation(applied);
  try {
    await changeRequest(operation);
    expect(coldRead).toBe(true);
  } finally {
    receipts.mockRestore();
  }
}
it.each(['correct', 'forget'] as const)(
  'finishes a cold IAM receipt lookup before signing the valid %s control',
  preparesColdChangeReceipt);

async function preparedChangeClaims(request: ChangeRequest, overrides = {}) {
  const parsed = parseMemoryRequest(JSON.stringify(request.body), request.requestHeaders);
  const dispatch = await memoryBinding(setup);
  dispatch.schemaDigest = request.catalogue.schemaDigest;
  const claims = { silo: 'test', requester: 'alice', assistant: 'assistant',
    computer: 'computer', generation: 1, conversation: 'conversation', turn: 'turn',
    thread: 'thread', operation: request.body.params.name,
    scopes: [request.body.params.arguments['scopeId']], contentAccess: 'private',
    bodyDigest: parsed.bodyDigest, callId: metadata.callId, requestId: crypto.randomUUID(),
    contextPosition: 0, dispatch };
  const fields = await prepareSignedMemory(setup, claims, request.body, request.requestHeaders);
  return { ...claims, ...fields, ...overrides };
}
async function changeToken(request: ChangeRequest, overrides = {}) {
  const claims = await preparedChangeClaims(request, overrides);
  return setup.tokens.memoryContext(claims, Date.now() + 2000);
}
async function sendChange(request: ChangeRequest, token?: string) {
  const signed = token ?? await changeToken(request);
  const requestHeaders = { ...request.requestHeaders, 'x-memory-context': signed };
  return app.inject({ method: 'POST', url: route, headers: requestHeaders, payload: request.body });
}
async function refusedChange(request: ChangeRequest, reason?: string) {
  const response = await sendChange(request);
  expect(response.statusCode).toBe(403);
  const expected: Record<string, string> = { status: 'refused' };
  if (reason) expected['reason'] = reason;
  expect(response.json()).toEqual(expected);
}
async function changeGrant(resourceType: string, granteeKind: string, recorded: boolean) {
  const request = await changeRequest('forget');
  const granteeId = granteeKind === 'member' ? 'alice' : 'assistant';
  const subject = grantStream(resourceType, scopeId);
  const data = { resourceType, resourceId: scopeId, granteeKind, granteeId, revokedBy: 'alice' };
  if (recorded) {
    // Leave OpenFGA allowed to prove that the saved grant is checked separately.
    await setup.append(subject, 'grant.revoked', data);
  } else {
    const event = envelope('test', subject, 'grant.revoked', data);
    await setup.auth.handler.handle(event, setup.db);
  }
  await refusedChange(request);
}
const changeGrants = [
  ['memory_read', 'member', true], ['memory_read', 'assistant', true],
  ['memory_write', 'member', true], ['memory_write', 'assistant', true],
  ['memory_read', 'member', false], ['memory_read', 'assistant', false],
  ['memory_write', 'member', false], ['memory_write', 'assistant', false],
] as const;
it.each(changeGrants)('checks %s for %s (recorded=%s) before forget', changeGrant);

async function changeGrantDuringLineage(operation: 'correct' | 'forget', restore: boolean,
  recorded = true) {
  const request = await changeRequest(operation);
  const chat = await readChatFacts(setup.nats.store, 'test', 'conversation', 'turn');
  const scopeSubject = `scope-${scopeId}`;
  const before = await setup.nats.store.head(scopeSubject);
  const originalRead = setup.nats.store.readStream.bind(setup.nats.store);
  let scopeChecked = false;
  let originalDeadline: number | undefined;
  let changed = false;
  let finished = false;
  async function* readStream(subject: string, from?: number, deadline?: number,
    includeConversationCloses?: boolean) {
    const lineageRead = scopeChecked && !changed && subject === 'conversation-conversation';
    if (lineageRead) {
      expect(from).toBe(chat.sequence + 1);
      expect(includeConversationCloses).toBe(true);
      expect(deadline).toBe(originalDeadline);
      changed = true;
      const fields = { resourceType: 'memory_write', resourceId: scopeId,
        granteeKind: 'assistant', granteeId: 'assistant', revokedBy: 'alice' };
      const subject = grantStream('memory_write', scopeId);
      let revoked = envelope('test', subject, 'grant.revoked', fields);
      if (recorded) {
        revoked = await setup.append(subject, 'grant.revoked', fields);
      }
      await setup.auth.handler.handle(revoked, setup.db);
      if (restore) {
        await grantWrite('assistant');
      }
    }
    yield* originalRead(subject, from, deadline, includeConversationCloses);
    // Wait for target validation so the change happens in the final conversation-tail read.
    if (subject === scopeSubject && !scopeChecked) {
      scopeChecked = true;
      originalDeadline = deadline;
    }
    if (lineageRead) {
      expect(performance.now()).toBeLessThan(originalDeadline!);
      finished = true;
    }
  }
  // Install the race after preparation so it exercises the final signed check.
  const token = await changeToken(request);
  const reads = vi.spyOn(setup.nats.store, 'readStream').mockImplementation(readStream);
  try {
    const response = await sendChange(request, token);
    expect(changed).toBe(true);
    expect(finished).toBe(true);
    expect(response.statusCode).toBe(403);
    expect(response.json()).toEqual({ status: 'refused' });
    expect(await setup.nats.store.head(scopeSubject)).toBe(before);
  } finally {
    reads.mockRestore();
  }
}
const changedLineageGrants = [
  ['correct', false], ['correct', true], ['forget', false], ['forget', true],
] as const;
it.each(changedLineageGrants)(
  'refuses %s when its write grant changes during the lineage read (restored=%s)',
  changeGrantDuringLineage);

async function changesIamDuringLineage(operation: 'correct' | 'forget') {
  await changeGrantDuringLineage(operation, false, false);
}
it.each(['correct', 'forget'] as const)(
  'rechecks current IAM permissions during final %s validation', changesIamDuringLineage);

async function preparesLineageObservation(operation: 'correct' | 'forget') {
  const originalHead = setup.nats.store.head.bind(setup.nats.store);
  const clock = coldLookupClock();
  let observe = false;
  let delayed = false;
  async function head(subject?: string, deadline?: number, includeConversationCloses?: boolean) {
    if (observe && !delayed && deadline === undefined && subject === `scope-${scopeId}`) {
      delayed = true;
      clock.advance();
    }
    return originalHead(subject, deadline, includeConversationCloses);
  }
  const originalContext = setup.tokens.memoryContext.bind(setup.tokens);
  async function memoryContext(...args: Parameters<typeof originalContext>) {
    const signed = await originalContext(...args);
    // Start observing after the valid control; the next scope read belongs to test setup.
    if (args[0]['operation'] === operation) observe = true;
    return signed;
  }
  const positions = vi.spyOn(setup.nats.store, 'head');
  positions.mockImplementation(head);
  const contexts = vi.spyOn(setup.tokens, 'memoryContext');
  contexts.mockImplementation(memoryContext);
  try {
    await changeGrantDuringLineage(operation, false);
    expect(delayed).toBe(true);
  } finally {
    contexts.mockRestore();
    positions.mockRestore();
    clock.restore();
  }
}
it.each(['correct', 'forget'] as const)(
  'finishes the %s lineage test observations before signing its request',
  preparesLineageObservation);

async function changePolicy(value: 'ask' | 'block', operation: 'correct' | 'forget' = 'correct') {
  const request = await changeRequest(operation);
  const tool = operation === 'correct' ? correctTool : forgetTool;
  await setup.append('mcp-memory', 'mcp.tool_mode_set', { serverId: 'memory',
    connectionId: 'server', toolName: operation, toolRevision: tool.revision,
    mode: value, setBy: 'alice' });
  await publishMemory(setup);
  const position = await setup.nats.store.head('conversation-conversation');
  const appends = vi.spyOn(setup.nats.store, 'append');
  let reason: string | undefined;
  if (value === 'ask') {
    reason = 'memory_tool_configuration';
    const offeredHeaders = { ...request.requestHeaders, 'x-opencrane-tool-mode': 'allow' };
    request.requestHeaders = offeredHeaders;
  }
  await refusedChange(request, reason);
  const response = await setup.call(request.requestHeaders, request.body, route);
  expect(response.status).toBe(403);
  if (reason) {
    expect(JSON.parse(response.text)).toEqual({ status: 'refused', reason });
  }
  expect(await setup.nats.store.head('conversation-conversation')).toBe(position);
  for (const [command] of appends.mock.calls) {
    const event = z.object({ type: z.string() }).parse(command.event);
    expect(event.type).not.toBe('tool.approval_requested');
  }
  appends.mockRestore();
}
async function correctPolicy(value: 'ask' | 'block') {
  await changePolicy(value);
}
it.each(['ask', 'block'] as const)('checks correct policy independently of recall: %s', correctPolicy);

async function changeScope(kind: 'group' | 'assistant_notes', loaded: boolean) {
  const assistant = await history(setup.nats.store, 'assistant-assistant', 'test');
  expect(assistant[0]?.event.data).toMatchObject({ kind: 'team' });
  const request = await changeRequest('forget');
  const owner = kind === 'group' ? 'sales' : 'assistant';
  const otherScope = memoryScopeId('test', kind, owner);
  if (loaded) {
    const saved = await contextRecord();
    const loadedEvidence = { ...saved, action: 'loaded', delivery: 'recall',
      callDigest: 'c'.repeat(64), dispatchDigest: 'd'.repeat(64), byteCount: 1,
      additions: [{ scopeId: otherScope, memoryId: 'other', revision: 1 }],
      scopePositions: [{ scopeId: otherScope, position: 0 }] };
    await seedEvidence(loadedEvidence);
    await refusedChange(request);
  } else {
    request.body.params.arguments['scopeId'] = otherScope;
    await refusedChange(request, 'agent_person_scope_only');
  }
}
it.each([['group', false], ['assistant_notes', false], ['group', true]] as const)(
  'refuses %s scope (already loaded=%s) for forget',
  teamFixture, changeScope);

async function changedTargetProof(change: string) {
  const currentRevision = change === 'old' ? 2 : 1;
  const request = await changeRequest('forget', true, currentRevision);
  const input = request.body.params.arguments;
  const saved = await contextRecord();
  const token = await changeToken(request);
  const parsed = parseMemoryRequest(JSON.stringify(request.body), request.requestHeaders);
  const context = await verifyMemoryContext(token, setup.identity, parsed);
  let generation = saved.inputGeneration;
  let memoryId = String(input['memoryId']);
  const revision = 1;
  if (change === 'turn') context.turn = 'other-turn';
  if (change === 'computer') context.generation = 2;
  if (change === 'input') generation = 'other-input';
  if (change === 'missing') {
    const chat = await readChatFacts(setup.nats.store, 'test', 'conversation', 'turn');
    memoryId = chat.memoryContext!.references[1]!.memoryId;
  }
  if (change === 'unloaded') {
    memoryId = 'fact_20';
    input['memoryId'] = memoryId;
  }
  const { recallProof } = await import('@opencrane/memory-recall/proof');
  input['recallProof'] = recallProof(testAuthConfig().cookieSecret, context,
    [{ memoryId, revision }], generation);
  await refusedChange(request);
}
it.each(['turn', 'computer', 'input', 'old', 'missing', 'unloaded'])(
  'refuses a target proof with %s evidence', changedTargetProof);

async function correctionDependencies(change: 'self' | 'selective') {
  const request = await changeRequest('correct');
  const input = request.body.params.arguments;
  const dependencies = z.array(z.object({ scopeId: z.string(), memoryId: z.string(),
    revision: z.number() })).parse(input['dependsOn']);
  if (change === 'self') {
    dependencies.push({ scopeId, memoryId: String(input['memoryId']), revision: 1 });
  } else {
    dependencies.pop();
  }
  input['dependsOn'] = dependencies;
  await refusedChange(request);
}
it.each(['self', 'selective'] as const)(
  'refuses %s correction dependencies', correctionDependencies);

async function saveHumanCorrection(memoryId: string) {
  const data = { schemaVersion: 1, scopeId, scopeKind: 'person', ownerId: 'alice', memoryId,
    revision: 2, expectedRevision: 1, supersedes: { memoryId, revision: 1 }, reason: 'human',
    kind: 'fact', pinned: false, expiresAt: null, sources: [], dependsOn: [],
    ciphertext: 'A'.repeat(40), keyId: `key:${'a'.repeat(64)}` };
  const event = envelope('test', `scope-${scopeId}`, 'memory.corrected', data);
  event.principal = { kind: 'human', id: 'alice' };
  event.source = 'opencrane-server';
  await setup.nats.seed([event]);
}
async function changedBeforeBackend() {
  const request = await changeRequest('forget');
  const token = await changeToken(request);
  await saveHumanCorrection(String(request.body.params.arguments['memoryId']));
  const response = await sendChange(request, token);
  expect(response.json()).toEqual({ status: 'refused' });
}
it('refuses a human correction saved after signing and before the backend check',
  changedBeforeBackend);
async function wrongChangeOperation() {
  const request = await changeRequest('correct');
  // Use forget's references so a dependency refusal cannot hide a missing operation check.
  const chat = await readChatFacts(setup.nats.store, 'test', 'conversation', 'turn');
  request.body.params.arguments['dependsOn'] = chat.memoryContext!.references;
  const token = await changeToken(request, { operation: 'forget' });
  const response = await sendChange(request, token);
  expect(response.json()).toEqual({ status: 'refused' });
}
it('refuses a forget pass with a correct body', wrongChangeOperation);
async function strictChangeInputs(operation: 'correct' | 'forget') {
  const request = await changeRequest(operation);
  const input = request.body.params.arguments;
  input['unexpected'] = true;
  function parse() {
    return parseMemoryRequest(JSON.stringify(request.body), request.requestHeaders);
  }
  expect(parse).toThrow();
}
it.each(['correct', 'forget'] as const)('keeps %s inputs strict', strictChangeInputs);
async function missingChangeTool() {
  const request = await changeRequest('correct');
  const catalogue = catalogueEvidence([recallTool, forgetTool]);
  await setup.append('mcp-memory', 'mcp.server_discovered', { serverId: 'memory',
    connectionId: 'server', accountMode: 'none', ...catalogue });
  await reviewCatalogue(setup, 'memory');
  await mode(setup, 'allow');
  await publishMemory(setup);
  request.catalogue = catalogue;
  await refusedChange(request);
}
it('denies correct when the reviewed catalogue has no correct tool', missingChangeTool);

const backendDelays = [
  ['recall', 'history'], ['recall', 'IAM'],
  ['correct', 'history'], ['correct', 'IAM'],
  ['forget', 'history'], ['forget', 'IAM'],
] as const;
async function delayedBackend(operation: 'recall' | 'correct' | 'forget',
  step: 'history' | 'IAM', revoke = false) {
  let body: unknown = call;
  let requestHeaders = headers;
  let token = '';
  let change: ChangeRequest | undefined;
  if (operation === 'recall') {
    // Sign only after the server finishes the deliberately slow preparation.
  } else {
    const request = await changeRequest(operation, false);
    body = request.body;
    requestHeaders = request.requestHeaders;
    change = request;
  }
  const clock = memoryClock();
  async function delay() {
    clock.advance(2200);
    if (revoke) {
      const revokedGrant = { resourceType: 'memory_read', resourceId: scopeId,
        granteeKind: 'member', granteeId: 'alice', revokedBy: 'alice' };
      await setup.append(grantStream('memory_read', scopeId), 'grant.revoked', revokedGrant);
    }
  }
  const timing = timeMemoryPath(setup, step, delay);
  try {
    if (operation === 'recall') {
      if (revoke) {
        const claims = await recallClaims(setup);
        const preparing = await preparationToken(setup, claims);
        const request = { method: 'POST' as const, url: `${route}/prepare`, payload: call,
          headers: { ...headers, 'x-memory-context': preparing } };
        const response = await app.inject(request);
        expect(response.statusCode).toBe(403);
        expect(response.json()).toEqual({ status: 'refused' });
        timing.report(operation, revoke);
        expect(timing.delayed()).toBe(true);
        return;
      }
      token = await signedRecall(setup);
    }
    if (change) {
      token = await changeToken(change);
    }
    const forwardedHeaders = { ...requestHeaders, 'content-type': 'application/json',
      'x-memory-context': token };
    const payload = JSON.stringify(body);
    const request = { method: 'POST' as const, url: route, payload, headers: forwardedHeaders };
    const response = await app.inject(request);
    timing.report(operation, revoke);
    expect(timing.delayed()).toBe(true);
    if (revoke) {
      expect(response.statusCode).toBe(403);
      expect(response.json()).toEqual({ status: 'refused' });
    } else {
      expect(response.statusCode, response.body).toBe(200);
      expect(timing.preparedBeforeAccess()).toBe(true);
    }
  } finally {
    timing.restore();
  }
}
it.each(backendDelays)('allows %s after a slow backend %s read', delayedBackend);
async function revokedDuringBackend(operation: 'recall' | 'correct' | 'forget',
  step: 'history' | 'IAM') {
  await delayedBackend(operation, step, true);
}
const revokedChangeDelays = [
  ['correct', 'history'], ['correct', 'IAM'], ['forget', 'history'], ['forget', 'IAM'],
] as const;
it.each(revokedChangeDelays)(
  'refuses the final %s pass revoked during a slow backend %s read', revokedDuringBackend);
async function revokedRecallPreparation(step: 'history' | 'IAM') {
  await delayedBackend('recall', step, true);
}
it.each(['history', 'IAM'] as const)(
  'refuses recall preparation revoked during a slow backend %s read', revokedRecallPreparation);

async function expiresAfterPreparation(operation: 'correct' | 'forget') {
  const request = await changeRequest(operation, false);
  const clock = memoryClock();
  const token = await changeToken(request);
  const before = await setup.nats.store.head(`scope-${scopeId}`);
  const append = setup.nats.store.append.bind(setup.nats.store);
  let attempted = false;
  async function expire(command: Parameters<typeof append>[0]) {
    const event = z.object({ type: z.string() }).parse(command.event);
    if (event.type === 'memory.corrected' || event.type === 'memory.forgotten') {
      attempted = true;
      clock.advance(2001);
    }
    return append(command);
  }
  vi.spyOn(setup.nats.store, 'append').mockImplementation(expire);
  const response = await sendChange(request, token);
  expect(attempted).toBe(true);
  expect(response.statusCode, response.body).toBe(403);
  expect(response.json()).toEqual({ status: 'refused' });
  expect(await setup.nats.store.head(`scope-${scopeId}`)).toBe(before);
}
it.each(['correct', 'forget'] as const)(
  'refuses %s when its original access deadline expires after preparation', expiresAfterPreparation);

async function refusesPreparation(change: 'missing' | 'reused' | 'expired' | 'mismatched') {
  const original = await signedRecall(setup);
  const claims = decodeJwt(original);
  if (change === 'missing') delete claims['preparationId'];
  if (change === 'mismatched') claims['inputGeneration'] = 'another-input';
  const request = { method: 'POST' as const, url: route, payload: call,
    headers: { ...headers, 'x-memory-context': original } };
  if (change === 'reused') expect((await app.inject(request)).statusCode).toBe(200);
  if (change === 'expired') await pause(30_100);
  claims['dispatch'] = await memoryBinding(setup);
  request.headers['x-memory-context'] = await setup.tokens.memoryContext(claims, Date.now() + 2000);
  const response = await app.inject(request);
  expect(response.statusCode).toBe(403);
  expect(response.json()).toEqual({ status: 'refused' });
}
it.each(['missing', 'reused', 'expired', 'mismatched'] as const)(
  'refuses a %s recall preparation', refusesPreparation, 40_000);

async function gatewayPreparation(operation: 'recall' | 'correct' | 'forget',
  step: 'history' | 'IAM') {
  let body: Record<string, unknown> = call;
  let requestHeaders = headers;
  if (operation !== 'recall') {
    const request = await changeRequest(operation, false);
    body = request.body;
    requestHeaders = request.requestHeaders;
  }
  const clock = memoryClock();
  function delay() {
    clock.advance(2200);
    return Promise.resolve();
  }
  const timing = timeMemoryPath(setup, step, delay);
  try {
    const response = await setup.call(requestHeaders, body, route);
    expect(timing.delayed()).toBe(true);
    expect(response.status, response.text).toBe(200);
    expect(decodeJwt(capability)['preparationId']).toEqual(expect.any(String));
    expect(timing.preparedBeforeAccess()).toBe(true);
  } finally {
    timing.restore();
  }
}
it.each(backendDelays)(
  'prepares %s through the real gateway before signing after slow %s', gatewayPreparation);

async function usesOnlyPreparedReceipts() {
  const signed = await signedRecall(setup);
  const receipts = vi.spyOn(setup.auth, 'applied');
  try {
    const request = { method: 'POST' as const, url: route, payload: call,
      headers: { ...headers, 'x-memory-context': signed } };
    const response = await app.inject(request);
    expect(response.statusCode).toBe(200);
    expect(receipts).not.toHaveBeenCalled();
  } finally {
    receipts.mockRestore();
  }
}
it('uses prepared IAM receipts without loading them inside the signed recall',
  usesOnlyPreparedReceipts);

async function reusedForgetPreparation() {
  memoryClock();
  const request = await changeRequest('forget', false);
  const original = await changeToken(request);
  const first = await sendChange(request, original);
  expect(first.statusCode, first.body).toBe(200);
  const claims = decodeJwt(original);
  claims['dispatch'] = await memoryBinding(setup);
  const reused = await setup.tokens.memoryContext(claims, Date.now() + 2000);
  const response = await sendChange(request, reused);
  expect(response.json()).toEqual({ status: 'refused' });
}
it('refuses a reused Forget preparation with a fresh signed pass', reusedForgetPreparation);

async function revokedDuringCorrectPreparation() {
  const request = await changeRequest('correct', false);
  const readStream = setup.nats.store.readStream.bind(setup.nats.store);
  let revoked = false;
  async function* slowScope(...args: Parameters<typeof readStream>) {
    yield* readStream(...args);
    if (args[0] === `scope-${scopeId}` && !revoked) {
      revoked = true;
      await pause(2200);
      const fields = { resourceType: 'memory_write', resourceId: scopeId,
        granteeKind: 'member', granteeId: 'alice', revokedBy: 'alice' };
      await setup.append(grantStream('memory_write', scopeId), 'grant.revoked', fields);
    }
  }
  const reads = vi.spyOn(setup.nats.store, 'readStream');
  reads.mockImplementation(slowScope);
  let signed: string;
  try {
    signed = await changeToken(request);
  } finally {
    reads.mockRestore();
  }
  expect(revoked).toBe(true);
  expect(decodeJwt(signed)['preparationId']).toEqual(expect.any(String));
  const response = await sendChange(request, signed);
  expect(response.json()).toEqual({ status: 'refused' });
}
it('refuses revocation during slow Correct preparation with a fresh pass',
  revokedDuringCorrectPreparation);

async function invalidChangePreparation(operation: 'correct' | 'forget',
  change: 'missing' | 'expired' | 'mismatched') {
  const request = await changeRequest(operation, false);
  const original = await changeToken(request);
  const claims = decodeJwt(original);
  expect(claims['preparationId']).toEqual(expect.any(String));
  if (change === 'missing') {
    delete claims['preparationId'];
  }
  if (change === 'mismatched') {
    claims['requestId'] = crypto.randomUUID();
  }
  if (change === 'expired') {
    await pause(30_100);
  }
  claims['dispatch'] = await memoryBinding(setup);
  const signed = await setup.tokens.memoryContext(claims, Date.now() + 2000);
  const response = await sendChange(request, signed);
  expect(response.json()).toEqual({ status: 'refused' });
}
const invalidChangePreparations = [
  ['correct', 'missing'], ['correct', 'expired'], ['correct', 'mismatched'],
  ['forget', 'missing'], ['forget', 'expired'], ['forget', 'mismatched'],
] as const;
it.each(invalidChangePreparations)('refuses %s with a %s preparation',
  invalidChangePreparation, 40_000);

async function usesPreparedChangeReads(operation: 'correct' | 'forget') {
  memoryClock();
  const request = await changeRequest(operation, false);
  const signed = await changeToken(request);
  const receipts = vi.spyOn(setup.auth, 'applied');
  const reads = vi.spyOn(setup.nats.store, 'readStream');
  try {
    const response = await sendChange(request, signed);
    expect(response.statusCode, response.body).toBe(200);
    expect(receipts).not.toHaveBeenCalled();
    for (const [subject, from] of reads.mock.calls) {
      if (subject === `scope-${scopeId}` || subject === 'conversation-conversation') {
        expect(from).toBeGreaterThan(1);
      }
    }
  } finally {
    reads.mockRestore();
    receipts.mockRestore();
  }
}
it.each(['correct', 'forget'] as const)(
  'uses prepared history and IAM receipts inside the signed %s pass', usesPreparedChangeReads);

async function gatewayLoadedReceipts(operation: 'recall' | 'correct' | 'forget',
  otherScope: boolean) {
  const clock = memoryClock();
  let body: Record<string, unknown> = call;
  let requestHeaders = headers;
  if (operation === 'recall' && !otherScope) {
    const initial = { ...call, params: { ...call.params,
      _meta: { ...metadata, callId: 'loaded-person' } } };
    const loaded = await setup.call(headers, initial, route);
    expect(loaded.status, loaded.text).toBe(200);
  } else if (operation !== 'recall') {
    const request = await changeRequest(operation, false);
    body = request.body;
    requestHeaders = request.requestHeaders;
  }
  const requiredReceipts: string[] = [];
  if (otherScope) {
    await seedScopedFacts(setup, false);
    const notesId = memoryScopeId('test', 'assistant_notes', 'assistant');
    const notesCall = { ...call, params: { ...call.params,
      arguments: { scopeId: notesId, query: '' },
      _meta: { ...metadata, callId: 'loaded-notes' } } };
    const loaded = await setup.call(headers, notesCall, route);
    expect(loaded.status, loaded.text).toBe(200);
    const grants = await history(setup.nats.store, grantStream('memory_read', notesId), 'test');
    for (const grant of grants) requiredReceipts.push(grant.event.id);
  }
  let accessStarted = false;
  let lateReceipts = 0;
  const preparedReceipts = new Set<string>();
  const originalStarted = memoryPreparation.memoryAccessStarted;
  function startAccess(...args: Parameters<typeof originalStarted>) {
    accessStarted = true;
    return originalStarted(...args);
  }
  const originalApplied = setup.auth.applied.bind(setup.auth);
  async function applied(eventId: string) {
    if (accessStarted) {
      lateReceipts += 1;
      clock.advance(2200);
    } else {
      preparedReceipts.add(eventId);
    }
    return originalApplied(eventId);
  }
  const started = vi.spyOn(memoryPreparation, 'memoryAccessStarted').mockImplementation(startAccess);
  const receipts = vi.spyOn(setup.auth, 'applied').mockImplementation(applied);
  try {
    const response = await setup.call(requestHeaders, body, route);
    expect(accessStarted).toBe(true);
    expect(response.status, response.text).toBe(200);
    expect(lateReceipts).toBe(0);
    for (const eventId of requiredReceipts) expect(preparedReceipts.has(eventId)).toBe(true);
  } finally {
    receipts.mockRestore();
    started.mockRestore();
  }
}
const loadedReceiptCases = [
  ['recall', false], ['correct', false], ['forget', false], ['recall', true],
] as const;
it.each(loadedReceiptCases)(
  'prepares loaded receipts before gateway %s access (another scope=%s)', gatewayLoadedReceipts);

async function rejectsInvalidPreparationReply(status: number, responseBody: object) {
  const originalFetch = globalThis.fetch;
  async function fetchPreparation(input: Parameters<typeof fetch>[0],
    init?: Parameters<typeof fetch>[1]) {
    let url: string;
    if (typeof input === 'string') {
      url = input;
    } else if (input instanceof URL) {
      url = input.href;
    } else {
      url = input.url;
    }
    if (url.endsWith(`${route}/prepare`)) {
      return new Response(JSON.stringify(responseBody), { status });
    }
    return originalFetch(input, init);
  }
  const requests = vi.spyOn(globalThis, 'fetch').mockImplementation(fetchPreparation);
  try {
    await expect(signedRecall(setup)).rejects.toThrow();
  } finally {
    requests.mockRestore();
  }
}
const invalidPreparationReplies = [
  [403, { preparationId: '11111111-1111-4111-8111-111111111111', inputGeneration: 'input' }],
  [200, { status: 'refused' }],
] as const;
it.each(invalidPreparationReplies)(
  'rejects an invalid preparation reply with HTTP %s before signing', rejectsInvalidPreparationReply);

async function reportsPreparationRefusal() {
  await mode(setup, 'block');
  await expect(signedRecall(setup)).rejects.toThrow('Memory preparation refused (403)');
}
it('reports a refused preparation before signing a recall pass', reportsPreparationRefusal);

function correctionOptions() {
  return { silo: 'test', store: setup.nats.store, db: setup.db, binding: setup.binding,
    feed: { memberId }, keyDirectory: memoryFixtureDirectory(setup) };
}
function correctionStatus(namespace = 'agent-changes', commandId = 'change') {
  const config = testAuthConfig();
  const session = { sub: 'alice', orgId: 'org-acme', roles: ['member'],
    authTime: 1790856000, exp: 2000000000 };
  const cookie = `${config.cookieName}=${encodeSession(config, session)}`;
  const url = `/api/memory/${scopeId}/${namespace}/${commandId}`;
  return app.inject({ method: 'GET', url, headers: { cookie } });
}
async function savedAgentCorrection(lostReply: boolean) {
  memoryClock();
  const scope = { scopeId, scopeKind: 'person' as const, ownerId: 'alice' };
  const { remember } = await import('@opencrane/memory-changes/commands');
  await remember(correctionOptions(), 'alice', scope, { commandId: 'change', text: 'Human fact',
    kind: 'fact', pinned: false, expiresAt: null, sources: [], dependsOn: [] });
  expect((await correctionStatus()).json()).toEqual({ outcome: 'unknown' });
  const request = await changeRequest('correct', false);
  const before = await setup.nats.store.head(`scope-${scopeId}`);
  const original = setup.nats.store.append.bind(setup.nats.store);
  async function append(command: Parameters<typeof original>[0]) {
    const result = await original(command);
    const event = z.object({ type: z.string() }).parse(command.event);
    if (event.type === 'memory.corrected' && lostReply) {
      throw new Error('Lost reply');
    }
    return result;
  }
  const appends = vi.spyOn(setup.nats.store, 'append').mockImplementation(append);
  const response = await setup.call(request.requestHeaders, request.body, route);
  expect(response.status, response.text).toBe(200);
  const received = z.object({ result: z.object({ structuredContent: z.object({
    outcome: z.string() }) }) }).parse(JSON.parse(response.text));
  expect(received.result.structuredContent.outcome).toBe(lostReply ? 'unknown' : 'accepted');
  appends.mockRestore();
  const rows = await history(setup.nats.store, `scope-${scopeId}`, 'test');
  const saved = rows.at(-1)!;
  expect(saved.sequence).toBeGreaterThan(before);
  expect(rows).toHaveLength(25);
  const requestId = decodeJwt(capability)['requestId'];
  expect(saved.event).toMatchObject({ type: 'memory.corrected',
    principal: { kind: 'agent', id: 'alice' }, correlation: {
      conversation: 'conversation', turn: 'turn', request: requestId },
    data: { memoryId: 'fact_21', revision: 2, expectedRevision: 1,
      dependsOn: [{ scopeId, memoryId: 'fact_22', revision: 1 }],
      sources: [{ memberId: 'alice', commandId: 'original-statement' }] } });
  const status = await correctionStatus();
  expect(status.statusCode, status.body).toBe(200);
  expect(status.json()).toMatchObject({ outcome: 'accepted', changeId: saved.event.id,
    memoryId: 'fact_21', revision: 2, contentStatus: 'current' });
  await setup.runner.run(projection);
  expect((await correctionStatus('changes')).json()).toMatchObject({ outcome: 'saved', revision: 1 });
  expect(status.body).not.toMatch(/canary|ciphertext|keyId|recallProof/u);
  const { detailFact } = await import('@opencrane/memory-history');
  const detail = await detailFact(correctionOptions(), 'alice', scope, 'fact_21');
  expect(detail).toMatchObject({ fact: { revision: 2, text: 'Replacement private canary' } });
  await setup.runner.rebuild(projection);
  expect(await detailFact(correctionOptions(), 'alice', scope, 'fact_21')).toEqual(detail);
  const chat = await readChatFacts(setup.nats.store, 'test', 'conversation', 'turn');
  expect(chat.memoryContext?.references).toContainEqual({ scopeId, memoryId: 'fact_21', revision: 1 });
  const next = await setup.call(headers, call, route);
  expect(next.status).toBe(403);
  expect(await setup.nats.store.head(`scope-${scopeId}`)).toBe(saved.sequence);
  const { correct } = await import('@opencrane/memory-changes/correct');
  await correct(correctionOptions(), 'alice', { scopeId, memoryId: 'fact_21' }, {
    commandId: 'human-correction', expectedRevision: 2, text: 'Later replacement',
    kind: 'fact', pinned: false, expiresAt: null });
  const decrypts = vi.spyOn(crypto, 'createDecipheriv');
  decrypts.mockClear();
  expect((await correctionStatus()).json()).toMatchObject({ revision: 2,
    contentStatus: 'superseded' });
  const keysBefore = readdirSync(memoryFixtureDirectory(setup));
  await setup.append(`scope-${scopeId}`, 'memory.forgotten', { scopeId, memoryId: 'fact_21' });
  const erased = await correctionStatus();
  expect(erased.json()).toMatchObject({ outcome: 'accepted', revision: 2,
    contentStatus: 'erased' });
  // Allow one session-cookie decryption per HTTP status read.
  const decryptionCount = decrypts.mock.calls.length;
  decrypts.mockRestore();
  expect(decryptionCount).toBe(2);
  expect(readdirSync(memoryFixtureDirectory(setup))).toEqual(keysBefore);
}
it.each([false, true])('saves one agent correction and recovers only its receipt (lost=%s)',
  savedAgentCorrection);

async function revokeCorrectionAtAppend() {
  const request = await changeRequest('correct', false);
  const token = await changeToken(request);
  const before = await setup.nats.store.head(`scope-${scopeId}`);
  const original = setup.nats.store.append.bind(setup.nats.store);
  let intercepted = false;
  async function append(command: Parameters<typeof original>[0]) {
    const event = z.object({ type: z.string() }).parse(command.event);
    if (event.type === 'memory.corrected') {
      intercepted = true;
      const fields = { resourceType: 'memory_write', resourceId: scopeId,
        granteeKind: 'assistant', granteeId: 'assistant', revokedBy: 'alice' };
      await setup.append(grantStream('memory_write', scopeId), 'grant.revoked', fields);
    }
    return original(command);
  }
  const appends = vi.spyOn(setup.nats.store, 'append').mockImplementation(append);
  try {
    const response = await sendChange(request, token);
    expect(intercepted).toBe(true);
    expect(response.statusCode).toBe(403);
    expect(response.json()).toEqual({ status: 'refused' });
    expect(await setup.nats.store.head(`scope-${scopeId}`)).toBe(before);
  } finally {
    appends.mockRestore();
  }
}
it('refuses an agent correction revoked inside the append boundary', revokeCorrectionAtAppend);

async function racedCorrection(changed: boolean) {
  memoryClock();
  const first = await changeRequest('correct', false);
  const second = structuredClone(first);
  if (changed) {
    second.body.params.arguments['text'] = 'Changed replacement';
  }
  const firstClaims = await preparedChangeClaims(first);
  const secondClaims = await preparedChangeClaims(second);
  const before = await setup.nats.store.head(`scope-${scopeId}`);
  const firstToken = await setup.tokens.memoryContext(firstClaims, Date.now() + 2000);
  const secondToken = await setup.tokens.memoryContext(secondClaims, Date.now() + 2000);
  const entered = Promise.withResolvers<void>();
  const saved = Promise.withResolvers<void>();
  const originalHistory = commandHistory.commandHistory;
  let initialReads = 0;
  async function readCommand(...args: Parameters<typeof originalHistory>) {
    const state = await originalHistory(...args);
    if (args[1].principalKind !== 'agent' || initialReads >= 2) {
      return state;
    }
    initialReads += 1;
    expect(state.original).toBeUndefined();
    // Give both commands the same unsaved state. Let the second reach its lock after
    // the first releases it, so it must discover the saved event through the locked read.
    if (initialReads === 1) {
      await entered.promise;
    } else {
      entered.resolve();
      await saved.promise;
    }
    return state;
  }
  vi.spyOn(commandHistory, 'commandHistory').mockImplementation(readCommand);
  const originalCorrect = correctionCommands.correct;
  let calls = 0;
  async function correct(...args: Parameters<typeof originalCorrect>) {
    calls += 1;
    try {
      return await originalCorrect(...args);
    } finally {
      saved.resolve();
    }
  }
  vi.spyOn(correctionCommands, 'correct').mockImplementation(correct);
  const firstResult = sendChange(first, firstToken);
  const secondResult = sendChange(second, secondToken);
  function endedBeforeBothEntered(): never {
    throw new Error('A correction finished before both requests entered the command');
  }
  const firstFinished = firstResult.then(endedBeforeBothEntered);
  const secondFinished = secondResult.then(endedBeforeBothEntered);
  let results;
  try {
    await Promise.race([entered.promise, firstFinished, secondFinished]);
    results = await Promise.all([firstResult, secondResult]);
  } finally {
    entered.resolve();
    saved.resolve();
    await Promise.all([firstResult, secondResult]);
  }
  expect(calls).toBe(2);
  expect(initialReads).toBe(2);
  const statuses = results.map(responseStatus);
  expect(statuses).toContain(200);
  if (changed) {
    expect(statuses).toContain(403);
  }
  const rows = await history(setup.nats.store, `scope-${scopeId}`, 'test');
  const additions = rows.filter(afterOriginal);
  function afterOriginal(row: { sequence: number }) {
    return row.sequence > before;
  }
  expect(additions).toHaveLength(1);
  expect((await correctionStatus()).json()).toMatchObject({ outcome: 'accepted', revision: 2,
    changeId: additions[0]!.event.id });
}
function responseStatus(response: { statusCode: number }) {
  return response.statusCode;
}
it.each([false, true])('saves one correction when command attempts race (changed=%s)', racedCorrection);

const invalidCorrections = ['proof', 'requester', 'thread', 'generation', 'stale', 'expiry',
  'mixed', 'target revision', 'sources', 'lost access'] as const;
async function invalidChange(change: typeof invalidCorrections[number],
  operation: 'correct' | 'forget' = 'correct') {
  const request = await changeRequest(operation, false);
  const input = request.body.params.arguments;
  if (change === 'proof') {
    input['recallProof'] = 'forged-proof';
  }
  if (change === 'sources') {
    input['sources'] = [];
  }
  if (change === 'target revision') {
    input['dependsOn'] = [{ scopeId, memoryId: 'fact_21', revision: 2 }];
  }
  if (change === 'mixed') {
    const saved = await contextRecord();
    const otherScope = memoryScopeId('test', 'group', 'sales');
    await seedEvidence({ ...saved, action: 'loaded', delivery: 'recall',
      callDigest: 'c'.repeat(64), dispatchDigest: 'd'.repeat(64), byteCount: 1,
      additions: [{ scopeId: otherScope, memoryId: 'foreign', revision: 1 }],
      scopePositions: [{ scopeId: otherScope, position: 0 }] });
  }
  if (change === 'sources') {
    const response = await setup.call(request.requestHeaders, request.body, route);
    expect(response.status).toBe(403);
    return;
  }
  const overrides: Record<string, unknown> = {};
  if (change === 'requester') {
    overrides['requester'] = 'bob';
  }
  if (change === 'thread') {
    overrides['thread'] = 'other-thread';
  }
  if (change === 'generation') {
    overrides['generation'] = 2;
  }
  const token = await changeToken(request, overrides);
  if (change === 'stale') {
    await saveHumanCorrection('fact_21');
  }
  if (change === 'lost access') {
    await setup.append(grantStream('memory_write', scopeId), 'grant.revoked', {
      resourceType: 'memory_write', resourceId: scopeId, granteeKind: 'member',
      granteeId: 'alice', revokedBy: 'alice' });
  }
  const before = await setup.nats.store.head(`scope-${scopeId}`);
  const clock = coldLookupClock();
  if (change === 'expiry') {
    clock.advance();
  }
  try {
    const response = await sendChange(request, token);
    expect(response.statusCode, response.body).toBe(403);
    expect(await setup.nats.store.head(`scope-${scopeId}`)).toBe(before);
  } finally {
    clock.restore();
  }
}
async function invalidCorrection(change: typeof invalidCorrections[number]) {
  await invalidChange(change);
}
it.each(invalidCorrections)('refuses an agent correction with %s', invalidCorrection);

async function removedDuringCorrectionStaging() {
  const request = await changeRequest('correct', false);
  const before = await setup.nats.store.head(`scope-${scopeId}`);
  const token = await changeToken(request);
  const originalRead = setup.nats.store.readStream.bind(setup.nats.store);
  const originalCipher = crypto.createCipheriv;
  let staged = false;
  let removed = false;
  let unavailable = false;
  let stagedAccessChecks = 0;
  function createCipher(...args: Parameters<typeof originalCipher>) {
    const cipher = originalCipher(...args);
    staged = true;
    return cipher;
  }
  async function* readStream(...args: Parameters<typeof originalRead>) {
    if (staged && args[0] === 'mcp-memory') {
      stagedAccessChecks += 1;
    }
    if (staged && !removed && args[0] === 'mcp-memory') {
      removed = true;
      await setup.append('member-alice', 'member.removed', {
        memberId: 'alice', removedBy: 'owner' });
    }
    if (removed && args[0] === 'assistant-assistant') {
      unavailable = true;
      throw new Error('Dependency unavailable');
    }
    yield* originalRead(...args);
  }
  const cipher = vi.spyOn(crypto, 'createCipheriv');
  cipher.mockImplementationOnce(createCipher);
  const reads = vi.spyOn(setup.nats.store, 'readStream');
  reads.mockImplementation(readStream);
  const corrections = vi.spyOn(correctionCommands, 'correct');
  try {
    const response = await sendChange(request, token);
    expect(corrections).toHaveBeenCalledTimes(1);
    await expect(corrections.mock.results[0]!.value).rejects.toBeInstanceOf(MemberAccessRefused);
    expect(stagedAccessChecks).toBe(1);
    expect(removed).toBe(true);
    expect(unavailable).toBe(true);
    expect(response.statusCode).toBe(403);
    expect(response.json()).toEqual({ status: 'refused' });
    expect(await setup.nats.store.head(`scope-${scopeId}`)).toBe(before);
  } finally {
    corrections.mockRestore();
    reads.mockRestore();
    cipher.mockRestore();
  }
}
it('keeps a staged correction refused after member removal and a later dependency error',
  removedDuringCorrectionStaging);

async function correctionExpiresAtAppend() {
  const request = await changeRequest('correct', false);
  const rows = await history(setup.nats.store, `scope-${scopeId}`, 'test');
  const fields = z.object({ memoryId: z.string(), expiresAt: z.string().nullable() });
  let expires = 0;
  for (const row of rows) {
    const fact = fields.parse(row.event.data);
    if (fact.memoryId === 'fact_21') {
      expires = Date.parse(fact.expiresAt!);
    }
  }
  expect(expires).toBeGreaterThan(Date.now());
  const before = await setup.nats.store.head(`scope-${scopeId}`);
  const token = await changeToken(request);
  const original = setup.nats.store.append.bind(setup.nats.store);
  const clock = vi.spyOn(Date, 'now');
  async function append(command: Parameters<typeof original>[0]) {
    const event = z.object({ type: z.string() }).parse(command.event);
    if (event.type === 'memory.corrected') {
      clock.mockReturnValue(expires);
    }
    return original(command);
  }
  const appends = vi.spyOn(setup.nats.store, 'append');
  appends.mockImplementation(append);
  try {
    const response = await sendChange(request, token);
    expect(response.statusCode, response.body).toBe(403);
    expect(await setup.nats.store.head(`scope-${scopeId}`)).toBe(before);
  } finally {
    appends.mockRestore();
    clock.mockRestore();
  }
}
it('refuses a correction whose loaded target expires inside append',
  { meta: { correctionExpiry: true } }, correctionExpiresAtAppend);

async function changedPendingCorrection() {
  const request = await changeRequest('correct', false);
  const before = await setup.nats.store.head(`scope-${scopeId}`);
  const appends = vi.spyOn(setup.nats.store, 'append');
  appends.mockResolvedValueOnce({ status: 'unavailable', cause: new Error('Reply lost') });
  try {
    const first = await sendChange(request);
    expect(first.json()).toMatchObject({ result: { structuredContent: { outcome: 'unknown' } } });
    request.body.params.arguments['text'] = 'Changed replacement';
    const changed = await sendChange(request);
    expect(changed.statusCode, changed.body).toBe(403);
    expect(appends.mock.calls.length).toBe(1);
    expect((await correctionStatus()).json()).toEqual({ outcome: 'unknown' });
    expect(await setup.nats.store.head(`scope-${scopeId}`)).toBe(before);
  } finally {
    appends.mockRestore();
  }
}
it('refuses changed input while an agent correction remains unknown', changedPendingCorrection);

async function correctionInvalidatesDependency() {
  const request = await changeRequest('correct', false);
  const before = await setup.nats.store.head(`scope-${scopeId}`);
  const response = await sendChange(request);
  expect(response.statusCode, response.body).toBe(403);
  expect(await setup.nats.store.head(`scope-${scopeId}`)).toBe(before);
}
it('refuses a correction that would invalidate another loaded dependency',
  { meta: { correctionDependency: true } }, correctionInvalidatesDependency);

async function publicationActivity(change: 'loaded' | 'closed' | 'unrelated',
  operation: 'correct' | 'forget' = 'correct') {
  const request = await changeRequest(operation, false);
  const eventType = operation === 'correct' ? 'memory.corrected' : 'memory.forgotten';
  const prepared = await contextRecord();
  const token = await changeToken(request);
  const before = await setup.nats.store.head(`scope-${scopeId}`);
  const original = setup.nats.store.append.bind(setup.nats.store);
  const originalRead = setup.nats.store.readStream.bind(setup.nats.store);
  let publicationDeadline: number | undefined;
  let checkedTail = false;
  let intercepted = false;
  let publicationResult: Awaited<ReturnType<typeof original>> | undefined;
  async function append(command: Parameters<typeof original>[0]) {
    const event = z.object({ type: z.string() }).parse(command.event);
    if (event.type === eventType) {
      intercepted = true;
      publicationDeadline = command.deadline;
      if (change === 'closed') {
        await setup.append('participation-conversation', 'conversation.closed', {
          conversationId: 'conversation', closedBy: 'alice' });
      } else if (change === 'loaded') {
        await seedEvidence({ ...prepared, action: 'loaded', reason: 'none', delivery: 'recall',
          callDigest: 'e'.repeat(64), dispatchDigest: 'f'.repeat(64), byteCount: 1,
          additions: [{ scopeId, memoryId: 'fact_20', revision: 1 }] });
      } else {
        await setup.append('member-unrelated', 'member.invited', {
          memberId: 'unrelated', email: 'unrelated@example.test',
          invitationId: 'unrelated-invitation', role: 'member', invitedBy: 'alice' });
      }
    }
    const result = await original(command);
    if (event.type === eventType) {
      publicationResult = result;
    }
    return result;
  }
  async function* readStream(...args: Parameters<typeof originalRead>) {
    if (intercepted && args[0] === 'conversation-conversation') {
      expect(args[1]).toBeGreaterThan(1);
      expect(args[2]).toBe(publicationDeadline);
      expect(args[3]).toBe(true);
      checkedTail = true;
    }
    yield* originalRead(...args);
  }
  const reads = vi.spyOn(setup.nats.store, 'readStream').mockImplementation(readStream);
  const appends = vi.spyOn(setup.nats.store, 'append').mockImplementation(append);
  try {
    const response = await sendChange(request, token);
    expect(intercepted).toBe(true);
    expect(checkedTail).toBe(true);
    if (change === 'unrelated') {
      expect(publicationResult).toMatchObject({ status: 'appended' });
      expect(response.statusCode, response.body).toBe(200);
      expect(response.json()).toMatchObject({ result: { structuredContent: {
        outcome: 'accepted', revision: 2 } } });
    } else {
      expect(response.statusCode, response.body).toBe(403);
      expect(await setup.nats.store.head(`scope-${scopeId}`)).toBe(before);
    }
  } finally {
    reads.mockRestore();
    appends.mockRestore();
  }
}
async function correctionPublicationActivity(change: 'loaded' | 'closed' | 'unrelated') {
  await publicationActivity(change);
}
it.each(['loaded', 'closed', 'unrelated'] as const)(
  'checks %s conversation activity before publishing a correction', correctionPublicationActivity);

async function closedBeforePublicationWithUnavailableMembership(operation: 'correct' | 'forget') {
  const request = await changeRequest(operation, false);
  const eventType = operation === 'correct' ? 'memory.corrected' : 'memory.forgotten';
  const token = await changeToken(request);
  const before = await setup.nats.store.head(`scope-${scopeId}`);
  const originalAppend = setup.nats.store.append.bind(setup.nats.store);
  const originalRead = setup.nats.store.readStream.bind(setup.nats.store);
  let publishing = false;
  let closureSeen = false;
  async function append(command: Parameters<typeof originalAppend>[0]) {
    const event = z.object({ type: z.string() }).parse(command.event);
    if (event.type === eventType) {
      await setup.append('participation-conversation', 'conversation.closed', {
        conversationId: 'conversation', closedBy: 'alice' });
      publishing = true;
    }
    return originalAppend(command);
  }
  async function* readStream(...args: Parameters<typeof originalRead>) {
    if (closureSeen && args[0] === 'member-alice') {
      throw new Error('Membership store unavailable');
    }
    for await (const row of originalRead(...args)) {
      if (publishing && row.event.type === 'conversation.closed') {
        closureSeen = true;
      }
      yield row;
    }
  }
  const appends = vi.spyOn(setup.nats.store, 'append').mockImplementation(append);
  const reads = vi.spyOn(setup.nats.store, 'readStream').mockImplementation(readStream);
  // Keep the signed deadline valid while testing the saved closure refusal.
  vi.useFakeTimers({ toFake: ['Date', 'performance'] });
  try {
    const response = await sendChange(request, token);
    expect(closureSeen).toBe(true);
    expect(await setup.nats.store.head(`scope-${scopeId}`)).toBe(before);
    expect(response.statusCode, response.body).toBe(403);
    expect(response.json()).toEqual({ status: 'refused' });
  } finally {
    vi.useRealTimers();
    reads.mockRestore();
    appends.mockRestore();
  }
}
it.each(['correct', 'forget'] as const)(
  'keeps %s refused after closure when a later membership read is unavailable',
  closedBeforePublicationWithUnavailableMembership);

async function removedBeforePublication(throws: boolean,
  operation: 'correct' | 'forget' = 'correct') {
  const request = await changeRequest(operation, false);
  const eventType = operation === 'correct' ? 'memory.corrected' : 'memory.forgotten';
  const token = await changeToken(request);
  const before = await setup.nats.store.head(`scope-${scopeId}`);
  const original = setup.nats.store.append.bind(setup.nats.store);
  const originalHead = setup.nats.store.head.bind(setup.nats.store);
  let removed = false;
  let dependencyFailed = false;
  async function append(command: Parameters<typeof original>[0]) {
    const event = z.object({ type: z.string() }).parse(command.event);
    if (event.type === eventType) {
      await setup.append('member-alice', 'member.removed', {
        memberId: 'alice', removedBy: 'owner' });
      removed = true;
    }
    const result = await original(command);
    if (throws && event.type === eventType && result.status === 'unavailable') {
      if (!(result.cause instanceof Error)) {
        throw new Error('Missing publication refusal');
      }
      throw result.cause;
    }
    return result;
  }
  async function head(...args: Parameters<typeof originalHead>) {
    if (removed && args[0] === 'assistant-assistant') {
      dependencyFailed = true;
      throw new Error('Dependency unavailable');
    }
    return originalHead(...args);
  }
  const corrections = operation === 'correct'
    ? vi.spyOn(correctionCommands, 'correct') : vi.spyOn(forgetCommands, 'forget');
  const appends = vi.spyOn(setup.nats.store, 'append').mockImplementation(append);
  const heads = vi.spyOn(setup.nats.store, 'head').mockImplementation(head);
  try {
    const response = await sendChange(request, token);
    expect(response.statusCode, response.body).toBe(403);
    expect(removed).toBe(true);
    expect(dependencyFailed).toBe(false);
    expect(corrections).toHaveBeenCalledTimes(1);
    await expect(corrections.mock.results[0]!.value).rejects.toBeInstanceOf(MemberAccessRefused);
    expect(await setup.nats.store.head(`scope-${scopeId}`)).toBe(before);
    expect(response.json()).toEqual({ status: 'refused' });
  } finally {
    corrections.mockRestore();
    heads.mockRestore();
    appends.mockRestore();
  }
}
async function removedBeforeCorrectionPublication(throws: boolean) {
  await removedBeforePublication(throws);
}
it.each([false, true])(
  'keeps saved removal ahead of publication dependency errors (throws=%s)',
  removedBeforeCorrectionPublication);

async function recordCleanup(changeId: string, outcome: 'unavailable' | 'completed') {
  const id = crypto.randomUUID();
  const data = { schemaVersion: 1, scopeId, scopeKind: 'person', ownerId: 'alice',
    changeId, outcome, ...(outcome === 'unavailable' ? { failureCode: 'retry_exhausted' } : {}) };
  const event = memoryCleanupRecordedEventSchema.parse({ id, commandId: id,
    silo: 'test', subject: `scope-${scopeId}`, type: 'memory.cleanup_recorded',
    source: 'opencrane-worker', time: new Date().toISOString(),
    principal: { kind: 'system', id: 'opencrane-worker' }, correlation: {}, data });
  await setup.nats.seed([event]);
  return event;
}

async function savedAgentForget(lostReply: boolean) {
  const request = await changeRequest('forget', false);
  const scope = { scopeId, scopeKind: 'person' as const, ownerId: 'alice' };
  const { remember } = await import('@opencrane/memory-changes/commands');
  await remember(correctionOptions(), 'alice', scope, { commandId: 'change', text: 'Human fact',
    kind: 'fact', pinned: false, expiresAt: null, sources: [], dependsOn: [] });
  expect((await correctionStatus()).json()).toEqual({ outcome: 'unknown' });
  const before = await history(setup.nats.store, `scope-${scopeId}`, 'test');
  const original = setup.nats.store.append.bind(setup.nats.store);
  async function append(command: Parameters<typeof original>[0]) {
    const result = await original(command);
    const event = z.object({ type: z.string() }).parse(command.event);
    if (event.type === 'memory.forgotten') {
      expect(result.status).toBe('appended');
      if (lostReply) {
        throw new Error('Lost reply');
      }
    }
    return result;
  }
  const appends = vi.spyOn(setup.nats.store, 'append').mockImplementation(append);
  // Hold time still so this case tests receipt recovery after a real accepted append.
  vi.useFakeTimers({ toFake: ['Date', 'performance'] });
  let response;
  try {
    response = await setup.call(request.requestHeaders, request.body, route);
  } finally {
    vi.useRealTimers();
    appends.mockRestore();
  }
  expect(response.status, response.text).toBe(200);
  const received = z.object({ result: z.object({ structuredContent: z.object({
    outcome: z.string() }) }) }).parse(JSON.parse(response.text));
  expect(received.result.structuredContent.outcome).toBe(lostReply ? 'unknown' : 'accepted');
  const rows = await history(setup.nats.store, `scope-${scopeId}`, 'test');
  expect(rows).toHaveLength(before.length + 1);
  const saved = rows.at(-1)!;
  expect(saved.event).toMatchObject({ type: 'memory.forgotten',
    principal: { kind: 'agent', id: 'alice' }, correlation: {
      conversation: 'conversation', turn: 'turn', request: decodeJwt(capability)['requestId'] },
    data: { memoryId: 'fact_21', revision: 2, expectedRevision: 1 } });
  const files = readdirSync(memoryFixtureDirectory(setup));
  const status = await correctionStatus();
  expect(status.statusCode, status.body).toBe(200);
  expect(status.json()).toMatchObject({ operation: 'forget', outcome: 'accepted',
    changeId: saved.event.id, hidden: true, cleanupStatus: 'pending' });
  expect(status.body).not.toMatch(/canary|ciphertext|keyId|recallProof|forgottenAt/u);
  await setup.runner.run(projection);
  expect((await correctionStatus('changes')).json()).toMatchObject({ outcome: 'saved', revision: 1 });
  const { readAgentChange } = await import('@opencrane/memory-changes/forget');
  const decrypts = vi.spyOn(crypto, 'createDecipheriv');
  const writes = vi.spyOn(setup.nats.store, 'append');
  await readAgentChange(correctionOptions(), 'alice', scope, 'change');
  expect(decrypts).not.toHaveBeenCalled();
  expect(writes).not.toHaveBeenCalled();
  decrypts.mockRestore();
  writes.mockRestore();
  expect(readdirSync(memoryFixtureDirectory(setup))).toEqual(files);
  const { detailFact } = await import('@opencrane/memory-history');
  function replayDecrypt(identity: MemoryIdentity, value: { ciphertext: string; keyId: string }) {
    expect(['fact_21', 'fact_22']).not.toContain(identity.memoryId);
    return keys.decrypt(identity, value);
  }
  const replayProjection = memoryProjection({ decrypt: replayDecrypt });
  const replayWrites = vi.spyOn(setup.nats.store, 'append');
  await setup.runner.rebuild(replayProjection);
  expect(replayWrites).not.toHaveBeenCalled();
  replayWrites.mockRestore();
  expect(readdirSync(memoryFixtureDirectory(setup))).toEqual(files);
  expect(await detailFact(correctionOptions(), 'alice', scope, 'fact_21')).toMatchObject({
    status: 'unavailable', reason: 'forgotten' });
  const next = await setup.call(headers, call, route);
  expect(next.status).toBe(403);
  const retry = await setup.call(request.requestHeaders, request.body, route);
  expect(retry.status).toBe(403);
  expect(await setup.nats.store.head(`scope-${scopeId}`)).toBe(saved.sequence);
  const { memoryChanges } = await import('@opencrane/memory-changes/watch-revisions');
  const chat = await readChatFacts(setup.nats.store, 'test', 'conversation', 'turn');
  const detect = memoryChanges(correctionOptions());
  await detect(chat.memoryContext!);
  const invalidated = await readChatFacts(setup.nats.store, 'test', 'conversation', 'turn');
  expect(invalidated.memoryContext).toMatchObject({ status: 'invalidated', reason: 'content_changed' });
  await recordCleanup(saved.event.id, 'unavailable');
  expect((await correctionStatus()).json()).toMatchObject({ hidden: true, cleanupStatus: 'unavailable' });
  const completed = await recordCleanup(saved.event.id, 'completed');
  expect((await correctionStatus()).json()).toMatchObject({ hidden: true,
    cleanupStatus: 'forgotten', forgottenAt: completed.time });
}
it.each([false, true])('saves one agent Forget and recovers without resending (lost=%s)',
  { meta: { correctionDependency: true } }, savedAgentForget);

async function forgetPolicy(value: 'ask' | 'block') {
  await changePolicy(value, 'forget');
}
it.each(['ask', 'block'] as const)('checks Forget policy independently of recall: %s', forgetPolicy);
async function invalidForget(change: typeof invalidCorrections[number]) {
  await invalidChange(change, 'forget');
}
it.each(['proof', 'requester', 'thread', 'generation', 'stale', 'expiry', 'mixed',
  'lost access'] as const)('refuses an agent Forget with %s', invalidForget);
async function forgetPublicationActivity(change: 'loaded' | 'closed' | 'unrelated') {
  await publicationActivity(change, 'forget');
}
it.each(['loaded', 'closed', 'unrelated'] as const)(
  'checks %s conversation activity before publishing a Forget', forgetPublicationActivity);
async function removedBeforeForgetPublication(throws: boolean) {
  await removedBeforePublication(throws, 'forget');
}
it.each([false, true])('keeps Forget refused after saved removal (throws=%s)',
  removedBeforeForgetPublication);

async function forgetWithoutKeys() {
  const request = await changeRequest('forget', false);
  const rows = await history(setup.nats.store, `scope-${scopeId}`, 'test');
  for (const row of rows) {
    const data = z.object({ memoryId: z.string(), keyId: z.string() }).parse(row.event.data);
    if (data.memoryId === 'fact_21') {
      rmSync(`${memoryFixtureDirectory(setup)}/${data.keyId.slice(4)}`);
    }
  }
  const response = await setup.call(request.requestHeaders, request.body, route);
  expect(response.status, response.text).toBe(200);
  expect((await correctionStatus()).json()).toMatchObject({ operation: 'forget', hidden: true,
    cleanupStatus: 'pending' });
}
it('accepts metadata-proved Forget without the target key', forgetWithoutKeys);

async function racedForget(other: 'forget' | 'correct') {
  const first = await changeRequest('forget', false);
  const second = structuredClone(first);
  if (other === 'correct') {
    second.body.params.name = 'correct';
    second.requestHeaders['mcp-name'] = 'correct';
    Object.assign(second.body.params.arguments, { text: 'Replacement private canary',
      kind: 'fact', pinned: false, expiresAt: null,
      dependsOn: [{ scopeId, memoryId: 'fact_22', revision: 1 }] });
  }
  const firstClaims = await preparedChangeClaims(first);
  const secondClaims = await preparedChangeClaims(second);
  const before = await history(setup.nats.store, `scope-${scopeId}`, 'test');
  // Hold time still to test lock ordering. Separate cases check signed expiry.
  vi.useFakeTimers({ toFake: ['Date', 'performance'] });
  let results;
  try {
    const firstToken = await setup.tokens.memoryContext(firstClaims, Date.now() + 2000);
    const secondToken = await setup.tokens.memoryContext(secondClaims, Date.now() + 2000);
    results = await Promise.all([sendChange(first, firstToken), sendChange(second, secondToken)]);
  } finally {
    vi.useRealTimers();
  }
  const statuses = results.map(responseStatus);
  expect(statuses).toContain(200);
  const after = await history(setup.nats.store, `scope-${scopeId}`, 'test');
  expect(after).toHaveLength(before.length + 1);
  expect((await correctionStatus()).json()).toMatchObject({ outcome: 'accepted', revision: 2,
    changeId: after.at(-1)!.event.id });
}
it.each(['forget', 'correct'] as const)('saves one change when Forget races %s', racedForget);

async function forgetWithoutLoadedEvidence() {
  const request = await changeRequest('forget', false, 1, false);
  const before = await setup.nats.store.head(`scope-${scopeId}`);
  await refusedChange(request);
  expect(await setup.nats.store.head(`scope-${scopeId}`)).toBe(before);
}
it('refuses Forget with a target proof but no loaded evidence', forgetWithoutLoadedEvidence);
