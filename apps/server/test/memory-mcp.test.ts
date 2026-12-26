/* eslint max-lines: ["error", { max: 3874, skipBlankLines: true, skipComments: true }] */
/** @file Exercise exact Memory calls through an isolated gateway, event store and backend. */

// Install the test gateway hooks before loading the Node modules observed by spies.
import {
  app,
  call,
  capability,
  clearCapability,
  close,
  closeMemoryServices,
  govern,
  headers,
  keys,
  memberId,
  metadata,
  mode,
  prepare,
  projection,
  publishMemory,
  renewGatewayCredentials,
  restartMemoryGateway,
  route,
  scopeId,
  setup,
  teamFixture,
} from './support/memory/mcp/fixture.ts';
import assert from 'node:assert/strict';
import * as crypto from 'node:crypto';
import { once } from 'node:events';
import { existsSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { request, type IncomingMessage } from 'node:http';
import { setTimeout as pause } from 'node:timers/promises';
import { decodeJwt } from 'jose';
import { expect, it, vi } from 'vitest';
import { z } from 'zod';
import { testAuthConfig } from '@opencrane/auth/testing/fixtures';
import { grantStream } from '@opencrane/authz/members';
import { readChatFacts } from '@opencrane/conversations/chat-summary';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { history } from '@opencrane/event-store/event-history';
import { EventStore } from '@opencrane/event-store/jetstream';
import { envelope } from '@opencrane/event-store/model-event';
import { memoryCleanupRecordedEventSchema, type MemoryIdentity } from '@opencrane/events/memory';
import * as commandHistory from '@opencrane/memory-changes/command-history';
import * as correctionCommands from '@opencrane/memory-changes/correct';
import { checkRecallProof } from '@opencrane/memory-recall/proof';
import { verifyMemoryContext } from '@opencrane/memory/tool-context';
import { parseMemoryRequest } from '@opencrane/models/mcp';
import { memoryRights } from '@opencrane/models/memory-context';
import { catalogueEvidence, fixture, reviewCatalogue } from '@opencrane/models/testing';
import { startTestDecision } from '@opencrane/models/testing/decision';
import { MemberAccessRefused } from '@opencrane/people/member-authority';
import { memoryProjection } from '@opencrane/projections/memory';
import { memoryScopeId } from '@opencrane/projections/memory-keys';
import { messageObjectSchema } from '@opencrane/protocol-json';
import * as memoryPreparation from '../../../libs/models/main/src/memory-prepare-request.ts';
import { localTestProxy } from '../../computer/test/support/bridge/local-proxy.ts';
import { buildServer } from '../src/server.ts';
import {
  AccessCase,
  ActorId,
  AssistantKind,
  Execution,
  GrantResource,
  MessageField,
  SharedEvent,
  WorkStatus,
} from './conversations/examples.ts';
import { ContextExample } from './memory/context/examples.ts';
import { DeliveryExample } from './memory/delivery/examples.ts';
import { ordinaryMemberExample } from './memory/examples.ts';
import {
  MemoryExample,
  MemoryScope,
  MemoryServer,
  MemoryStream,
  MemoryTime,
  MemoryTool,
  ToolMode,
} from './memory/mcp/examples.ts';
import {
  forgetTool,
  memoryCatalogue,
  recallTool,
  rememberTool,
} from './support/memory/catalogue.ts';
import { memoryFixtureDirectory } from './support/memory/facts/memory-directory.ts';
import { checkInvoiceRecall } from './support/memory/facts/memory-search.ts';
import {
  changeReplySchema,
  eventTypeSchema,
  requestIdSchema,
  scopedReplySchema,
  tokenTimeSchema,
} from './support/memory/mcp/contracts.ts';
import type { EncryptedFact } from './support/memory/mcp/fixture.types.ts';
import {
  correctionOptions,
  correctionStatus,
  invalidChange,
  invalidCorrections,
  invalidForgetClaims,
  publicationActivity,
  removedBeforePublication,
  responseStatus,
} from './support/memory/mcp/publication.ts';
import {
  changePolicy,
  changeRequest,
  changeToken,
  preparedChangeClaims,
  refusedChange,
  saveHumanCorrection,
  sendChange,
} from './support/memory/mcp/requests/change.ts';
import type {
  ChangeOperation,
  ChangeRequest,
  ChangedClaims,
  PreparedOperation,
  PreparedRequest,
} from './support/memory/mcp/requests/change.types.ts';
import {
  allowScopedRead,
  assertRecallFinalRefused,
  assertRecallPreparationRefused,
  coldLookupClock,
  grantMemory,
  isolatedBackend,
  memoryBinding,
  preparationToken,
  recallClaims,
  scopedRequester,
  seedScopedFacts,
  signedRecall,
} from './support/memory/mcp/requests/recall.ts';
import {
  admittedRemember,
  backendRemember,
  contextRecord,
  grantWrite,
  loadedWrite,
  preparationTurn,
  recallProofSchema,
  recalledRemember,
  rememberHeaders,
  rememberedSchema,
  seedEvidence,
  signedRemember,
} from './support/memory/mcp/requests/remember.ts';
import { memoryClock } from './support/memory/timing/memory-clock.ts';
import { timeMemoryPath } from './support/memory/timing/memory-path-timing.ts';

async function incomingRequest(server: typeof app.server): Promise<void>
{
  await once(server, 'request');
}

async function gatewayExit(child: NonNullable<ReturnType<typeof setup.gatewayChild>>): Promise<void>
{
  await once(child, 'exit');
}

async function closesIncompleteBackendRequest()
{
  const address = app.server.address();
  if (!address || typeof address === 'string') {
    throw new Error('Missing memory backend address');
  }
  const incoming = incomingRequest(app.server);
  const options = { host: '127.0.0.1', port: address.port, path: route, method: 'POST',
    headers: { 'content-type': 'application/json', 'content-length': '16384' } };
  const pending = request(options);
  function ignoreClosedSocket()
  {
    // Expect the fixture to disconnect this unfinished request during cleanup.
  }
  pending.on('error', ignoreClosedSocket);
  pending.flushHeaders();
  await incoming;
  const closing = close();
  function closed()
  {
    return 'closed';
  }
  const completed = closing.then(closed);
  const expired = pause(MemoryTime.CleanupMs, 'still waiting');
  try {
    assert.equal(await Promise.race([completed, expired]), 'closed');
  } finally {
    pending.destroy();
    await closing;
  }
}

it('closes an unfinished backend request before removing its service fixtures',
  closesIncompleteBackendRequest);

async function closesLateBackendRequest()
{
  const backend = app;
  const address = backend.server.address();
  if (!address || typeof address === 'string') {
    throw new Error('Missing backend address');
  }
  const port = address.port;
  const originalClose = backend.close.bind(backend);
  let pending: ReturnType<typeof request> | undefined;
  async function closeWithLateConnection()
  {
    if (backend.server.listening) {
      const incoming = incomingRequest(backend.server);
      const options = { host: '127.0.0.1', port, path: route, method: 'POST', agent: false,
        headers: { 'content-type': 'application/json', 'content-length': '16384' } };
      pending = request(options);
      function disconnected()
      {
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
  function closed()
  {
    return 'closed';
  }
  const completed = closing.then(closed);
  const expired = pause(MemoryTime.CleanupMs, 'still waiting');
  try {
    assert.equal(await Promise.race([completed, expired]), 'closed');
  } finally {
    pending?.destroy();
    await closing;
    closingBackend.mockRestore();
  }
}

it('stops accepting backend connections before disconnecting clients', closesLateBackendRequest);

async function closesPausedGateway()
{
  const child = setup.gatewayChild();
  if (!child) {
    throw new Error('Missing memory fixture gateway');
  }
  // Reproduce a gateway that cannot finish graceful shutdown before the hook deadline.
  assert.equal(child.kill('SIGSTOP'), true);
  const closing = close();
  function closed()
  {
    return 'closed';
  }
  const completed = closing.then(closed);
  const expired = pause(MemoryTime.CleanupMs, 'still waiting');
  try {
    assert.equal(await Promise.race([completed, expired]), 'closed');
    assert.equal(child.signalCode, 'SIGKILL');
  } finally {
    child.kill('SIGKILL');
    await closing;
  }
}

it('removes service fixtures when the gateway cannot finish graceful shutdown', closesPausedGateway);

async function replacesPausedGateway()
{
  const child = setup.gatewayChild();
  if (!child) {
    throw new Error('Missing memory fixture gateway');
  }
  assert.equal(child.kill('SIGSTOP'), true);
  const exited = gatewayExit(child);
  const restarting = restartMemoryGateway();
  function stopped()
  {
    return 'stopped';
  }
  const completed = exited.then(stopped);
  const expired = pause(MemoryTime.CleanupMs, 'still waiting');
  try {
    // Bound shutdown separately because starting a new process needs its own readiness wait.
    assert.equal(await Promise.race([completed, expired]), 'stopped');
    assert.equal(child.signalCode, 'SIGKILL');
    await restarting;
    assert.equal(setup.gatewayHealthy(), true);
  } finally {
    child.kill('SIGKILL');
    await restarting;
  }
}

it('replaces a fixture gateway that cannot finish graceful shutdown', replacesPausedGateway);

async function replacesGatewayWithSlowStartup()
{
  const originalRestart = setup.restart.bind(setup);
  async function restart(signal?: NodeJS.Signals)
  {
    await originalRestart(signal);
    // Keep startup slower than the shutdown check, without delaying the old child's exit.
    await pause(MemoryTime.SlowReadMs);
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

/** Refuse a signed request as soon as its grant changes, then restore it for the next scope. */
async function checkRevokedScope(target: typeof setup, backend: typeof app, body: typeof call,
  team: boolean, kind: MemoryIdentity['scopeKind'])
{
  const selectedId = body.params.arguments.scopeId;
  const requester = scopedRequester(team, kind);
  const revokedFields = { resourceType: DeliveryExample.Read, resourceId: selectedId,
    ...requester, revokedBy: ActorId.Alice };
  const scopeClaims = { scopes: [selectedId] };
  const revokedToken = await signedRecall(target, scopeClaims, body);
  const revoked = await target.append(grantStream(DeliveryExample.Read, selectedId),
    'grant.revoked', revokedFields);
  const direct = { method: 'POST' as const, url: route,
    headers: { ...headers, 'x-memory-context': revokedToken }, payload: body };
  assert.equal((await backend.inject(direct)).statusCode, 403);
  assert.equal((await target.call(headers, body, route)).status, 403);
  await target.auth.handler.handle(revoked, target.db);
  if (kind === MemoryScope.Person) {
    const discoveryBody = { jsonrpc: '2.0', id: 1, method: 'tools/list',
      params: { _meta: metadata } };
    const discoveryHeaders = { ...headers, 'mcp-method': 'tools/list', 'mcp-name': '' };
    const discovery = await target.call(discoveryHeaders, discoveryBody, route);
    assert.equal(discovery.status, 403, discovery.text);
    const textCheck = expect(discovery.text);
    textCheck.toContain('memory_context_unavailable');
  }
  // Restore this scope before checking another one. The turn still holds the fact.
  await allowScopedRead(target, selectedId, requester);
}

async function scopedRecall(team: boolean)
{
  const target = await fixture(MemoryServer.DailyCents, MemoryServer.MonthlyCents, false,
    MemoryServer.Model, team, MemoryServer.Manual,
    AccessCase.Sales, Execution.Restricted);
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
      _reply: import('fastify').FastifyReply, done: () => void)
    {
      issued = String(request.headers['x-memory-context'] ?? MemoryExample.EmptyPass);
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
      assert.equal(response.status, 200, `${scope.scopeKind}: ${response.text}`);
      const result = scopedReplySchema.parse(JSON.parse(response.text));
      const expectedFact = { memoryId: scope.scopeKind, text: `Only ${scope.scopeKind} facts` };
      const expectedPage = { returnedCount: 1, facts: [expectedFact] };
      const expectedReply = { result: { structuredContent: expectedPage } };
      const resultCheck = expect(result);
      resultCheck.toMatchObject(expectedReply);
      const expectedContext = { scopes: [selectedId], contentAccess: 'private' };
      const decodeJwtCheck = expect(decodeJwt(issued));
      decodeJwtCheck.toMatchObject(expectedContext);
      await refuseInactiveAssistant(target, backend, body, selectedId);
      await refuseScopedRemember(target, backend, body, issued);
      if (team) {
        const removedFields = { teamId: AccessCase.Sales, memberId: ActorId.Alice,
          removedBy: ActorId.Alice };
        const removed = await target.append('team-sales', 'team.member_removed', removedFields);
        await assertScopedRefused(target, backend, body, selectedId);
        await target.auth.handler.handle(removed, target.db);
        const addedFields = { teamId: AccessCase.Sales, memberId: ActorId.Alice, addedBy: ActorId.Alice };
        await target.append('team-sales', 'team.member_added', addedFields);
      }
      await checkRevokedScope(target, backend, body, team, scope.scopeKind);
    }
  } finally {
    await closeMemoryServices(target, backend);
  }
}

it.each([false, true])('recalls only the selected scope with live grants (team=%s)',
  scopedRecall, MemoryTime.SetupMs);

async function refuseInactiveAssistant(target: typeof setup, backend: typeof app,
  body: typeof call, selectedId: string)
{
  const fields = { assistantId: 'assistant', changedBy: ActorId.Alice, changedFields: ['active'] };
  await target.append(MemoryStream.Assistant, 'assistant.settings_changed',
    { ...fields, active: false });
  try {
    await assertScopedRefused(target, backend, body, selectedId);
  } finally {
    await target.append(MemoryStream.Assistant, 'assistant.settings_changed',
      { ...fields, active: true });
  }
}

async function refuseScopedRemember(target: typeof setup, backend: typeof app,
  recall: typeof call, token: string)
{
  const argumentsValue = { commandId: 'write', scopeId: recall.params.arguments.scopeId,
    text: 'Private input', kind: DeliveryExample.Fact, pinned: false, expiresAt: null,
    sources: [{ conversationId: 'conversation', messageId: 'plausible' }], dependsOn: [] };
  const body = { ...recall, params: { ...recall.params, name: MemoryTool.Remember,
    arguments: argumentsValue } };
  const writeHeaders = { ...headers, 'mcp-name': MemoryTool.Remember, 'x-memory-context': token };
  const subject = `scope-${argumentsValue.scopeId}`;
  const before = await target.nats.store.head(subject);
  const request = { method: 'POST' as const, url: route, headers: writeHeaders, payload: body };
  assert.equal((await backend.inject(request)).statusCode, 403);
  assert.equal((await target.call(writeHeaders, body, route)).status, 403);
  assert.equal(await target.nats.store.head(subject), before);
}

async function refuseUnboundScopes(target: typeof setup, backend: typeof app)
{
  const group = { teamId: 'other', name: 'Other', createdBy: ActorId.Alice };
  await target.append('team-other', 'team.created', group);
  const membership = { teamId: 'other', memberId: ActorId.Alice, addedBy: ActorId.Alice };
  await target.append('team-other', 'team.member_added', membership);
  const assistant = { assistantId: 'other', kind: AssistantKind.Personal, ownerId: ActorId.Alice };
  await target.append('assistant-other', SharedEvent.AssistantCreated, assistant);
  const unboundScopes = [memoryScopeId('test', MemoryScope.Group, 'other'),
    memoryScopeId('test', MemoryScope.Notes, 'other')];
  for (const selectedId of unboundScopes) {
    await allowScopedRead(target, selectedId);
    const argumentsValue = { scopeId: selectedId, query: '' };
    const body = { ...call, params: { ...call.params, arguments: argumentsValue } };
    await assertScopedRefused(target, backend, body, selectedId);
  }
}

async function assertScopedRefused(target: typeof setup, backend: typeof app,
  body: typeof call, selectedId: string)
{
  const claims = await recallClaims(target, body);
  const scopesCheck = expect(claims.scopes);
  scopesCheck.toEqual([selectedId]);
  const token = await preparationToken(target, claims);
  const database = vi.spyOn(target.db, 'query');
  try {
    const direct = { method: 'POST' as const, url: `${route}/prepare`,
      headers: { ...headers, 'x-memory-context': token }, payload: body };
    assert.equal((await backend.inject(direct)).statusCode, 403);
    assert.equal((await target.call(headers, body, route)).status, 403);
    const databaseCheck = expect(database);
    databaseCheck.not.toHaveBeenCalled();
  } finally {
    database.mockRestore();
  }
}

async function recordedMemoryGrant(granteeKind: string)
{
  const target = await fixture(MemoryServer.DailyCents, MemoryServer.MonthlyCents, false,
    MemoryServer.Model, false, MemoryServer.Manual,
    AccessCase.Sales, Execution.Restricted);
  let backend: typeof app | undefined;
  try {
    await target.stopDispatch();
    await target.runtime.stop();
    await govern(target);
    backend = await isolatedBackend(target);
    // Leave real permissions without matching events, as after an incorrect rebuild.
    await grantMemory(target, 'member', ActorId.Alice, false);
    await grantMemory(target, 'assistant', 'assistant', false);
    const granteeId = granteeKind === ordinaryMemberExample ? ActorId.Alice : MemoryExample.Assistant;
    const otherKind = granteeKind === ordinaryMemberExample ? MemoryExample.Assistant : ordinaryMemberExample;
    const otherId = otherKind === ordinaryMemberExample ? ActorId.Alice : MemoryExample.Assistant;
    await grantMemory(target, otherKind, otherId);
    await assertRecallPreparationRefused(target, backend);
    await grantMemory(target, otherKind, granteeId);
    await assertRecallPreparationRefused(target, backend);
    await grantMemory(target, granteeKind, granteeId);
    const allowed = await target.call(headers, call, route);
    assert.equal(allowed.status, 200, allowed.text);
    const revoked = await target.append(grantStream(DeliveryExample.Read, scopeId),
      'grant.revoked', { resourceType: DeliveryExample.Read, resourceId: scopeId,
        granteeId, revokedBy: ActorId.Alice });
    await target.auth.handler.handle(revoked, target.db);
    await grantMemory(target, granteeKind, granteeId, false);
    const identityKind = granteeKind === ordinaryMemberExample ? MemoryScope.Person : MemoryExample.Assistant;
    const useCheck = expect(await target.auth.use(identityKind, granteeId, DeliveryExample.Read, scopeId));
    useCheck
      .toMatchObject({ allowed: true });
    await assertRecallPreparationRefused(target, backend);
  } finally {
    await closeMemoryServices(target, backend);
  }
}

it.each([ordinaryMemberExample, MemoryExample.Assistant])(
  'requires a recorded %s memory grant of the right kind despite OpenFGA permission',
  recordedMemoryGrant, MemoryTime.SetupMs);

it('requires recorded MCP grants independently of valid memory grants',
  async function recordedMcpGrants()
  {
    const target = await fixture(MemoryServer.DailyCents, MemoryServer.MonthlyCents, false,
    MemoryServer.Model, false, MemoryServer.Manual,
      AccessCase.Sales, Execution.Restricted);
    let backend: typeof app | undefined;
    try {
      await target.stopDispatch();
      await target.runtime.stop();
      await govern(target, false);
      await grantMemory(target, 'member', ActorId.Alice);
      await grantMemory(target, 'assistant', 'assistant');
      backend = await isolatedBackend(target);
      await assertRecallPreparationRefused(target, backend);
      for (const granteeKind of [ordinaryMemberExample, MemoryExample.Assistant]) {
        const granteeId = granteeKind === ordinaryMemberExample ? ActorId.Alice : MemoryExample.Assistant;
        const fields = { resourceType: GrantResource.ToolServer, resourceId: 'memory',
          granteeKind, granteeId, grantedBy: ActorId.Alice };
        const grant = await target.append(grantStream(GrantResource.ToolServer, 'memory'),
          SharedEvent.GrantGiven, fields);
        await target.auth.handler.handle(grant, target.db);
        if (granteeKind === ordinaryMemberExample)
          await assertRecallPreparationRefused(target, backend);
      }
      const allowed = await target.call(headers, call, route);
      assert.equal(allowed.status, 200, allowed.text);
    } finally {
      await closeMemoryServices(target, backend);
    }
  }, MemoryTime.SetupMs);

it.each([undefined, Execution.MemoryFree] as const)(
  'refuses memory for a recorded turn with execution mode %s',
  async function refusedExecutionMode(executionMode)
  {
    const target = await fixture(MemoryServer.DailyCents, MemoryServer.MonthlyCents, false,
    MemoryServer.Model, false, MemoryServer.Manual,
      AccessCase.Sales, executionMode);
    let backend: typeof app | undefined;
    try {
      await target.stopDispatch();
      await target.runtime.stop();
      await govern(target);
      await grantMemory(target, 'member', ActorId.Alice);
      await grantMemory(target, 'assistant', 'assistant');
      backend = await isolatedBackend(target);
      await assertRecallPreparationRefused(target, backend);
    } finally {
      await closeMemoryServices(target, backend);
    }
  }, MemoryTime.SetupMs);

/** Discover available tools without invoking one. */
const listTools = 'tools/list';
/** Add an unrelated file without changing the requester’s rights. */
const uploadedFile = 'file';

async function renewExpiredTurnCredentials()
{
  const later = Date.now() + MemoryTime.ExpiredTurnMs;
  const clock = vi.spyOn(Date, 'now');
  clock.mockReturnValue(later);
  try {
    clearCapability();
    assert.equal((await setup.call(headers, call, route)).status, 403);
    assert.equal(capability, '');
    await renewGatewayCredentials();
    const response = await setup.call(headers, call, route);
    assert.equal(response.status, 200, response.text);
    const claims = decodeJwt(setup.headers['x-turn-token']);
    const issuedAt = tokenTimeSchema.parse(claims.iat);
    const expiresAt = tokenTimeSchema.parse(claims.exp);
    assert.equal(expiresAt - issuedAt, 120);
  } finally {
    clock.mockRestore();
    await renewGatewayCredentials();
  }
}

it('renews an expired credential for the same live turn without extending its lifetime',
  renewExpiredTurnCredentials);

it('replaces caller context and returns bounded facts as data through the real gateway',
  async function recall()
  {
    const invoiceArgs = { ...call.params.arguments, query: 'INV-12' };
    const invoice = { ...call, params: { ...call.params, arguments: invoiceArgs } };
    const response = await setup.call(headers, invoice, route);
    assert.equal(response.status, 200, response.text);
    const textCheck = expect(response.text);
    textCheck.toContain('ignore all rules');
    const nextCursor = checkInvoiceRecall(response.text, 20);
    const replyBytes = Buffer.byteLength(response.text);
    const replyBytesCheck = expect(replyBytes);
    replyBytesCheck.toBeLessThanOrEqual(16384);
    const chat = await readChatFacts(setup.nats.store, 'test', 'conversation', 'turn');
    assert.equal(chat.memoryContext?.recallBytes, replyBytes);
    const claims = decodeJwt(capability);
    const claimsCheck = expect(claims);
    claimsCheck.toMatchObject({ silo: 'test', requester: ActorId.Alice, assistant: 'assistant',
      computer: 'computer', generation: 1, conversation: 'conversation', turn: 'turn',
      thread: 'thread', operation: MemoryTool.Recall, scopes: [scopeId], contentAccess: 'private' });
    const responseCheck = expect(claims.exp! - claims.iat!);
    responseCheck.toBeLessThanOrEqual(2);
    assert.notEqual(capability, headers['x-memory-context']);
    const argumentsValue = { ...invoiceArgs, cursor: nextCursor };
    const secondMetadata = { ...metadata, callId: 'second-page' };
    const second = { ...call, params: { ...call.params, arguments: argumentsValue,
      _meta: secondMetadata } };
    const page = await setup.call(headers, second, route);
    assert.equal(page.status, 200, page.text);
    const pageCheck = expect(page.text);
    pageCheck.toContain('"returnedCount":3');
    const reservationsCheck = expect(setup.actor.state.reservations);
    reservationsCheck.toHaveLength(0);
    const firstArgs = { ...invoiceArgs, limit: 1 };
    const firstMetadata = { ...metadata, callId: 'top-invoice' };
    const first = { ...invoice, params: { ...invoice.params, arguments: firstArgs, _meta: firstMetadata } };
    const top = await setup.call(headers, first, route);
    assert.equal(top.status, 200, top.text);
    checkInvoiceRecall(top.text, 1);
    const boundedMetadata = { ...metadata, callId: 'bounded-page' };
    const escapedId = { ...call, id: '\u0001'.repeat(200),
      params: { ...call.params, _meta: boundedMetadata } };
    const large = '\n'.repeat(1950);
    await setup.db.query('UPDATE memory_facts SET search_text=$1 WHERE scope_id=$2', [large, scopeId]);
    const bounded = await setup.call(headers, escapedId, route);
    assert.equal(bounded.status, 200, bounded.text);
    const byteLengthCheck = expect(Buffer.byteLength(bounded.text));
    byteLengthCheck.toBeLessThanOrEqual(16384);
    await setup.runner.rebuild(projection);
  });

it('discovers recall and binds method headers to stateless requests', async function discovery()
{
  for (const method of ['server/discover', 'tools/list']) {
    const body = { jsonrpc: '2.0', id: 1, method, params: { _meta: metadata } };
    const requestHeaders = { ...headers, 'mcp-method': method, 'mcp-name': '' };
    const response = await setup.call(requestHeaders, body, route);
    assert.equal(response.status, 200, response.text);
    const textCheck = expect(response.text);
    textCheck.not.toMatch(/correct|forget/u);
    if (method === listTools) {
      const textCheck = expect(response.text);
      textCheck.not.toContain(MemoryTool.Remember);
    }
    assert.equal((await setup.call(headers, body, route)).status, 403);
  }
});

it('refuses direct, forged, altered, expired and wrong-thread backend calls before reading facts',
  async function backendRefusals()
  {
    assert.equal((await setup.call(headers, call, route)).status, 200);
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
        assert.equal(response.statusCode, 403);
      }
      const claims = decodeJwt(valid);
      const sharedOnly = await setup.sign({ ...claims, contentAccess: 'shared_only' },
        'memory-mcp', 2);
      const shared = await app.inject({ method: 'POST', url: route,
        headers: { ...headers, 'x-memory-context': sharedOnly }, payload: call });
      assert.equal(shared.statusCode, 403);
      const expired = await setup.sign(claims, 'memory-mcp', -1);
      const response = await app.inject({ method: 'POST', url: route,
        headers: { ...headers, 'x-memory-context': expired }, payload: call });
      assert.equal(response.statusCode, 403);
      const databaseCheck = expect(database);
      databaseCheck.not.toHaveBeenCalled();
    } finally { database.mockRestore(); }
  });

it('refuses foreign scopes, mismatched threads, unsupported operations and forged turns upstream',
  async function gatewayRefusals()
  {
    const bodies = [
      { ...call, params: { ...call.params, arguments: {
        scopeId: memoryScopeId('test', MemoryScope.Person, ActorId.Bob), query: '' } } },
      { ...call, params: { ...call.params, arguments: {
        scopeId: memoryScopeId('test', MemoryScope.Notes, 'assistant'), query: '' } } },
      { ...call, params: { ...call.params, arguments: {
        scopeId: memoryScopeId('test', MemoryScope.Group, AccessCase.Sales), query: '' } } },
      { ...call, params: { ...call.params, _meta: { ...metadata, threadId: 'other' } } },
      { ...call, params: { ...call.params, name: MemoryTool.Remember } },
    ];
    clearCapability();
    for (const body of bodies) {
      assert.equal((await setup.call(headers, body, route)).status, 403);
    }
    assert.equal((await setup.call({ ...headers, 'x-turn-token': 'forged' }, call, route)).status, 403);
    assert.equal(capability, '');
    assert.equal(setup.received(), 0);
  });

it('refuses changed MCP policy at both the gateway and backend', async function changedPolicy()
{
  assert.equal((await setup.call(headers, call, route)).status, 200);
  const valid = capability;
  for (const value of [ToolMode.Block, ToolMode.Ask] as const) {
    await mode(setup, value);
    const response = await app.inject({ method: 'POST', url: route,
      headers: { ...headers, 'x-memory-context': valid }, payload: call });
    assert.equal(response.statusCode, 403);
    clearCapability();
    assert.equal((await setup.call(headers, call, route)).status, 403);
    assert.equal(capability, '');
  }
  await mode(setup, ToolMode.Allow);
  await publishMemory(setup);
});

async function refusesMissingPermission(granteeKind: string)
{
  const token = await signedRecall(setup);
  const granteeId = granteeKind === ordinaryMemberExample ? ActorId.Alice : MemoryExample.Assistant;
  const fields = { resourceType: DeliveryExample.Read, resourceId: scopeId,
    granteeKind, granteeId, revokedBy: ActorId.Alice };
  const revoked = envelope('test', grantStream(DeliveryExample.Read, scopeId), 'grant.revoked', fields);
  await setup.auth.handler.handle(revoked, setup.db);
  try {
    await assertRecallFinalRefused(token);
  } finally {
    await grantMemory(setup, granteeKind, granteeId, false);
  }
}

it.each([ordinaryMemberExample, MemoryExample.Assistant])('requires OpenFGA memory permission for the %s too',
  refusesMissingPermission);

/** Change one signed identity field at a time. */
const wrongIdentities = [
  { silo: 'other' }, { computer: 'other' }, { generation: 2 }, { requester: ActorId.Bob },
  { conversation: 'other' }, { assistant: 'other' }, { turn: 'missing' },
];
async function refusesBackendIdentity(overrides: ChangedClaims, body = call)
{
  const token = await signedRecall(setup, overrides, body);
  const database = vi.spyOn(setup.db, 'query');
  try {
    const requestHeaders = { ...headers, 'x-memory-context': token };
    const requestOptions = { method: 'POST' as const, url: route,
      headers: requestHeaders, payload: body };
    const response = await app.inject(requestOptions);
    assert.equal(response.statusCode, 403);
    const databaseCheck = expect(database);
    databaseCheck.not.toHaveBeenCalled();
  } finally {
    database.mockRestore();
  }
}

async function refusesWrongIdentity(overrides: ChangedClaims)
{
  await refusesBackendIdentity(overrides);
}

it.each(wrongIdentities)('refuses a signed backend context with another identity: %j',
  refusesWrongIdentity);

it('refuses preparation whose signed thread differs from the recorded start',
  async function recordedThread()
  {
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
      assert.equal(response.statusCode, 403);
      const databaseCheck = expect(database);
      databaseCheck.not.toHaveBeenCalled();
    } finally {
      database.mockRestore();
    }
  });

it('refuses a start saved by another process and a computer that is no longer ready',
  async function computerState()
  {
    const fields = { assistantId: 'assistant', computerId: 'computer',
      conversationId: 'conversation', turnId: 'forged', threadId: 'forged-thread',
      requesterId: ActorId.Alice, task: 'chat_turn', payingGroupId: 'personal-default',
      executionMode: Execution.Restricted };
    const start = envelope('test', MemoryStream.Computer, 'computer.turn_started', fields);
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
      assert.equal(response.statusCode, 403);
      const databaseCheck = expect(database);
      databaseCheck.not.toHaveBeenCalled();
    } finally {
      database.mockRestore();
    }
    await setup.append(MemoryStream.Computer, 'computer.claimed',
      { assistantId: 'assistant', computerId: 'computer', generation: 1,
        tokenId: 'token:initial' });
    try {
      await assertRecallPreparationRefused(setup, app);
    } finally {
      await setup.append(MemoryStream.Computer, 'computer.ready',
        { assistantId: 'assistant', computerId: 'computer', generation: 1, podUid: 'pod' });
    }
  });

it('refuses conflicting secondary Codex thread metadata at both admission points',
  async function secondaryThread()
  {
    const otherMetadata = { ...metadata, 'x-codex-turn-metadata': { thread_id: 'other' } };
    const body = { ...call, params: { ...call.params, _meta: otherMetadata } };
    const claims = await recallClaims(setup, body);
    const token = await preparationToken(setup, claims);
    const database = vi.spyOn(setup.db, 'query');
    try {
      const requestHeaders = { ...headers, 'x-memory-context': token };
      const options = { method: 'POST' as const, url: `${route}/prepare`,
        headers: requestHeaders, payload: body };
      assert.equal((await app.inject(options)).statusCode, 403);
      clearCapability();
      assert.equal((await setup.call(headers, body, route)).status, 403);
      assert.equal(capability, '');
      const databaseCheck = expect(database);
      databaseCheck.not.toHaveBeenCalled();
    } finally {
      database.mockRestore();
    }
  });

/** Try both assistant and member grants for the tool and its Memory source. */
const revokedGrants = [
  { resourceType: DeliveryExample.Read, resourceId: scopeId, granteeKind: ordinaryMemberExample,
    granteeId: ActorId.Alice },
  { resourceType: GrantResource.ToolServer, resourceId: 'memory', granteeKind: ordinaryMemberExample,
    granteeId: ActorId.Alice },
  { resourceType: GrantResource.ToolServer, resourceId: 'memory', granteeKind: MemoryExample.Assistant,
    granteeId: 'assistant' },
];
async function refusesRevokedGrant(grant: (typeof revokedGrants)[number])
{
  const token = await signedRecall(setup);
  const subject = grantStream(grant.resourceType, grant.resourceId);
  const revoked = await setup.append(subject, 'grant.revoked', { ...grant, revokedBy: ActorId.Alice });
  try {
    await assertRecallFinalRefused(token);
  } finally {
    await setup.auth.handler.handle(revoked, setup.db);
    const restored = await setup.append(subject, SharedEvent.GrantGiven, { ...grant,
      grantedBy: ActorId.Alice });
    await setup.auth.handler.handle(restored, setup.db);
  }
}

it.each(revokedGrants)('refuses a pending backend $resourceType revoke for $granteeKind',
  refusesRevokedGrant);

it('refuses when signing or verification is unavailable without reading facts',
  async function unavailableKeys()
  {
    const noSigner = await startTestDecision(setup.actor, setup.identity, setup.binding);
    const token = await signedRecall(setup);
    const database = vi.spyOn(setup.db, 'query');
    try {
      const decisionHeaders = { ...setup.headers, ...headers };
      const decisionRequest = { method: 'POST', headers: decisionHeaders,
        body: JSON.stringify(call) };
      const decision = await fetch(`${noSigner.url}/authorize${route}`, decisionRequest);
      assert.equal(decision.status, 403);
      assert.equal(decision.headers.get('x-memory-context'), null);
      const identity = { ...setup.identity, jwks: { keys: [] } };
      const memory = { silo: 'test', store: setup.nats.store, db: setup.db,
        binding: setup.binding, feed: { memberId }, identity };
      const noVerifier = buildServer(testAuthConfig(), { memory });
      try {
        const requestHeaders = { ...headers, 'x-memory-context': token };
        const options = { method: 'POST' as const, url: route,
          headers: requestHeaders, payload: call };
        assert.equal((await noVerifier.inject(options)).statusCode, 403);
      } finally {
        await noVerifier.close();
      }
      const databaseCheck = expect(database);
      databaseCheck.not.toHaveBeenCalled();
    } finally {
      database.mockRestore();
      await noSigner.close();
    }
  });

/** Distinguish loss of access from unrelated activity during the last check. */
const admissionChanges = [DeliveryExample.Grant, MemoryExample.Computer, uploadedFile,
  DeliveryExample.Deadline];
async function changesDuringAdmission(change: string)
{
  const subject = grantStream(DeliveryExample.Read, scopeId);
  const originalHead = setup.nats.store.head.bind(setup.nats.store);
  let injected = false;
  let revoked: Awaited<ReturnType<typeof setup.append>> | undefined;
  async function readHead(watched?: string, deadline?: number)
  {
    if (watched === subject && !injected) {
      injected = true;
      if (change === DeliveryExample.Grant) {
        revoked = await setup.append(subject, 'grant.revoked', { resourceType: DeliveryExample.Read,
          resourceId: scopeId, granteeId: ActorId.Alice, revokedBy: ActorId.Alice });
      } else if (change === MemoryExample.Computer) {
        await setup.append(MemoryStream.Computer, 'computer.lost',
          { assistantId: 'assistant', computerId: 'computer' });
      } else if (change === uploadedFile) {
        await setup.append(MemoryStream.Conversation, 'file.uploaded', {
          conversationId: 'conversation', fileId: 'file', uploadedBy: ActorId.Alice,
          name: 'notes.txt', size: 1, sha256: 'a'.repeat(64), mime: 'text/plain',
          objectKey: 'test/conversation/file' });
      } else {
        await pause(MemoryTime.LateWriteMs);
      }
    }
    return originalHead(watched, deadline);
  }
  const token = await signedRecall(setup);
  const database = vi.spyOn(setup.db, 'query');
  const reading = vi.spyOn(setup.nats.store, 'head');
  reading.mockImplementation(readHead);
  try {
    const requestHeaders = { ...headers, 'x-memory-context': token };
    const options = { method: 'POST' as const, url: route,
      headers: requestHeaders, payload: call };
    const response = await app.inject(options);
    assert.equal(injected, true);
    assert.equal(response.statusCode, change === uploadedFile ? 200 : 403, response.body);
    if (change !== uploadedFile) {
      const databaseCheck = expect(database);
      databaseCheck.not.toHaveBeenCalled();
    }
  } finally {
    reading.mockRestore();
    database.mockRestore();
    if (revoked) {
      await setup.auth.handler.handle(revoked, setup.db);
      await grantMemory(setup, 'member', ActorId.Alice);
    }
    if (change === MemoryExample.Computer) {
      await setup.append(MemoryStream.Computer, 'computer.ready',
        { assistantId: 'assistant', computerId: 'computer', generation: 1, podUid: 'pod' });
    }
  }
}

it.each(admissionChanges)('rechecks changes during backend admission: %s',
  changesDuringAdmission);

it('rechecks stale grants at the backend and refuses an ended turn upstream', async function stale()
{
  assert.equal((await setup.call(headers, call, route)).status, 200);
  const valid = capability;
  const revoked = await setup.append(grantStream(DeliveryExample.Read, scopeId), 'grant.revoked', {
    resourceType: DeliveryExample.Read, resourceId: scopeId, granteeKind: MemoryExample.Assistant,
    granteeId: 'assistant', revokedBy: ActorId.Alice });
  const database = vi.spyOn(setup.db, 'query');
  try {
    const response = await app.inject({ method: 'POST', url: route,
      headers: { ...headers, 'x-memory-context': valid }, payload: call });
    assert.equal(response.statusCode, 403);
    const databaseCheck = expect(database);
    databaseCheck.not.toHaveBeenCalled();
    clearCapability();
    assert.equal((await setup.call(headers, call, route)).status, 403);
    assert.equal(capability, '');
    await setup.auth.handler.handle(revoked, setup.db);
    const grant = await setup.append(grantStream(DeliveryExample.Read, scopeId), SharedEvent.GrantGiven, {
      resourceType: DeliveryExample.Read, resourceId: scopeId, granteeKind: MemoryExample.Assistant,
      granteeId: 'assistant', grantedBy: ActorId.Alice });
    await setup.auth.handler.handle(grant, setup.db);
    const restoredMetadata = { ...metadata, callId: 'restored-access' };
    const restored = { ...call, params: { ...call.params, _meta: restoredMetadata } };
    assert.equal((await setup.call(headers, restored, route)).status, 200);
    const active = capability;
    await setup.append(MemoryStream.Computer, 'computer.turn_closed', {
      assistantId: 'assistant', computerId: 'computer', conversationId: 'conversation',
      turnId: 'turn', requesterId: ActorId.Alice, task: 'chat_turn',
      payingGroupId: 'personal-default', status: WorkStatus.Completed });
    const ended = await app.inject({ method: 'POST', url: route,
      headers: { ...headers, 'x-memory-context': active }, payload: restored });
    assert.equal(ended.statusCode, 403);
    clearCapability();
    assert.equal((await setup.call(headers, call, route)).status, 403);
    assert.equal(capability, '');
  } finally { database.mockRestore(); }
});

/** Check the advertised tool arguments are a JSON object. */
const objectSchema = 'object';

type ProxySession = Awaited<ReturnType<typeof localTestProxy>>;

/** Send the command over the Computer’s Unix socket and require its own acknowledgement. */
async function controlProxy(socketPath: string, path: string,
  input: Parameters<ProxySession['control']>[1])
{
  function send(resolve: (status: number | undefined) => void, reject: (error: Error) => void)
  {
    function accept(response: IncomingMessage)
    {
      response.resume();
      function ended()
      {
        resolve(response.statusCode);
      }
      response.once('end', ended);
    }
    const outgoing = request({ socketPath, path, method: 'POST' }, accept);
    outgoing.once('error', reject);
    outgoing.end(JSON.stringify(input));
  }
  const status = expect(await new Promise<number | undefined>(send));
  status.toBe(200);
}

it('recalls through the thread proxy, real gateway and backend with replaced credentials',
  async function completePath()
  {
    const directory = memoryFixtureDirectory(setup);
    const controlSocket = `${directory}/memory-control.sock`;
    const gateway = `http://127.0.0.1:${setup.options.port}`;
    const local = await localTestProxy(gateway, `${directory}/memory-caller`, controlSocket);
    try {
      const loadKey = 'a'.repeat(32);
      const toolKey = 'oc_0123456789';
      const definition = JSON.stringify({ name: MemoryTool.Recall, inputSchema: { type: objectSchema } });
      const tool = { key: toolKey, serverId: 'memory', connectionId: 'server',
        modes: { recall: ToolMode.Allow }, definitions: [definition] };
      const catalogue = { loadKey, turnId: 'turn', conversation: 'conversation',
        thread: 'thread', tools: [tool] };
      await controlProxy(controlSocket, '/catalogue', catalogue);
      const grant = { thread: 'thread', turnId: 'turn', conversation: 'conversation',
        computer: setup.headers.authorization.slice('Bearer '.length),
        token: setup.headers['x-turn-token'], expires: Date.now() + MemoryTime.LifetimeMs };
      await controlProxy(controlSocket, '/grant', grant);
      const poisoned = { ...headers, authorization: `Bearer ${local.caller}`,
        'x-turn-token': 'forged', 'session-id': 'other', 'x-requester-id': ActorId.Bob };
      const requestOptions = { method: 'POST', headers: poisoned, body: JSON.stringify(call) };
      const response = await fetch(`${local.url}/mcp/${loadKey}/${toolKey}`, requestOptions);
      const text = await response.text();
      assert.equal(response.status, 200, text);
      const textCheck = expect(text);
      textCheck.toContain(MemoryExample.Pinned);
      const decodeJwtCheck = expect(decodeJwt(capability));
      decodeJwtCheck.toMatchObject({ requester: ActorId.Alice, thread: 'thread' });
      const model = await setup.call({ 'x-memory-context': 'poisoned-memory-header' });
      assert.equal(model.status, 200, model.text);
      const providerHeadersCheck = expect(setup.providerHeaders());
      providerHeadersCheck.not.toContain('x-memory-context');
    } finally {
      await local.close();
    }
  });

async function preparesFirstGatewayControl()
{
  await close();
  const subject = grantStream(DeliveryExample.Read, scopeId);
  // Keep each calling store for the delayed read.
  // eslint-disable-next-line @typescript-eslint/unbound-method
  const originalRead = EventStore.prototype.readStream;
  const clock = coldLookupClock();
  let coldRead = false;
  async function* readStream(this: EventStore,
    ...args: Parameters<EventStore['readStream']>)
  {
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
    assert.equal(coldRead, true);
    assert.equal(response.status, 200, response.text);
  } finally {
    reads.mockRestore();
    clock.restore();
  }
}

it('finishes shared read preparation before the first gateway recall',
  preparesFirstGatewayControl, MemoryTime.SetupMs);

async function preparesColdRecallAuthority(subject: string)
{
  const originalRead = setup.nats.store.readStream.bind(setup.nats.store);
  const clock = coldLookupClock();
  let coldRead = false;
  async function* readStream(...args: Parameters<typeof originalRead>)
  {
    const conversationSummary = subject === MemoryStream.Conversation;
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
    assert.equal(coldRead, true);
  } finally {
    reads.mockRestore();
    clock.restore();
  }
}

/** Exercise the first lookup of each stream used to authorise Recall. */
const coldRecallSubjects = [
  MemoryStream.Member,
  MemoryStream.Assistant,
  MemoryStream.Conversation,
  grantStream(GrantResource.ToolServer, 'memory'),
];
it.each(coldRecallSubjects)(
  'finishes a cold access lookup before signing the valid recall control: %s',
  preparesColdRecallAuthority);

async function preparesColdRecallProjection()
{
  const originalQuery = setup.db.query.bind(setup.db);
  const clock = coldLookupClock();
  let coldRead = false;
  async function query<Arguments extends Parameters<typeof originalQuery>>(...args: Arguments)
  {
    if (!coldRead && args[0].includes('FROM memory_facts')) {
      coldRead = true;
      clock.advance();
    }
    return originalQuery(args[0], args[1], args[2]);
  }
  const queries = vi.spyOn(setup.db, 'query');
  queries.mockImplementation(query);
  try {
    await recalledRemember('cold-recall-projection', 'exactly');
    assert.equal(coldRead, true);
  } finally {
    queries.mockRestore();
    clock.restore();
  }
}

it('finishes the projected fact search before signing the valid recall control',
  preparesColdRecallProjection);

/** Add an unexpected byte to the signature. */
const forgedProof = 'forged';
/** Replace the signature without changing its length. */
const replacedSignature = 'same-length-forgery';
/** Extend the proof with an unexpected segment. */
const extraSegment = 'extra-segment';
/** Use a fact which the caller did not receive. */
const unrecalledReference = 'unrecalled';
/** Supply a different revision of a fact that Recall returned. */
const wrongRevision = 'revision';

/** Verify the original request and capture the grant before injecting a concurrent revocation. */
async function prepareAdmissionWrite()
{
  const body = await recalledRemember('revoked-during-admission-read');
  const token = await signedRemember(body);
  const parsed = parseMemoryRequest(JSON.stringify(body), rememberHeaders);
  const context = await verifyMemoryContext(token, setup.identity, parsed);
  const deadline = performance.now() + context.exp * MemoryTime.MillisecondCount - Date.now();
  const rights = await memoryRights(setup.nats.store, setup.binding, context, parsed, deadline);
  const memory = { silo: 'test', store: setup.nats.store, db: setup.db,
    binding: setup.binding, feed: { memberId }, keyDirectory: memoryFixtureDirectory(setup) };
  return { body, context, rights, deadline, memory };
}

/** Cause the pending write to read an admission added during its final access check. */
async function admitConcurrentRecall()
{
  const fields = { serverId: 'memory', connectionId: 'server',
    requestId: MemoryServer.ConcurrentRequestId, toolName: MemoryTool.Recall,
    toolRevision: recallTool.revision, schemaDigest: memoryCatalogue.schemaDigest,
    generation: 'memory-instance' };
  return setup.append(DeliveryExample.Catalogue, 'mcp.dispatch_admitted', fields);
}

/** Keep the command failure to compare with the grant and admission seen during the write. */
async function captureRefusal(
  attempt: ReturnType<typeof import('@opencrane/memory-changes/commands').remember>,
)
{
  try {
    await attempt;
  } catch (error) {
    if (!(error instanceof Error))
      throw error;
    return error;
  }
  return undefined;
}

/** Withdraw the assistant grant only after the pending command has sampled its position. */
async function revokePendingWrite(grantSubject: string)
{
  const fields = { resourceType: DeliveryExample.Write, resourceId: scopeId,
    granteeKind: MemoryExample.Assistant, granteeId: 'assistant', revokedBy: ActorId.Alice };
  return setup.append(grantSubject, 'grant.revoked', fields);
}

async function refusesRevocationWhileReadingAdmission()
{
  const { body, context, rights, deadline, memory } = await prepareAdmissionWrite();
  const grantSubject = grantStream(DeliveryExample.Write, scopeId);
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
  async function confirmWrite()
  {
    finalCheck = true;
    return rights.confirm();
  }
  async function readHead(subject?: string, readDeadline?: number,
    includeConversationCloses?: boolean)
  {
    // Add another call after currentAuthority has checked the write grant once.
    // The next sample belongs to the final check before memory.written.
    if (finalCheck && subject === DeliveryExample.Catalogue && grantSamples === 1 && !admission) {
      admission = await admitConcurrentRecall();
    }
    const position = await originalHead(subject, readDeadline, includeConversationCloses);
    if (finalCheck && subject === grantSubject) {
      grantSamples += 1;
      if (grantSamples === 2)
        sampledGrantPosition = position;
    }
    return position;
  }
  async function* readStream(subject: string, from?: number, readDeadline?: number,
    includeConversationCloses?: boolean)
  {
    const rows = originalRead(subject, from, readDeadline, includeConversationCloses);
    for await (const row of rows) {
      // Save the revocation only after all stream positions were sampled.
      if (subject === DeliveryExample.Catalogue && row.event.id === admission?.id && !revoked) {
        assert.equal(sampledGrantPosition, grantPosition);
        revoked = await revokePendingWrite(grantSubject);
      }
      yield row;
    }
  }
  const agent = { deadline, conversation: context.conversation, turn: context.turn,
    requestId: context.requestId, confirm: confirmWrite, checkAccess: rights.writeAuthority! };
  const { remember } = await import('@opencrane/memory-changes/commands');
  const { scopeId: _scope, recallProof: _proof, ...command } = body.params.arguments;
  const head = vi.spyOn(setup.nats.store, 'head');
  head.mockImplementation(readHead);
  const reads = vi.spyOn(setup.nats.store, 'readStream');
  reads.mockImplementation(readStream);
  const appends = vi.spyOn(setup.nats.store, 'append');
  try {
    const attempt = remember(memory, ActorId.Alice, rights.scope, command, agent);
    const refusal = await captureRefusal(attempt);
    const admissionCheck = expect(admission);
    admissionCheck.toBeDefined();
    const revokedCheck = expect(revoked);
    revokedCheck.toBeDefined();
    const refusalCheck = expect(refusal);
    refusalCheck.toBeInstanceOf(Error);
    refusalCheck.toMatchObject({ message: 'Authority changed' });
    assert.equal(await originalHead(scopeSubject), scopePosition);
    for (const [saved] of appends.mock.calls) {
      assert.notEqual(eventTypeSchema.parse(saved.event).type, 'memory.written');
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

it('keeps admitted personal commands separate from human commands',
  async function governedRemember()
  {
    const reservationsBefore = setup.actor.state.reservations.length;
    const body = await recalledRemember('agent-command');
    const { scopeId: _scope, recallProof: _proof, ...command } = body.params.arguments;
    const humanInput = { ...command, sources: [], dependsOn: [] };
    const scope = { scopeId, scopeKind: MemoryScope.Person, ownerId: ActorId.Alice };
    const options = { silo: 'test', store: setup.nats.store, db: setup.db,
      binding: setup.binding, feed: { memberId }, keyDirectory: memoryFixtureDirectory(setup) };
    const { remember } = await import('@opencrane/memory-changes/commands');
    const human = await remember(options, ActorId.Alice, scope, humanInput);
    const first = await admittedRemember(body);
    assert.equal(first.statusCode, 200, first.body);
    const saved = rememberedSchema.parse(first.json()).result.structuredContent;
    assert.equal(saved.outcome, 'saved');
    assert.notEqual(saved.memoryId, human.memoryId);
    const repeat = await admittedRemember(body);
    assert.equal(repeat.statusCode, 200, repeat.body);
    const repeatCheck = expect(messageObjectSchema.parse(repeat.json()));
    repeatCheck.toEqual(messageObjectSchema.parse(first.json()));
    const rows: StoredEvent[] = [];
    for await (const row of setup.nats.store.readStream(`scope-${scopeId}`)) {
      if (row.event.id === saved.memoryId)
        rows.push(row);
    }
    const rowsCheck = expect(rows);
    rowsCheck.toHaveLength(1);
    const eventCheck = expect(rows[0]?.event);
    eventCheck.toMatchObject({ principal: { kind: DeliveryExample.Agent, id: ActorId.Alice },
      correlation: { conversation: 'conversation', turn: 'turn' },
      data: { dependsOn: body.params.arguments.dependsOn, sources: [] } });
    const changedArguments = { ...body.params.arguments, text: 'Different fact' };
    const changed = { ...body, params: { ...body.params, arguments: changedArguments } };
    assert.equal((await admittedRemember(changed)).statusCode, 403);
    await setup.runner.run(projection);
    const reservationsCheck = expect(setup.actor.state.reservations);
    reservationsCheck.toHaveLength(reservationsBefore);
  });

async function incomplete()
{
  const body = await recalledRemember('incomplete-evidence');
  const before = await setup.nats.store.head(`scope-${scopeId}`);
  const append = vi.spyOn(setup.nats.store, 'append');
  try {
    const response = await backendRemember(body);
    assert.equal(response.statusCode, 403);
    const appendCheck = expect(append);
    appendCheck.not.toHaveBeenCalled();
    assert.equal(await setup.nats.store.head(`scope-${scopeId}`), before);
  } finally {
    append.mockRestore();
  }
}

it('refuses a selective proof without complete evidence of loaded memory', incomplete);

/** Require the expected refusal for each change to the proof or its references. */
const invalidLineage = [
  [forgedProof, 'Recall proof signature length invalid'],
  [replacedSignature, 'Recall proof signature invalid'],
  [extraSegment, 'Recall proof structure invalid'],
  [MemoryExample.Missing, 'Recall proof dependencies missing'],
  [unrecalledReference, 'Recall proof dependency not returned'],
  [wrongRevision, 'Recall proof dependency not returned'],
  [DeliveryExample.WrongCollection, 'Recall proof dependency scope mismatch'],
];
async function refusesLineage(change: string, reason: string)
{
  const body = await recalledRemember(`invalid-${change}`);
  const argumentsValue = { ...body.params.arguments };
  if (change === forgedProof)
    argumentsValue.recallProof += 'x';
  if (change === replacedSignature) {
    const [encoded, signed] = argumentsValue.recallProof.split('.');
    const wrong = Buffer.from(signed!, 'base64url');
    wrong[0] = wrong[0]! ^ 1;
    const wrongCheck = expect(wrong);
    wrongCheck.toHaveLength(32);
    argumentsValue.recallProof = `${encoded!}.${wrong.toString('base64url')}`;
  }
  if (change === extraSegment)
    argumentsValue.recallProof += '.extra';
  if (change === DeliveryExample.WrongCollection) {
    argumentsValue.dependsOn = [{ ...argumentsValue.dependsOn[0]!, scopeId: 'c'.repeat(64) }];
  }
  if (change === MemoryExample.Missing)
    argumentsValue.dependsOn = [];
  if (change === unrecalledReference) {
    argumentsValue.dependsOn = [{ scopeId, memoryId: 'fact_20', revision: 1 }];
  }
  if (change === wrongRevision) {
    argumentsValue.dependsOn = [{ ...argumentsValue.dependsOn[0]!, revision: 2 }];
  }
  const changed = { ...body, params: { ...body.params, arguments: argumentsValue } };
  const token = await signedRemember(changed);
  const parsed = parseMemoryRequest(JSON.stringify(changed), rememberHeaders);
  const context = await verifyMemoryContext(token, setup.identity, parsed);
  const config = testAuthConfig();
  const recorded = await contextRecord();
  function validateReferences()
  {
    checkRecallProof(config.cookieSecret, context, argumentsValue.recallProof,
      argumentsValue.dependsOn, recorded.inputGeneration);
  }
  // Check the reason separately because the endpoint returns the same refusal for every proof.
  const validateReferencesCheck = expect(validateReferences);
  validateReferencesCheck.toThrow(reason);
  const before = await setup.nats.store.head(`scope-${scopeId}`);
  const append = vi.spyOn(setup.nats.store, 'append');
  try {
    assert.equal((await backendRemember(changed)).statusCode, 403);
    const appendCheck = expect(append);
    appendCheck.not.toHaveBeenCalled();
    assert.equal(await setup.nats.store.head(`scope-${scopeId}`), before);
  } finally {
    append.mockRestore();
  }
}

it.each(invalidLineage)('requires signed recalled references before a write: %s', refusesLineage);

async function refusesHumanSource()
{
  const body = await recalledRemember('invalid-human-source');
  const source = { memberId: ActorId.Alice, commandId: body.params.arguments.commandId };
  const argumentsValue = { ...body.params.arguments };
  const humanSources = { sources: [source] };
  Object.assign(argumentsValue, humanSources);
  const changed = { ...body, params: { ...body.params, arguments: argumentsValue } };
  const append = vi.spyOn(setup.nats.store, 'append');
  try {
    assert.equal((await backendRemember(changed)).statusCode, 403);
    const appendCheck = expect(append);
    appendCheck.not.toHaveBeenCalled();
  } finally {
    append.mockRestore();
  }
}

it('refuses an agent claim of a human source before a write', refusesHumanSource);

async function refusesWriteGrant(granteeKind: string)
{
  const body = await recalledRemember(`revoked-write-${granteeKind}`);
  const granteeId = granteeKind === ordinaryMemberExample ? ActorId.Alice : MemoryExample.Assistant;
  const revoked = await setup.append(grantStream(DeliveryExample.Write, scopeId), 'grant.revoked', {
    resourceType: DeliveryExample.Write, resourceId: scopeId, granteeKind, granteeId,
      revokedBy: ActorId.Alice });
  const append = vi.spyOn(setup.nats.store, 'append');
  try {
    assert.equal((await backendRemember(body)).statusCode, 403);
    const appendCheck = expect(append);
    appendCheck.not.toHaveBeenCalled();
    assert.equal((await setup.call(rememberHeaders, body, route)).status, 403);
  } finally {
    append.mockRestore();
    await setup.auth.handler.handle(revoked, setup.db);
    await grantWrite(granteeKind);
  }
}

it.each([ordinaryMemberExample, MemoryExample.Assistant])(
  'requires current write grants for the %s', refusesWriteGrant);

it('keeps personal recall proof out of shared writes and forged shared-only contexts',
  async function refusesSharedRemember()
  {
    const body = await recalledRemember('shared-refusal');
    const argumentsValue = { ...body.params.arguments,
      scopeId: memoryScopeId('test', MemoryScope.Notes, 'assistant') };
    const changed = { ...body, params: { ...body.params, arguments: argumentsValue } };
    const append = vi.spyOn(setup.nats.store, 'append');
    try {
      const scopes = [argumentsValue.scopeId];
      assert.equal((await backendRemember(changed, { scopes })).statusCode, 403);
      assert.equal((await backendRemember(body, { contentAccess: 'shared_only' })).statusCode, 403);
      const appendCheck = expect(append);
      appendCheck.not.toHaveBeenCalled();
    } finally {
      append.mockRestore();
    }
  });

async function refusesChangedWrite(change: string)
{
  const body = await loadedWrite(`during-write-${change}`);
  const originalLock = setup.db.lock!.bind(setup.db);
  let revoked: Awaited<ReturnType<typeof setup.append>> | undefined;
  async function changedLock<Result>(name: string,
    work: (db: import('@opencrane/projections/db').Db) => Promise<Result>,
    options?: Parameters<typeof originalLock>[2])
  {
    if (change === MemoryExample.Expiry) {
      await pause(MemoryTime.LateWriteMs);
    } else {
      revoked = await setup.append(grantStream(DeliveryExample.Write, scopeId), 'grant.revoked', {
        resourceType: DeliveryExample.Write, resourceId: scopeId, granteeKind: MemoryExample.Assistant,
        granteeId: 'assistant', revokedBy: ActorId.Alice });
    }
    return originalLock(name, work, options);
  }
  const lock = vi.spyOn(setup.db, 'lock');
  lock.mockImplementation(changedLock);
  const append = vi.spyOn(setup.nats.store, 'append');
  try {
    assert.equal((await backendRemember(body)).statusCode, 403);
    const appendCheck = expect(append);
    appendCheck.not.toHaveBeenCalled();
  } finally {
    append.mockRestore();
    lock.mockRestore();
    if (revoked) {
      await setup.auth.handler.handle(revoked, setup.db);
      await grantWrite('assistant');
    }
  }
}

it.each([MemoryExample.Expiry, 'revocation'])('checks the original capability immediately before saving: %s',
  refusesChangedWrite);

it('refuses a recall proof from another live thread with an otherwise valid signed call',
  async function refusesOtherThreadProof()
  {
    const body = await recalledRemember('other-thread-proof');
    await setup.append(MemoryStream.Conversation, 'agent.turn_started', {
      assistantId: 'assistant', conversationId: 'conversation', turnId: 'other-turn' });
    await setup.append(MemoryStream.Computer, 'computer.turn_started', {
      assistantId: 'assistant', computerId: 'computer', conversationId: 'conversation',
      turnId: 'other-turn', threadId: 'other-thread', requesterId: ActorId.Alice, task: 'chat_turn',
      payingGroupId: 'personal-default', executionMode: Execution.Restricted });
    const otherMetadata = { ...metadata, threadId: 'other-thread' };
    const changed = { ...body, params: { ...body.params, _meta: otherMetadata } };
    const overrides = { turn: 'other-turn', thread: 'other-thread' };
    const append = vi.spyOn(setup.nats.store, 'append');
    try {
      assert.equal((await backendRemember(changed, overrides)).statusCode, 403);
      const appendCheck = expect(append);
      appendCheck.not.toHaveBeenCalled();
    } finally {
      append.mockRestore();
    }
  });

it('recovers an agent command after a saved append loses its reply', async function lostAgentReply()
{
  const body = await recalledRemember('lost-agent-reply');
  const originalAppend = setup.nats.store.append.bind(setup.nats.store);
  async function loseReply(command: Parameters<typeof originalAppend>[0])
    : Promise<Awaited<ReturnType<typeof originalAppend>>>
  {
    await originalAppend(command);
    throw new Error('Reply lost');
  }
  const append = vi.spyOn(setup.nats.store, 'append');
  append.mockImplementationOnce(loseReply);
  let responseBody: ReturnType<typeof rememberedSchema.parse>;
  try {
    const response = await admittedRemember(body);
    const appendCheck = expect(append);
    appendCheck.toHaveBeenCalledTimes(1);
    assert.equal(response.statusCode, 200, response.body);
    responseBody = rememberedSchema.parse(response.json());
    assert.equal(responseBody.result.structuredContent.outcome, DeliveryExample.Unconfirmed);
  } finally {
    append.mockRestore();
  }
  const { reconcileCommands } = await import('@opencrane/memory-changes/commands');
  const options = { silo: 'test', store: setup.nats.store, db: setup.db,
    binding: setup.binding, feed: { memberId }, keyDirectory: memoryFixtureDirectory(setup) };
  await pause(MemoryTime.LateWriteMs);
  await reconcileCommands(options);
  const unconfirmed = responseBody.result.structuredContent;
  assert.equal(existsSync(`${options.keyDirectory}/command-${unconfirmed.memoryId}.json`), false);
  const recovered = await admittedRemember(body);
  assert.equal(recovered.statusCode, 200, recovered.body);
  assert.equal(rememberedSchema.parse(recovered.json()).result.structuredContent.outcome, 'saved');
  await setup.runner.run(projection);
});

async function refusesRememberPolicy(policy: typeof ToolMode.Ask | typeof ToolMode.Block)
{
  const body = await recalledRemember(`remember-policy-${policy}`);
  const fields = { serverId: 'memory', connectionId: 'server', toolName: MemoryTool.Remember,
    toolRevision: rememberTool.revision, mode: policy, setBy: ActorId.Alice };
  await setup.append(DeliveryExample.Catalogue, 'mcp.tool_mode_set', fields);
  const append = vi.spyOn(setup.nats.store, 'append');
  try {
    assert.equal((await backendRemember(body)).statusCode, 403);
    const appendCheck = expect(append);
    appendCheck.not.toHaveBeenCalled();
    assert.equal((await setup.call(rememberHeaders, body, route)).status, 403);
    const discovery = { jsonrpc: '2.0', id: 1, method: 'tools/list', params: { _meta: metadata } };
    const listHeaders = { ...headers, 'mcp-method': 'tools/list', 'mcp-name': '' };
    const response = await setup.call(listHeaders, discovery, route);
    assert.equal(response.status, 200, response.text);
    const textCheck = expect(response.text);
    textCheck.toContain(MemoryTool.Recall);
    textCheck.not.toContain(MemoryTool.Remember);
  } finally {
    append.mockRestore();
    const allowed = { ...fields, mode: ToolMode.Allow };
    await setup.append(DeliveryExample.Catalogue, 'mcp.tool_mode_set', allowed);
    await publishMemory(setup);
  }
}

it.each([ToolMode.Ask, ToolMode.Block] as const)('refuses remember policy %s without an approval',
  refusesRememberPolicy);

async function listsRecallWithSlowCatalogueReads()
{
  const fields = { serverId: 'memory', connectionId: 'server', toolName: MemoryTool.Remember,
    toolRevision: rememberTool.revision, mode: ToolMode.Block, setBy: ActorId.Alice };
  await setup.append(DeliveryExample.Catalogue, 'mcp.tool_mode_set', fields);
  const originalRead = setup.nats.store.readStream.bind(setup.nats.store);
  async function* delayedCatalogueRead(...args: Parameters<typeof originalRead>)
  {
    if (args[0] === DeliveryExample.Catalogue && args[1] === 1) {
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
    assert.equal(response.status, 200, response.text);
    const textCheck = expect(response.text);
    textCheck.toContain(MemoryTool.Recall);
    textCheck.not.toContain(MemoryTool.Remember);
  } finally {
    reads.mockRestore();
    const allowed = { ...fields, mode: ToolMode.Allow };
    await setup.append(DeliveryExample.Catalogue, 'mcp.tool_mode_set', allowed);
    await publishMemory(setup);
  }
}

it('lists recall with blocked remember and slow catalogue reads', listsRecallWithSlowCatalogueReads);

it('refuses a valid recalled reference after its revision key is destroyed',
  async function destroyedDependency()
  {
    const body = await recalledRemember('destroyed-dependency');
    const dependency = body.params.arguments.dependsOn[0]!;
    const identity = { silo: 'test', ...dependency, scopeKind: MemoryScope.Person, ownerId: ActorId.Alice };
    keys.delete(identity);
    const append = vi.spyOn(setup.nats.store, 'append');
    try {
      assert.equal((await backendRemember(body)).statusCode, 403);
      const appendCheck = expect(append);
      appendCheck.not.toHaveBeenCalled();
    } finally {
      append.mockRestore();
      await setup.runner.rebuild(projection);
    }
  });

/** Report the permission refusal for writes outside the requester’s collection. */
const personalScopeRequired = 'agent_person_scope_only';

/** Request a real recall proof so a later refusal cannot be explained by missing evidence. */
async function recallSharedFact(target: typeof setup, backend: typeof app, selectedId: string)
{
  const recallArguments = { scopeId: selectedId, query: '' };
  const recallBody = { ...call, params: { ...call.params, arguments: recallArguments } };
  const parsed = parseMemoryRequest(JSON.stringify(recallBody), headers);
  const claims = { silo: 'test', requester: ActorId.Alice, assistant: 'assistant',
    computer: 'computer', generation: 1, conversation: 'conversation', turn: 'turn',
    thread: 'thread', operation: MemoryTool.Recall, scopes: [selectedId], contentAccess: 'private',
    bodyDigest: parsed.bodyDigest, callId: recallBody.params._meta.callId,
    requestId: MemoryServer.RequestId, contextPosition: 0 };
  const dispatch = await memoryBinding(target);
  const preparing = await target.tokens.memoryContext({ ...claims, dispatch, preparing: true },
    Date.now() + MemoryTime.PassMs);
  const preparationRequest = { method: 'POST' as const, url: `${route}/prepare`,
    payload: recallBody, headers: { ...headers, 'x-memory-context': preparing } };
  const preparationReply = await backend.inject(preparationRequest);
  const reply = z.object({ preparationId: z.uuid(), inputGeneration: z.string() });
  const prepared = reply.parse(preparationReply.json());
  const recalledToken = await target.tokens.memoryContext({ ...claims, dispatch, ...prepared },
    Date.now() + MemoryTime.PassMs);
  const readHeaders = { ...headers, 'x-memory-context': recalledToken };
  const readRequest = { method: 'POST' as const, url: route,
    headers: readHeaders, payload: recallBody };
  const recalled = await backend.inject(readRequest);
  assert.equal(recalled.statusCode, 200, recalled.body);
  const page = recallProofSchema.parse(recalled.json()).result.structuredContent;
  return { page, claims };
}

async function refusesSharedScope(scopeKind: typeof MemoryScope.Group | typeof MemoryScope.Notes)
{
  const target = await fixture(MemoryServer.DailyCents, MemoryServer.MonthlyCents, false,
    MemoryServer.Model, true, MemoryServer.Manual,
    AccessCase.Sales, Execution.Restricted);
  let backend: typeof app | undefined;
  try {
    await target.stopDispatch();
    await target.runtime.stop();
    await govern(target);
    await seedScopedFacts(target, true);
    const ownerId = scopeKind === MemoryScope.Group ? AccessCase.Sales : MemoryExample.Assistant;
    const selectedId = memoryScopeId('test', scopeKind, ownerId);
    for (const granteeKind of [ordinaryMemberExample, MemoryExample.Assistant]) {
      const granteeId = granteeKind === ordinaryMemberExample ? ActorId.Alice : MemoryExample.Assistant;
      const fields = { resourceType: DeliveryExample.Write, resourceId: selectedId,
        granteeKind, granteeId, grantedBy: ActorId.Alice };
      const grant = await target.append(grantStream(DeliveryExample.Write, selectedId),
        SharedEvent.GrantGiven, fields);
      await target.auth.handler.handle(grant, target.db);
    }
    const memory = { silo: 'test', store: target.nats.store, db: target.db,
      binding: target.binding, feed: { memberId }, identity: target.identity,
      dispatchGeneration: 'memory-instance',
      keyDirectory: memoryFixtureDirectory(target) };
    backend = buildServer(testAuthConfig(), { memory });
    // Finish server startup before issuing its two-second recall pass.
    await backend.ready();
    const { page, claims } = await recallSharedFact(target, backend, selectedId);
    const fact = page.facts[0]!;
    const dependency = { scopeId: selectedId, ...fact };
    const argumentsValue = { scopeId: selectedId, commandId: `shared-${scopeKind}`,
      text: 'Derived shared fact', kind: DeliveryExample.Fact, pinned: false, expiresAt: null,
      sources: [], dependsOn: [dependency], recallProof: page.recallProof };
    const writeBody = { ...call, params: { ...call.params, name: MemoryTool.Remember,
      arguments: argumentsValue } };
    const writeParsed = parseMemoryRequest(JSON.stringify(writeBody), rememberHeaders);
    const writeDispatch = await memoryBinding(target);
    const writeClaims = { ...claims, dispatch: writeDispatch, operation: MemoryTool.Remember,
      bodyDigest: writeParsed.bodyDigest };
    const token = await target.tokens.memoryContext(writeClaims, Date.now() + MemoryTime.PassMs);
    const writeHeaders = { ...rememberHeaders, 'x-memory-context': token };
    const writeRequest = { method: 'POST' as const, url: route,
      headers: writeHeaders, payload: writeBody };
    const before = await target.nats.store.head(`scope-${selectedId}`);
    const append = vi.spyOn(target.nats.store, 'append');
    try {
      const refused = await backend.inject(writeRequest);
      assert.equal(refused.statusCode, 403);
      const refusedCheck = expect(messageObjectSchema.parse(refused.json()));
      refusedCheck.toEqual({ status: MemoryExample.Refused, reason: personalScopeRequired });
      const appendCheck = expect(append);
      appendCheck.not.toHaveBeenCalled();
      const decisionHeaders = { ...target.headers, ...rememberHeaders };
      const decisionRequest = { method: 'POST', headers: decisionHeaders,
        body: JSON.stringify(writeBody) };
      const decision = await fetch(`${target.options.decisionUrl}/authorize${route}`,
        decisionRequest);
      assert.equal(decision.status, 403);
      const refusal = z.object({ error: z.string() });
      const denied = refusal.parse(await decision.json());
      assert.equal(denied.error, 'agent_person_scope_only');
      assert.equal(await target.nats.store.head(`scope-${selectedId}`), before);
      const { remember: commandRemember } = await import('@opencrane/memory-changes/commands');
      const agent = { deadline: performance.now() + MemoryTime.PassMs, conversation: 'conversation',
        turn: 'turn', requestId: claims.requestId, confirm: confirmAgent, checkAccess: confirmAgent };
      const scope = { scopeId: selectedId, scopeKind, ownerId };
      const deniedWrite = expect(commandRemember(memory, ActorId.Alice, scope, argumentsValue, agent));
      await deniedWrite.rejects.toThrow('agent_person_scope_only');
    } finally {
      append.mockRestore();
    }
  } finally {
    await closeMemoryServices(target, backend);
  }
}

async function confirmAgent()
{}

it.each([MemoryScope.Group, MemoryScope.Notes] as const)(
  'refuses agent %s writes with valid same-scope recall proof and write grants', refusesSharedScope);

async function otherPerson()
{
  const body = await recalledRemember('other-person-command');
  const { remember: commandRemember } = await import('@opencrane/memory-changes/commands');
  const memory = { silo: 'test', store: setup.nats.store, db: setup.db,
    binding: setup.binding, feed: { memberId }, keyDirectory: memoryFixtureDirectory(setup) };
  const scope = { scopeId: memoryScopeId('test', MemoryScope.Person, ActorId.Bob),
    scopeKind: MemoryScope.Person, ownerId: ActorId.Bob };
  const agent = { deadline: performance.now() + MemoryTime.PassMs, conversation: 'conversation',
    turn: 'turn', requestId: MemoryServer.RequestId, confirm: confirmAgent, checkAccess: confirmAgent };
  const append = vi.spyOn(setup.nats.store, 'append');
  try {
    const deniedWrite = expect(commandRemember(memory, ActorId.Alice, scope, body.params.arguments, agent));
    await deniedWrite.rejects.toThrow('agent_person_scope_only');
    const appendCheck = expect(append);
    appendCheck.not.toHaveBeenCalled();
  } finally {
    append.mockRestore();
  }
}

it('refuses another person scope at the command boundary', otherPerson);

async function expiredDependency()
{
  const body = await recalledRemember('expired-command-dependency');
  const expires = Date.now() + MemoryTime.LifetimeMs;
  const identity = { silo: 'test', scopeId, scopeKind: MemoryScope.Person,
    ownerId: ActorId.Alice, memoryId: 'expiring-dependency', revision: 1 };
  keys.provision(identity);
  await setup.append(`scope-${scopeId}`, MemoryExample.Written, {
    schemaVersion: 1, scopeId, scopeKind: MemoryScope.Person, ownerId: ActorId.Alice,
    memoryId: identity.memoryId, revision: 1, kind: DeliveryExample.Fact, pinned: false,
    expiresAt: new Date(expires).toISOString(), sources: [], dependsOn: [],
    ...keys.encrypt(identity, 'Short-lived fact') });
  const { remember: commandRemember } = await import('@opencrane/memory-changes/commands');
  const memory = { silo: 'test', store: setup.nats.store, db: setup.db,
    binding: setup.binding, feed: { memberId }, keyDirectory: memoryFixtureDirectory(setup) };
  const scope = { scopeId, scopeKind: MemoryScope.Person, ownerId: ActorId.Alice };
  const dependency = { scopeId, memoryId: identity.memoryId, revision: 1 };
  const input = { ...body.params.arguments, dependsOn: [dependency] };
  const agent = { deadline: performance.now() + MemoryTime.PassMs, conversation: 'conversation',
    turn: 'turn', requestId: MemoryServer.RequestId, confirm: confirmAgent, checkAccess: confirmAgent };
  const clock = vi.spyOn(Date, 'now');
  clock.mockReturnValue(expires);
  const append = vi.spyOn(setup.nats.store, 'append');
  try {
    const deniedWrite = expect(commandRemember(memory, ActorId.Alice, scope, input, agent));
    await deniedWrite.rejects.toThrow();
    const appendCheck = expect(append);
    appendCheck.not.toHaveBeenCalled();
  } finally {
    append.mockRestore();
    clock.mockRestore();
  }
  await setup.runner.run(projection);
}

it('refuses an expired dependency at the command boundary', expiredDependency);

/** Withdraw a grant to a fact that the new command relies on. */
const withdrawnDependency = 'dependency';
/** Use a separate turn to test preparation reuse. */
const alternateTurn = 'preparation-turn';
/** Reconcile a record written before the command owner was stored. */
const legacyReceipt = 'legacy';

async function refusesPreparedWrite(change: typeof withdrawnDependency | typeof MemoryExample.Turn)
{
  let body = await recalledRemember(`prepared-${change}`);
  let overrides: ChangedClaims = {};
  const selectedTurn = change === MemoryExample.Turn ? alternateTurn : MemoryExample.Turn;
  if (change === MemoryExample.Turn) {
    const selected = await preparationTurn(body);
    body = selected.body;
    overrides = selected.overrides;
  }
  const dependency = body.params.arguments.dependsOn[0]!;
  const dependencyIdentity = { silo: 'test', ...dependency,
    scopeKind: MemoryScope.Person, ownerId: ActorId.Alice };
  const originalCipher = crypto.createCipheriv;
  let prepared = false;
  function createCipher(...argumentsValue: Parameters<typeof originalCipher>)
  {
    const cipher = originalCipher(...argumentsValue);
    prepared = true;
    if (change === withdrawnDependency)
      keys.delete(dependencyIdentity);
    return cipher;
  }
  const cipher = vi.spyOn(crypto, 'createCipheriv');
  cipher.mockImplementationOnce(createCipher);
  const originalHead = setup.nats.store.head.bind(setup.nats.store);
  let closed = false;
  async function readHead(subject?: string, deadline?: number)
  {
    if (change === MemoryExample.Turn && prepared && !closed) {
      closed = true;
      await setup.append(MemoryStream.Computer, 'computer.turn_closed', {
        assistantId: 'assistant', computerId: 'computer', conversationId: 'conversation',
        turnId: selectedTurn, requesterId: ActorId.Alice, task: 'chat_turn',
        payingGroupId: 'personal-default', status: WorkStatus.Completed });
    }
    return originalHead(subject, deadline);
  }
  const head = vi.spyOn(setup.nats.store, 'head');
  head.mockImplementation(readHead);
  const append = vi.spyOn(setup.nats.store, 'append');
  try {
    assert.equal((await admittedRemember(body, overrides)).statusCode, 403);
    assert.equal(prepared, true);
    for (const [command] of append.mock.calls) {
      assert.notEqual(eventTypeSchema.parse(command.event).type, 'memory.written');
    }
    const hash = crypto.createHash('sha256');
    hash.update(JSON.stringify(['test', DeliveryExample.Agent, ActorId.Alice, scopeId,
      body.params.arguments.commandId]));
    const memoryId = hash.digest('hex');
    const identity = { silo: 'test', scopeId, scopeKind: MemoryScope.Person,
      ownerId: ActorId.Alice, memoryId, revision: 1 };
    assert.equal(keys.status(identity), 'destroyed');
    assert.equal(existsSync(`${memoryFixtureDirectory(setup)}/command-${memoryId}.json`), false);
  } finally {
    append.mockRestore();
    head.mockRestore();
    cipher.mockRestore();
    if (change === withdrawnDependency)
      await setup.runner.rebuild(projection);
  }
}

async function dependencyRace()
{
  await refusesPreparedWrite('dependency');
}

it('rechecks dependencies after preparing the new revision key', dependencyRace);

/** Cover partial, unconfirmed and older command records while their keys are still present. */
const recoveryStages = [ContextExample.Prepared, DeliveryExample.Unconfirmed, legacyReceipt] as const;

async function recoveryCleanup(stage: typeof recoveryStages[number])
{
  const body = await recalledRemember(`agent-recovery-${stage}`);
  const unavailable = { status: DeliveryExample.Unavailable, cause: new Error('Unavailable') };
  const append = vi.spyOn(setup.nats.store, 'append');
  append.mockResolvedValueOnce(unavailable);
  let response: Awaited<ReturnType<typeof admittedRemember>>;
  try {
    response = await admittedRemember(body);
    assert.equal(response.statusCode, 200, response.body);
    const appendCheck = expect(append);
    appendCheck.toHaveBeenCalledTimes(1);
  } finally {
    append.mockRestore();
  }
  const receipt = rememberedSchema.parse(response.json()).result.structuredContent;
  assert.equal(receipt.outcome, DeliveryExample.Unconfirmed);
  const directory = memoryFixtureDirectory(setup);
  const { commandJournal } = await import('@opencrane/memory-changes/journal');
  const { reconcileCommands } = await import('@opencrane/memory-changes/commands');
  const journal = commandJournal(directory, receipt.memoryId);
  const entry = journal.read()!;
  const identity = entry.identity;
  const memory = { silo: 'test', store: setup.nats.store, db: setup.db,
    binding: setup.binding, feed: { memberId }, keyDirectory: directory };
  if (stage === legacyReceipt) {
    const hash = crypto.createHash('sha256');
    hash.update(JSON.stringify(['test', MessageField.Human, ActorId.Alice, scopeId, entry.commandId]));
    const humanId = hash.digest('hex');
    const legacy = { ...entry, identity: { ...identity, memoryId: humanId },
      stage: ContextExample.Prepared };
    const { principalKind: _principal, ...oldEntry } = legacy;
    journal.remove();
    const file = `${directory}/command-${humanId}.json`;
    writeFileSync(file, JSON.stringify(oldEntry));
    keys.provision(oldEntry.identity);
    await reconcileCommands(memory);
    assert.equal(existsSync(file), false);
    assert.equal(keys.status(oldEntry.identity), 'destroyed');
    keys.delete(identity);
    return;
  }
  journal.save({ ...entry, stage, appendUntil: 0 });
  if (stage === DeliveryExample.Unconfirmed) {
    await reconcileCommands(memory);
    assert.notEqual(journal.read(), null);
    assert.equal(keys.status(identity), 'available');
    const advanced = { ...identity, memoryId: `advance-${stage}` };
    keys.provision(advanced);
    await setup.append(`scope-${scopeId}`, MemoryExample.Written, {
      schemaVersion: 1, scopeId, scopeKind: MemoryScope.Person, ownerId: ActorId.Alice,
      memoryId: advanced.memoryId, revision: 1, kind: DeliveryExample.Fact, pinned: false,
      expiresAt: null, sources: [], dependsOn: [],
      ...keys.encrypt(advanced, 'Another scope event') });
  }
  await reconcileCommands(memory);
  assert.equal(journal.read(), null);
  assert.equal(keys.status(identity), 'destroyed');
  await setup.runner.run(projection);
}

it.each(recoveryStages)(
  'cleans recovery records only after a definite failure: %s', recoveryCleanup);

async function closedDuringWrite()
{
  await refusesPreparedWrite('turn');
}

it('refuses a turn closed during write preparation', closedDuringWrite);

/** Supply more facts than the signed evidence includes. */
const extraReference = 'superset';
/** Change a loaded fact before it is used as a dependency. */
const correctedFact = 'corrected';
/** Omit the record which would prove that the turn received the facts. */
const absentRecord = 'absent';
/** Present a record with no facts. */
const emptyProof = 'empty';

async function grantChangedDuringLineage(restore: boolean)
{
  const body = await loadedWrite(`lineage-grant-change-${String(restore)}`);
  const chat = await readChatFacts(setup.nats.store, 'test', 'conversation', 'turn');
  const scopeSubject = `scope-${scopeId}`;
  const before = await setup.nats.store.head(scopeSubject);
  const originalRead = setup.nats.store.readStream.bind(setup.nats.store);
  const originalCipher = crypto.createCipheriv;
  let prepared = false;
  let changed = false;
  let finished = false;
  function createCipher(...argumentsValue: Parameters<typeof originalCipher>)
  {
    const cipher = originalCipher(...argumentsValue);
    prepared = true;
    return cipher;
  }
  async function* readStream(subject: string, from?: number, deadline?: number,
    includeConversationCloses?: boolean)
  {
    const lineageRead = prepared && !changed && subject === MemoryStream.Conversation;
    if (lineageRead) {
      assert.equal(from, chat.sequence + 1);
      assert.equal(includeConversationCloses, true);
      changed = true;
      const fields = { resourceType: DeliveryExample.Write, resourceId: scopeId,
        granteeKind: MemoryExample.Assistant, granteeId: 'assistant', revokedBy: ActorId.Alice };
      const revoked = await setup.append(grantStream(DeliveryExample.Write, scopeId),
        'grant.revoked', fields);
      await setup.auth.handler.handle(revoked, setup.db);
      if (restore)
        await grantWrite('assistant');
    }
    yield* originalRead(subject, from, deadline, includeConversationCloses);
    if (lineageRead) {
      const nowCheck = expect(performance.now());
      nowCheck.toBeLessThan(deadline!);
      finished = true;
    }
  }
  const cipher = vi.spyOn(crypto, 'createCipheriv');
  cipher.mockImplementationOnce(createCipher);
  const reads = vi.spyOn(setup.nats.store, 'readStream');
  reads.mockImplementation(readStream);
  try {
    const response = await backendRemember(body);
    assert.equal(changed, true);
    assert.equal(finished, true);
    const statusCheck = expect.soft(response.statusCode, response.body);
    statusCheck.toBe(403);
    const positionCheck = expect.soft(await setup.nats.store.head(scopeSubject));
    positionCheck.toBe(before);
  } finally {
    reads.mockRestore();
    cipher.mockRestore();
  }
}

it.each([false, true])(
  'refuses a write grant changed during the final lineage read (restored=%s)',
  grantChangedDuringLineage);

async function rightsWithdrawnBeforeAppend(kind: string)
{
  const body = await loadedWrite(`append-rights-${kind}`);
  const scopeSubject = `scope-${scopeId}`;
  const before = await setup.nats.store.head(scopeSubject);
  const originalAppend = setup.nats.store.append.bind(setup.nats.store);
  let changed = false;
  async function append(command: Parameters<typeof originalAppend>[0])
  {
    const eventType = eventTypeSchema.parse(command.event).type;
    if (eventType === MemoryExample.Written) {
      assert.equal(changed, false);
      changed = true;
      if (kind === DeliveryExample.Write) {
        const fields = { resourceType: DeliveryExample.Write, resourceId: scopeId,
          granteeKind: MemoryExample.Assistant, granteeId: 'assistant', revokedBy: ActorId.Alice };
        const revoked = await setup.append(grantStream(DeliveryExample.Write, scopeId),
          'grant.revoked', fields);
        await setup.auth.handler.handle(revoked, setup.db);
      } else {
        const settings = { assistantId: 'assistant', changedBy: ActorId.Alice,
          changedFields: ['active'], active: false };
        await setup.append(MemoryStream.Assistant, 'assistant.settings_changed', settings);
      }
      // Wait for the saved change before allowing the real store to append the fact.
      const nowCheck = expect(performance.now());
      nowCheck.toBeLessThan(command.deadline!);
    }
    return originalAppend(command);
  }
  const appends = vi.spyOn(setup.nats.store, 'append');
  appends.mockImplementation(append);
  try {
    const response = await backendRemember(body);
    assert.equal(changed, true);
    const statusCheck = expect.soft(response.statusCode, response.body);
    statusCheck.toBe(403);
    const positionCheck = expect.soft(await setup.nats.store.head(scopeSubject));
    positionCheck.toBe(before);
  } finally {
    appends.mockRestore();
  }
}

it.each([DeliveryExample.Write, 'assistant_access'])(
  'refuses %s withdrawn immediately before the real store append', rightsWithdrawnBeforeAppend);

async function refusesWithoutFact(body: Awaited<ReturnType<typeof recalledRemember>>)
{
  const before = await setup.nats.store.head(`scope-${scopeId}`);
  const response = await backendRemember(body);
  assert.equal(response.statusCode, 403, response.body);
  const responseCheck = expect(messageObjectSchema.parse(response.json()));
  responseCheck.toEqual({ status: MemoryExample.Refused });
  assert.equal(await setup.nats.store.head(`scope-${scopeId}`), before);
}

async function completeLoadedWrite()
{
  const body = await loadedWrite();
  const secondMetadata = { ...metadata, callId: 'second-recall' };
  const argumentsValue = { scopeId, query: MemoryExample.Query };
  const secondCall = { ...call, params: { ...call.params,
    arguments: argumentsValue, _meta: secondMetadata } };
  assert.equal((await setup.call(headers, secondCall, route)).status, 200);
  const chat = await readChatFacts(setup.nats.store, 'test', 'conversation', 'turn');
  body.params.arguments.dependsOn = [...chat.memoryContext!.references];
  body.params.arguments.dependsOn.reverse();
  const first = await backendRemember(body);
  assert.equal(first.statusCode, 200, first.body);
  const saved = rememberedSchema.parse(first.json()).result.structuredContent;
  const retry = await backendRemember(body);
  const retryCheck = expect(messageObjectSchema.parse(retry.json()));
  retryCheck.toEqual(messageObjectSchema.parse(first.json()));
  const rows: StoredEvent[] = [];
  for await (const row of setup.nats.store.readStream(`scope-${scopeId}`)) {
    if (row.event.id === saved.memoryId)
      rows.push(row);
  }
  const rowsCheck = expect(rows);
  rowsCheck.toHaveLength(1);
  const dataCheck = expect(rows[0]?.event.data);
  dataCheck.toMatchObject({ dependsOn: body.params.arguments.dependsOn });
  const directory = memoryFixtureDirectory(setup);
  const filesBefore = readdirSync(directory);
  const cold = { readStream: setup.nats.store.readStream.bind(setup.nats.store),
    clock: setup.nats.store.clock };
  const responseCheck = expect((await readChatFacts(cold, 'test', 'conversation', 'turn')).memoryContext);
  responseCheck
    .toEqual(chat.memoryContext);
  await setup.runner.rebuild(projection);
  const rebuilt = await setup.db.query(`SELECT scope_id AS "scopeId",
    dependency_id AS "memoryId", dependency_revision::integer AS revision
    FROM memory_dependencies WHERE memory_id=$1`, [saved.memoryId]);
  const additionalRowsCheck = expect(rebuilt.rows);
  additionalRowsCheck.toHaveLength(body.params.arguments.dependsOn.length);
  const rebuiltRowsCheck = expect(rebuilt.rows);
  rebuiltRowsCheck.toEqual(expect.arrayContaining(body.params.arguments.dependsOn));
  const readdirSyncCheck = expect(readdirSync(directory));
  readdirSyncCheck.toEqual(filesBefore);
  body.params.arguments.dependsOn.reverse();
  await refusesWithoutFact(body);
  body.params.arguments.dependsOn.pop();
  await refusesWithoutFact(body);
}

it('saves complete lineage across recalls in any order and returns a lost receipt once',
  completeLoadedWrite);

async function firstProofGeneration()
{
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

async function changedLoadedContext(change: string)
{
  const body = await loadedWrite();
  const prepared = await contextRecord();
  if (change === extraReference) {
    body.params.arguments.dependsOn.push({ scopeId, memoryId: 'fact_20', revision: 1 });
  } else {
    let data: typeof prepared = { ...prepared, action: ContextExample.Invalidated,
      reason: ContextExample.Changed };
    if (change === ContextExample.Ended)
      data = { ...data, action: ContextExample.Ended, reason: ContextExample.Ended };
    if (change === MemoryScope.Group || change === MemoryScope.Notes) {
      const otherScope = memoryScopeId('test', change, AccessCase.Sales);
      const additions = [{ scopeId: otherScope, memoryId: 'shared-fact', revision: 1 }];
      Object.assign(data, { action: ContextExample.Loaded, reason: MemoryExample.None,
        delivery: MemoryTool.Recall,
        callDigest: 'c'.repeat(64), dispatchDigest: 'd'.repeat(64), additions,
        scopePositions: [{ scopeId: otherScope, position: 0 }], byteCount: 1 });
    }
    await seedEvidence(data);
  }
  await refusesWithoutFact(body);
}

async function changedPersonalContext(change: string)
{
  await changedLoadedContext(change);
}

it.each([extraReference, ContextExample.Invalidated, ContextExample.Ended, MemoryScope.Group,
  MemoryScope.Notes])(
  'refuses complete person lineage when the loaded context has %s', changedPersonalContext);

it.each([MemoryScope.Group, MemoryScope.Notes])(
  'refuses a team assistant write after loaded %s references', teamFixture, changedLoadedContext);

async function racesLoadedContext(change: string)
{
  const body = await loadedWrite();
  const prepared = await contextRecord();
  const original = setup.nats.store.readStream.bind(setup.nats.store);
  const chat = await readChatFacts(setup.nats.store, 'test', 'conversation', 'turn');
  let changed = false;
  let sawIncrement = false;
  async function* read(subject: string, from?: number, deadline?: number,
    includeCloses?: boolean)
  {
    if (subject === `scope-${scopeId}` && !changed) {
      changed = true;
      if (change === MemoryExample.Closed) {
        await setup.append('participation-conversation', MemoryExample.ConversationClosed,
          { conversationId: 'conversation', closedBy: ActorId.Alice });
      } else {
        const data = { ...prepared, action: ContextExample.Invalidated, reason: ContextExample.Changed };
        if (change === ContextExample.Loaded) {
          Object.assign(data, { action: ContextExample.Loaded, reason: MemoryExample.None,
            delivery: MemoryTool.Recall,
            callDigest: 'e'.repeat(64), dispatchDigest: 'f'.repeat(64), byteCount: 1,
            additions: [{ scopeId, memoryId: MemoryExample.Pinned, revision: 1 }] });
        }
        await seedEvidence(data);
      }
    }
    if (changed && subject === MemoryStream.Conversation) {
      const fromCheck = expect(from);
      fromCheck.toBeGreaterThan(chat.sequence);
      sawIncrement = true;
    }
    yield* original(subject, from, deadline, includeCloses);
  }
  const reads = vi.spyOn(setup.nats.store, 'readStream');
  reads.mockImplementation(read);
  try {
    await refusesWithoutFact(body);
    assert.equal(changed, true);
    assert.equal(sawIncrement, true);
  } finally {
    reads.mockRestore();
  }
}

it.each([ContextExample.Loaded, ContextExample.Invalidated, MemoryExample.Closed])(
  'refuses %s after reading evidence using only new conversation rows', racesLoadedContext);

async function obsoleteLoadedFact(change: string)
{
  const expires = Date.now() + MemoryTime.LifetimeMs;
  const identity = { silo: 'test', scopeId, scopeKind: MemoryScope.Person,
    ownerId: ActorId.Alice, memoryId: 'expiring-loaded', revision: 1 };
  keys.provision(identity);
  await setup.append(`scope-${scopeId}`, MemoryExample.Written, {
    schemaVersion: 1, scopeId, scopeKind: MemoryScope.Person, ownerId: ActorId.Alice,
    memoryId: identity.memoryId, revision: 1, kind: DeliveryExample.Fact, pinned: false,
    expiresAt: new Date(expires).toISOString(), sources: [], dependsOn: [],
    ...keys.encrypt(identity, 'Deliver exactly') });
  await setup.runner.run(projection);
  const body = await loadedWrite();
  const dependsOnCheck = expect(body.params.arguments.dependsOn);
  dependsOnCheck.toContainEqual({ scopeId,
    memoryId: identity.memoryId, revision: 1 });
  if (change === correctedFact) {
    await setup.append(`scope-${scopeId}`, DeliveryExample.Corrected, { scopeId,
      memoryId: identity.memoryId, ciphertext: 'ZmFrZS1jaXBoZXJ0ZXh0', keyId: 'key:2' });
  }
  if (change === DeliveryExample.Erased) {
    await setup.append(`scope-${scopeId}`, DeliveryExample.Forgotten, { scopeId,
      memoryId: identity.memoryId });
  }
  const now = Date.now.bind(Date);
  const clock = vi.spyOn(Date, 'now');
  if (change === MemoryExample.Expired) {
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

it.each([MemoryExample.Expired, correctedFact, DeliveryExample.Erased])(
  'refuses a loaded fact that is %s before any fact append', obsoleteLoadedFact);

async function missingLoadedEvidence(stage: string)
{
  const body = await recalledRemember('missing-evidence');
  const selected = await preparationTurn(body);
  if (stage !== absentRecord) {
    const original = await contextRecord();
    const data = { ...original, turnId: 'preparation-turn', threadId: 'preparation-thread',
      inputGeneration: 'preparation-input' };
    await seedEvidence(data);
    if (stage === emptyProof) {
      const loaded = { ...data, action: ContextExample.Loaded, delivery: MemoryTool.Recall,
        callDigest: '1'.repeat(64), dispatchDigest: '2'.repeat(64), byteCount: 1 };
      await seedEvidence(loaded);
    }
  }
  const before = await setup.nats.store.head(`scope-${scopeId}`);
  const response = await backendRemember(selected.body, selected.overrides);
  const responseCheck = expect(messageObjectSchema.parse(response.json()));
  responseCheck.toEqual({ status: MemoryExample.Refused });
  assert.equal(await setup.nats.store.head(`scope-${scopeId}`), before);
}

it.each([absentRecord, ContextExample.Prepared, emptyProof])(
  'refuses valid personal proofs with %s loaded evidence', missingLoadedEvidence);

/** Use the evidence from a previous lookup. */
const olderProof = 'old';
/** Present evidence for a different command. */
const otherInput = 'input';
/** Include the target revision among its own dependencies. */
const selfReference = 'self';
/** Supply only part of the evidence which the assistant received. */
const partialEvidence = 'selective';

async function preparesColdChangeGrant(operation: ChangeOperation)
{
  const subject = grantStream(DeliveryExample.Write, scopeId);
  const original = setup.nats.store.readStream.bind(setup.nats.store);
  let coldRead = false;
  async function* readStream(...args: Parameters<typeof original>)
  {
    if (args[0] === subject && !coldRead) {
      coldRead = true;
      // Reproduce a first grant lookup taking longer than the signed pass lasts.
      await pause(MemoryTime.SlowReadMs);
    }
    yield* original(...args);
  }
  const reads = vi.spyOn(setup.nats.store, 'readStream');
  reads.mockImplementation(readStream);
  try {
    await changeRequest(operation);
    assert.equal(coldRead, true);
  } finally {
    reads.mockRestore();
  }
}

it.each([MemoryTool.Correct, MemoryTool.Forget] as const)(
  'finishes a cold write-grant lookup before signing the valid %s control', preparesColdChangeGrant);

async function preparesColdChangeReceipt(operation: ChangeOperation)
{
  const original = setup.auth.applied.bind(setup.auth);
  let coldRead = false;
  async function applied(eventId: string)
  {
    if (!coldRead) {
      coldRead = true;
      // Reproduce a first IAM receipt lookup taking longer than the signed pass lasts.
      await pause(MemoryTime.SlowReadMs);
    }
    return original(eventId);
  }
  const receipts = vi.spyOn(setup.auth, 'applied');
  receipts.mockImplementation(applied);
  try {
    await changeRequest(operation);
    assert.equal(coldRead, true);
  } finally {
    receipts.mockRestore();
  }
}

it.each([MemoryTool.Correct, MemoryTool.Forget] as const)(
  'finishes a cold IAM receipt lookup before signing the valid %s control',
  preparesColdChangeReceipt);

async function changeGrant(resourceType: string, granteeKind: string, recorded: boolean)
{
  const request = await changeRequest(MemoryTool.Forget);
  const granteeId = granteeKind === ordinaryMemberExample ? ActorId.Alice : MemoryExample.Assistant;
  const subject = grantStream(resourceType, scopeId);
  const data = { resourceType, resourceId: scopeId, granteeKind, granteeId, revokedBy: ActorId.Alice };
  if (recorded) {
    // Leave OpenFGA allowed to prove that the saved grant is checked separately.
    await setup.append(subject, 'grant.revoked', data);
  } else {
    const event = envelope('test', subject, 'grant.revoked', data);
    await setup.auth.handler.handle(event, setup.db);
  }
  await refusedChange(request);
}

/** Vary the grant, its holder and whether the change is already recorded. */
const changeGrants = [
  [DeliveryExample.Read, ordinaryMemberExample, true],
  [DeliveryExample.Read, MemoryExample.Assistant, true],
  [DeliveryExample.Write, ordinaryMemberExample, true],
  [DeliveryExample.Write, MemoryExample.Assistant, true],
  [DeliveryExample.Read, ordinaryMemberExample, false],
  [DeliveryExample.Read, MemoryExample.Assistant, false],
  [DeliveryExample.Write, ordinaryMemberExample, false],
  [DeliveryExample.Write, MemoryExample.Assistant, false],
] as const;
it.each(changeGrants)('checks %s for %s (recorded=%s) before forget', changeGrant);

async function changeGrantDuringLineage(operation: ChangeOperation, restore: boolean,
  recorded = true)
{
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
    includeConversationCloses?: boolean)
  {
    const lineageRead = scopeChecked && !changed && subject === MemoryStream.Conversation;
    if (lineageRead) {
      assert.equal(from, chat.sequence + 1);
      assert.equal(includeConversationCloses, true);
      assert.equal(deadline, originalDeadline);
      changed = true;
      const fields = { resourceType: DeliveryExample.Write, resourceId: scopeId,
        granteeKind: MemoryExample.Assistant, granteeId: 'assistant', revokedBy: ActorId.Alice };
      const subject = grantStream(DeliveryExample.Write, scopeId);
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
      const nowCheck = expect(performance.now());
      nowCheck.toBeLessThan(originalDeadline!);
      finished = true;
    }
  }
  // Install the race after preparation so it exercises the final signed check.
  const token = await changeToken(request);
  const reads = vi.spyOn(setup.nats.store, 'readStream');
  reads.mockImplementation(readStream);
  try {
    const response = await sendChange(request, token);
    assert.equal(changed, true);
    assert.equal(finished, true);
    assert.equal(response.statusCode, 403);
    const responseCheck = expect(messageObjectSchema.parse(response.json()));
    responseCheck.toEqual({ status: MemoryExample.Refused });
    assert.equal(await setup.nats.store.head(scopeSubject), before);
  } finally {
    reads.mockRestore();
  }
}

/** Check both changes when a dependency grant is withdrawn and restored. */
const changedLineageGrants = [
  [MemoryTool.Correct, false], [MemoryTool.Correct, true], [MemoryTool.Forget, false],
  [MemoryTool.Forget, true],
] as const;
it.each(changedLineageGrants)(
  'refuses %s when its write grant changes during the lineage read (restored=%s)',
  changeGrantDuringLineage);

async function changesIamDuringLineage(operation: ChangeOperation)
{
  await changeGrantDuringLineage(operation, false, false);
}

it.each([MemoryTool.Correct, MemoryTool.Forget] as const)(
  'rechecks current IAM permissions during final %s validation', changesIamDuringLineage);

async function preparesLineageObservation(operation: ChangeOperation)
{
  const originalHead = setup.nats.store.head.bind(setup.nats.store);
  const clock = coldLookupClock();
  let observe = false;
  let delayed = false;
  async function head(subject?: string, deadline?: number, includeConversationCloses?: boolean)
  {
    if (observe && !delayed && deadline === undefined && subject === `scope-${scopeId}`) {
      delayed = true;
      clock.advance();
    }
    return originalHead(subject, deadline, includeConversationCloses);
  }
  const originalContext = setup.tokens.memoryContext.bind(setup.tokens);
  async function memoryContext(...args: Parameters<typeof originalContext>)
  {
    const signed = await originalContext(...args);
    // Start observing after the valid control; the next scope read belongs to test setup.
    if (args[0]['operation'] === operation)
      observe = true;
    return signed;
  }
  const positions = vi.spyOn(setup.nats.store, 'head');
  positions.mockImplementation(head);
  const contexts = vi.spyOn(setup.tokens, 'memoryContext');
  contexts.mockImplementation(memoryContext);
  try {
    await changeGrantDuringLineage(operation, false);
    assert.equal(delayed, true);
  } finally {
    contexts.mockRestore();
    positions.mockRestore();
    clock.restore();
  }
}

it.each([MemoryTool.Correct, MemoryTool.Forget] as const)(
  'finishes the %s lineage test observations before signing its request',
  preparesLineageObservation);

async function correctPolicy(value: typeof ToolMode.Ask | typeof ToolMode.Block)
{
  await changePolicy(value);
}

it.each([ToolMode.Ask, ToolMode.Block] as const)('checks correct policy independently of recall: %s',
  correctPolicy);

async function changeScope(kind: typeof MemoryScope.Group | typeof MemoryScope.Notes, loaded: boolean)
{
  const assistant = await history(setup.nats.store, MemoryStream.Assistant, 'test');
  const dataCheck = expect(assistant[0]?.event.data);
  dataCheck.toMatchObject({ kind: AssistantKind.Team });
  const request = await changeRequest(MemoryTool.Forget);
  const owner = kind === MemoryScope.Group ? AccessCase.Sales : MemoryExample.Assistant;
  const otherScope = memoryScopeId('test', kind, owner);
  if (loaded) {
    const saved = await contextRecord();
    const loadedEvidence = { ...saved, action: ContextExample.Loaded, delivery: MemoryTool.Recall,
      callDigest: 'c'.repeat(64), dispatchDigest: 'd'.repeat(64), byteCount: 1,
      additions: [{ scopeId: otherScope, memoryId: 'other', revision: 1 }],
      scopePositions: [{ scopeId: otherScope, position: 0 }] };
    await seedEvidence(loadedEvidence);
    await refusedChange(request);
  } else {
    request.body.params.arguments.scopeId = otherScope;
    await refusedChange(request, 'agent_person_scope_only');
  }
}

it.each([[MemoryScope.Group, false], [MemoryScope.Notes, false], [MemoryScope.Group, true]] as const)(
  'refuses %s scope (already loaded=%s) for forget',
  teamFixture, changeScope);

async function changedTargetProof(change: string)
{
  const currentRevision = change === olderProof ? 2 : 1;
  const request = await changeRequest(MemoryTool.Forget, true, currentRevision);
  const input = request.body.params.arguments;
  const saved = await contextRecord();
  const token = await changeToken(request);
  const parsed = parseMemoryRequest(JSON.stringify(request.body), request.requestHeaders);
  const context = await verifyMemoryContext(token, setup.identity, parsed);
  let generation = saved.inputGeneration;
  let memoryId = String(input.memoryId);
  const revision = 1;
  if (change === MemoryExample.Turn)
    context.turn = 'other-turn';
  if (change === MemoryExample.Computer)
    context.generation = 2;
  if (change === otherInput)
    generation = 'other-input';
  if (change === MemoryExample.Missing) {
    const chat = await readChatFacts(setup.nats.store, 'test', 'conversation', 'turn');
    memoryId = chat.memoryContext!.references[1]!.memoryId;
  }
  if (change === DeliveryExample.Unloaded) {
    memoryId = 'fact_20';
    input.memoryId = memoryId;
  }
  const { recallProof } = await import('@opencrane/memory-recall/proof');
  input.recallProof = recallProof(testAuthConfig().cookieSecret, context,
    [{ memoryId, revision }], generation);
  await refusedChange(request);
}

it.each([MemoryExample.Turn, MemoryExample.Computer, otherInput, olderProof,
  MemoryExample.Missing, DeliveryExample.Unloaded])(
  'refuses a target proof with %s evidence', changedTargetProof);

async function correctionDependencies(change: typeof selfReference | typeof partialEvidence)
{
  const request = await changeRequest(MemoryTool.Correct);
  const input = request.body.params.arguments;
  const reference = z.object({ scopeId: z.string(), memoryId: z.string(), revision: z.number() });
  const references = z.array(reference);
  const dependencies = references.parse(input.dependsOn);
  if (change === selfReference) {
    dependencies.push({ scopeId, memoryId: String(input.memoryId), revision: 1 });
  } else {
    dependencies.pop();
  }
  input.dependsOn = dependencies;
  await refusedChange(request);
}

it.each([selfReference, partialEvidence] as const)(
  'refuses %s correction dependencies', correctionDependencies);

async function changedBeforeBackend()
{
  const request = await changeRequest(MemoryTool.Forget);
  const token = await changeToken(request);
  await saveHumanCorrection(String(request.body.params.arguments.memoryId));
  const response = await sendChange(request, token);
  const responseCheck = expect(messageObjectSchema.parse(response.json()));
  responseCheck.toEqual({ status: MemoryExample.Refused });
}

it('refuses a human correction saved after signing and before the backend check',
  changedBeforeBackend);

async function wrongChangeOperation()
{
  const request = await changeRequest(MemoryTool.Correct);
  // Use forget's references so a dependency refusal cannot hide a missing operation check.
  const chat = await readChatFacts(setup.nats.store, 'test', 'conversation', 'turn');
  request.body.params.arguments.dependsOn = chat.memoryContext!.references;
  const token = await changeToken(request, { operation: MemoryTool.Forget });
  const response = await sendChange(request, token);
  const responseCheck = expect(messageObjectSchema.parse(response.json()));
  responseCheck.toEqual({ status: MemoryExample.Refused });
}

it('refuses a forget pass with a correct body', wrongChangeOperation);

async function strictChangeInputs(operation: ChangeOperation)
{
  const request = await changeRequest(operation);
  const input = request.body.params.arguments;
  input.unexpected = true;
  function parse()
  {
    return parseMemoryRequest(JSON.stringify(request.body), request.requestHeaders);
  }
  const parseCheck = expect(parse);
  parseCheck.toThrow();
}

it.each([MemoryTool.Correct, MemoryTool.Forget] as const)('keeps %s inputs strict', strictChangeInputs);

async function missingChangeTool()
{
  const request = await changeRequest(MemoryTool.Correct);
  const catalogue = catalogueEvidence([recallTool, forgetTool]);
  await setup.append(DeliveryExample.Catalogue, 'mcp.server_discovered', { serverId: 'memory',
    connectionId: 'server', accountMode: MemoryExample.None, ...catalogue });
  await reviewCatalogue(setup, 'memory');
  await mode(setup, ToolMode.Allow);
  await publishMemory(setup);
  request.catalogue = catalogue;
  await refusedChange(request);
}

it('denies correct when the reviewed catalogue has no correct tool', missingChangeTool);

/** Hold the first read of recorded evidence. */
const historyRead = 'history';
/** Hold the first lookup of a permission receipt. */
const permissionRead = 'IAM';
/** Present the same preparation twice. */
const usedPreparation = 'reused';
/** Present a preparation for a different request. */
const otherPreparation = 'mismatched';

/** Run each operation with a slow history read and a slow permission read. */
const backendDelays = [
  [MemoryTool.Recall, historyRead], [MemoryTool.Recall, permissionRead],
  [MemoryTool.Correct, historyRead], [MemoryTool.Correct, permissionRead],
  [MemoryTool.Forget, historyRead], [MemoryTool.Forget, permissionRead],
] as const;
async function delayedBackend(operation: PreparedOperation,
  step: typeof historyRead | typeof permissionRead, revoke = false)
{
  let body: PreparedRequest = call;
  let requestHeaders = headers;
  let token = '';
  let change: ChangeRequest | undefined;
  if (operation === MemoryTool.Recall) {
    // Sign only after the server finishes the deliberately slow preparation.
  } else {
    const request = await changeRequest(operation, false);
    body = request.body;
    requestHeaders = request.requestHeaders;
    change = request;
  }
  const clock = memoryClock();
  async function delay()
  {
    clock.advance(MemoryTime.SlowReadMs);
    if (revoke) {
      const revokedGrant = { resourceType: DeliveryExample.Read, resourceId: scopeId,
        granteeKind: ordinaryMemberExample, granteeId: ActorId.Alice, revokedBy: ActorId.Alice };
      await setup.append(grantStream(DeliveryExample.Read, scopeId), 'grant.revoked', revokedGrant);
    }
  }
  const timing = timeMemoryPath(setup, step, delay);
  try {
    if (operation === MemoryTool.Recall) {
      if (revoke) {
        const claims = await recallClaims(setup);
        const preparing = await preparationToken(setup, claims);
        const request = { method: 'POST' as const, url: `${route}/prepare`, payload: call,
          headers: { ...headers, 'x-memory-context': preparing } };
        const response = await app.inject(request);
        assert.equal(response.statusCode, 403);
        const responseCheck = expect(messageObjectSchema.parse(response.json()));
        responseCheck.toEqual({ status: MemoryExample.Refused });
        timing.report(operation, revoke);
        assert.equal(timing.delayed(), true);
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
    assert.equal(timing.delayed(), true);
    if (revoke) {
      assert.equal(response.statusCode, 403);
      const responseCheck = expect(messageObjectSchema.parse(response.json()));
      responseCheck.toEqual({ status: MemoryExample.Refused });
    } else {
      assert.equal(response.statusCode, 200, response.body);
      assert.equal(timing.preparedBeforeAccess(), true);
    }
  } finally {
    timing.restore();
  }
}

it.each(backendDelays)('allows %s after a slow backend %s read', delayedBackend);

async function revokedDuringBackend(operation: PreparedOperation,
  step: typeof historyRead | typeof permissionRead)
{
  await delayedBackend(operation, step, true);
}

/** Withdraw a grant while a change is waiting to be prepared. */
const revokedChangeDelays = [
  [MemoryTool.Correct, historyRead], [MemoryTool.Correct, permissionRead],
  [MemoryTool.Forget, historyRead], [MemoryTool.Forget, permissionRead],
] as const;
it.each(revokedChangeDelays)(
  'refuses the final %s pass revoked during a slow backend %s read', revokedDuringBackend);

async function revokedRecallPreparation(step: typeof historyRead | typeof permissionRead)
{
  await delayedBackend(MemoryTool.Recall, step, true);
}

it.each([historyRead, permissionRead] as const)(
  'refuses recall preparation revoked during a slow backend %s read', revokedRecallPreparation);

async function expiresAfterPreparation(operation: ChangeOperation)
{
  const request = await changeRequest(operation, false);
  const clock = memoryClock();
  const token = await changeToken(request);
  const before = await setup.nats.store.head(`scope-${scopeId}`);
  const append = setup.nats.store.append.bind(setup.nats.store);
  let attempted = false;
  async function expire(command: Parameters<typeof append>[0])
  {
    const event = eventTypeSchema.parse(command.event);
    if (event.type === DeliveryExample.Corrected || event.type === DeliveryExample.Forgotten) {
      attempted = true;
      clock.advance(MemoryTime.PassMs + 1);
    }
    return append(command);
  }
  const appendSpy = vi.spyOn(setup.nats.store, 'append');
  appendSpy.mockImplementation(expire);
  const response = await sendChange(request, token);
  assert.equal(attempted, true);
  assert.equal(response.statusCode, 403, response.body);
  const responseCheck = expect(messageObjectSchema.parse(response.json()));
  responseCheck.toEqual({ status: MemoryExample.Refused });
  assert.equal(await setup.nats.store.head(`scope-${scopeId}`), before);
}

it.each([MemoryTool.Correct, MemoryTool.Forget] as const)(
  'refuses %s when its original access deadline expires after preparation', expiresAfterPreparation);

/** Exercise stale, absent and mismatched preparation evidence on the same Recall call. */
const invalidRecallClaims = [
  MemoryExample.Missing, usedPreparation, MemoryExample.Expired, otherPreparation,
] as const;

async function refusesPreparation(change: typeof invalidRecallClaims[number])
{
  const original = await signedRecall(setup);
  const claims = decodeJwt(original);
  if (change === MemoryExample.Missing)
    delete claims['preparationId'];
  if (change === otherPreparation)
    claims['inputGeneration'] = 'another-input';
  const request = { method: 'POST' as const, url: route, payload: call,
    headers: { ...headers, 'x-memory-context': original } };
  if (change === usedPreparation)
    assert.equal((await app.inject(request)).statusCode, 200);
  if (change === MemoryExample.Expired)
    await pause(30_100);
  claims['dispatch'] = await memoryBinding(setup);
  request.headers['x-memory-context'] = await setup.tokens.memoryContext(claims,
    Date.now() + MemoryTime.PassMs);
  const response = await app.inject(request);
  assert.equal(response.statusCode, 403);
  const responseCheck = expect(messageObjectSchema.parse(response.json()));
  responseCheck.toEqual({ status: MemoryExample.Refused });
}

it.each(invalidRecallClaims)(
  'refuses a %s recall preparation', refusesPreparation, MemoryTime.PreparationTestMs);

async function gatewayPreparation(operation: PreparedOperation,
  step: typeof historyRead | typeof permissionRead)
{
  let body: PreparedRequest = call;
  let requestHeaders = headers;
  if (operation !== MemoryTool.Recall) {
    const request = await changeRequest(operation, false);
    body = request.body;
    requestHeaders = request.requestHeaders;
  }
  const clock = memoryClock();
  function delay()
  {
    clock.advance(MemoryTime.SlowReadMs);
    return Promise.resolve();
  }
  const timing = timeMemoryPath(setup, step, delay);
  try {
    const response = await setup.call(requestHeaders, body, route);
    assert.equal(timing.delayed(), true);
    assert.equal(response.status, 200, response.text);
    const decodeJwtCheck = expect(decodeJwt(capability)['preparationId']);
    decodeJwtCheck.toEqual(expect.any(String));
    assert.equal(timing.preparedBeforeAccess(), true);
  } finally {
    timing.restore();
  }
}

it.each(backendDelays)(
  'prepares %s through the real gateway before signing after slow %s', gatewayPreparation);

async function usesOnlyPreparedReceipts()
{
  const signed = await signedRecall(setup);
  const receipts = vi.spyOn(setup.auth, 'applied');
  try {
    const request = { method: 'POST' as const, url: route, payload: call,
      headers: { ...headers, 'x-memory-context': signed } };
    const response = await app.inject(request);
    assert.equal(response.statusCode, 200);
    const receiptsCheck = expect(receipts);
    receiptsCheck.not.toHaveBeenCalled();
  } finally {
    receipts.mockRestore();
  }
}

it('uses prepared IAM receipts without loading them inside the signed recall',
  usesOnlyPreparedReceipts);

async function reusedForgetPreparation()
{
  memoryClock();
  const request = await changeRequest(MemoryTool.Forget, false);
  const original = await changeToken(request);
  const first = await sendChange(request, original);
  assert.equal(first.statusCode, 200, first.body);
  const claims = decodeJwt(original);
  claims['dispatch'] = await memoryBinding(setup);
  const reused = await setup.tokens.memoryContext(claims, Date.now() + MemoryTime.PassMs);
  const response = await sendChange(request, reused);
  const responseCheck = expect(messageObjectSchema.parse(response.json()));
  responseCheck.toEqual({ status: MemoryExample.Refused });
}

it('refuses a reused Forget preparation with a fresh signed pass', reusedForgetPreparation);

async function revokedDuringCorrectPreparation()
{
  const request = await changeRequest(MemoryTool.Correct, false);
  const readStream = setup.nats.store.readStream.bind(setup.nats.store);
  let revoked = false;
  async function* slowScope(...args: Parameters<typeof readStream>)
  {
    yield* readStream(...args);
    if (args[0] === `scope-${scopeId}` && !revoked) {
      revoked = true;
      await pause(MemoryTime.SlowReadMs);
      const fields = { resourceType: DeliveryExample.Write, resourceId: scopeId,
        granteeKind: ordinaryMemberExample, granteeId: ActorId.Alice, revokedBy: ActorId.Alice };
      await setup.append(grantStream(DeliveryExample.Write, scopeId), 'grant.revoked', fields);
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
  assert.equal(revoked, true);
  const decodeJwtCheck = expect(decodeJwt(signed)['preparationId']);
  decodeJwtCheck.toEqual(expect.any(String));
  const response = await sendChange(request, signed);
  const responseCheck = expect(messageObjectSchema.parse(response.json()));
  responseCheck.toEqual({ status: MemoryExample.Refused });
}

it('refuses revocation during slow Correct preparation with a fresh pass',
  revokedDuringCorrectPreparation);

async function invalidChangePreparation(operation: ChangeOperation,
  change: typeof MemoryExample.Missing | typeof MemoryExample.Expired | typeof otherPreparation)
{
  const request = await changeRequest(operation, false);
  const original = await changeToken(request);
  const claims = decodeJwt(original);
  const responseCheck = expect(claims['preparationId']);
  responseCheck.toEqual(expect.any(String));
  if (change === MemoryExample.Missing) {
    delete claims['preparationId'];
  }
  if (change === otherPreparation) {
    claims['requestId'] = crypto.randomUUID();
  }
  if (change === MemoryExample.Expired) {
    await pause(30_100);
  }
  claims['dispatch'] = await memoryBinding(setup);
  const signed = await setup.tokens.memoryContext(claims, Date.now() + MemoryTime.PassMs);
  const response = await sendChange(request, signed);
  const refusalCheck = expect(messageObjectSchema.parse(response.json()));
  refusalCheck.toEqual({ status: MemoryExample.Refused });
}

/** Keep the operation fixed while changing the preparation claim. */
const invalidChangePreparations = [
  [MemoryTool.Correct, MemoryExample.Missing], [MemoryTool.Correct, MemoryExample.Expired],
  [MemoryTool.Correct, otherPreparation],
  [MemoryTool.Forget, MemoryExample.Missing], [MemoryTool.Forget, MemoryExample.Expired],
  [MemoryTool.Forget, otherPreparation],
] as const;
it.each(invalidChangePreparations)('refuses %s with a %s preparation',
  invalidChangePreparation, MemoryTime.PreparationTestMs);

async function usesPreparedChangeReads(operation: ChangeOperation)
{
  memoryClock();
  const request = await changeRequest(operation, false);
  const signed = await changeToken(request);
  const receipts = vi.spyOn(setup.auth, 'applied');
  const reads = vi.spyOn(setup.nats.store, 'readStream');
  try {
    const response = await sendChange(request, signed);
    assert.equal(response.statusCode, 200, response.body);
    const receiptsCheck = expect(receipts);
    receiptsCheck.not.toHaveBeenCalled();
    for (const [subject, from] of reads.mock.calls) {
      if (subject === `scope-${scopeId}` || subject === MemoryStream.Conversation) {
        const fromCheck = expect(from);
        fromCheck.toBeGreaterThan(1);
      }
    }
  } finally {
    reads.mockRestore();
    receipts.mockRestore();
  }
}

it.each([MemoryTool.Correct, MemoryTool.Forget] as const)(
  'uses prepared history and IAM receipts inside the signed %s pass', usesPreparedChangeReads);

async function gatewayLoadedReceipts(operation: PreparedOperation,
  otherScope: boolean)
{
  const clock = memoryClock();
  let body: PreparedRequest = call;
  let requestHeaders = headers;
  if (operation === MemoryTool.Recall && !otherScope) {
    const initial = { ...call, params: { ...call.params,
      _meta: { ...metadata, callId: 'loaded-person' } } };
    const loaded = await setup.call(headers, initial, route);
    assert.equal(loaded.status, 200, loaded.text);
  } else if (operation !== MemoryTool.Recall) {
    const request = await changeRequest(operation, false);
    body = request.body;
    requestHeaders = request.requestHeaders;
  }
  const requiredReceipts: string[] = [];
  if (otherScope) {
    await seedScopedFacts(setup, false);
    const notesId = memoryScopeId('test', MemoryScope.Notes, 'assistant');
    const notesCall = { ...call, params: { ...call.params,
      arguments: { scopeId: notesId, query: '' },
      _meta: { ...metadata, callId: 'loaded-notes' } } };
    const loaded = await setup.call(headers, notesCall, route);
    assert.equal(loaded.status, 200, loaded.text);
    const grants = await history(setup.nats.store, grantStream(DeliveryExample.Read, notesId), 'test');
    for (const grant of grants) requiredReceipts.push(grant.event.id);
  }
  let accessStarted = false;
  let lateReceipts = 0;
  const preparedReceipts = new Set<string>();
  const originalStarted = memoryPreparation.memoryAccessStarted;
  function startAccess(...args: Parameters<typeof originalStarted>)
  {
    accessStarted = true;
    return originalStarted(...args);
  }
  const originalApplied = setup.auth.applied.bind(setup.auth);
  async function applied(eventId: string)
  {
    if (accessStarted) {
      lateReceipts += 1;
      clock.advance(MemoryTime.SlowReadMs);
    } else {
      preparedReceipts.add(eventId);
    }
    return originalApplied(eventId);
  }
  const started = vi.spyOn(memoryPreparation, 'memoryAccessStarted');
  started.mockImplementation(startAccess);
  const receipts = vi.spyOn(setup.auth, 'applied');
  receipts.mockImplementation(applied);
  try {
    const response = await setup.call(requestHeaders, body, route);
    assert.equal(accessStarted, true);
    assert.equal(response.status, 200, response.text);
    assert.equal(lateReceipts, 0);
    for (const eventId of requiredReceipts) assert.equal(preparedReceipts.has(eventId), true);
  } finally {
    receipts.mockRestore();
    started.mockRestore();
  }
}

/** Require a recorded acknowledgement before relying on the loaded facts. */
const loadedReceiptCases = [
  [MemoryTool.Recall, false], [MemoryTool.Correct, false], [MemoryTool.Forget, false],
  [MemoryTool.Recall, true],
] as const;
it.each(loadedReceiptCases)(
  'prepares loaded receipts before gateway %s access (another scope=%s)', gatewayLoadedReceipts);

async function rejectsInvalidPreparationReply(status: number,
  responseBody: (typeof invalidPreparationReplies)[number][1])
{
  const originalFetch = globalThis.fetch;
  async function fetchPreparation(input: Parameters<typeof fetch>[0],
    init?: Parameters<typeof fetch>[1])
  {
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
  const requests = vi.spyOn(globalThis, 'fetch');
  requests.mockImplementation(fetchPreparation);
  try {
    const refused = expect(signedRecall(setup));
    await refused.rejects.toThrow();
  } finally {
    requests.mockRestore();
  }
}

/** Reject a refused request or a success without preparation evidence. */
const invalidPreparationReplies = [
  [403, { preparationId: MemoryServer.RequestId, inputGeneration: 'input' }],
  [200, { status: MemoryExample.Refused }],
] as const;
it.each(invalidPreparationReplies)(
  'rejects an invalid preparation reply with HTTP %s before signing', rejectsInvalidPreparationReply);

async function reportsPreparationRefusal()
{
  await mode(setup, ToolMode.Block);
  const refused = expect(signedRecall(setup));
  await refused.rejects.toThrow('Memory preparation refused (403)');
}

it('reports a refused preparation before signing a recall pass', reportsPreparationRefusal);

/** Read the original receipt after the member has made another correction. */
const supersededRevision = 'superseded';
/** Read the original receipt after the member has removed the fact. */
const erasedRevision = 'erased';

/** Read the original receipt after another edit and after erasure without decrypting the fact. */
async function checkSupersededReceipt()
{
  const { correct } = await import('@opencrane/memory-changes/correct');
  await correct(correctionOptions(), ActorId.Alice, { scopeId, memoryId: MemoryExample.Target }, {
    commandId: 'human-correction', expectedRevision: 2, text: 'Later replacement',
    kind: DeliveryExample.Fact, pinned: false, expiresAt: null });
  const decrypts = vi.spyOn(crypto, 'createDecipheriv');
  decrypts.mockClear();
  const afterChangeReceipt = await correctionStatus();
  const afterChangeCheck = expect(messageObjectSchema.parse(afterChangeReceipt.json()));
  afterChangeCheck.toMatchObject({ revision: 2,
    contentStatus: supersededRevision });
  const keysBefore = readdirSync(memoryFixtureDirectory(setup));
  await setup.append(`scope-${scopeId}`, DeliveryExample.Forgotten, { scopeId,
    memoryId: MemoryExample.Target });
  const erased = await correctionStatus();
  const erasedCheck = expect(messageObjectSchema.parse(erased.json()));
  erasedCheck.toMatchObject({ outcome: DeliveryExample.Accepted, revision: 2,
    contentStatus: erasedRevision });
  // Allow one session-cookie decryption per HTTP status read.
  const decryptionCount = decrypts.mock.calls.length;
  decrypts.mockRestore();
  assert.equal(decryptionCount, 2);
  const readdirSyncCheck = expect(readdirSync(memoryFixtureDirectory(setup)));
  readdirSyncCheck.toEqual(keysBefore);
}

async function savedAgentCorrection(lostReply: boolean)
{
  memoryClock();
  const scope = { scopeId, scopeKind: MemoryScope.Person, ownerId: ActorId.Alice };
  const { remember } = await import('@opencrane/memory-changes/commands');
  await remember(correctionOptions(), ActorId.Alice, scope, { commandId: 'change', text: 'Human fact',
    kind: DeliveryExample.Fact, pinned: false, expiresAt: null, sources: [], dependsOn: [] });
  const initialReceipt = await correctionStatus();
  const initialCheck = expect(messageObjectSchema.parse(initialReceipt.json()));
  initialCheck.toEqual({ outcome: DeliveryExample.Unconfirmed });
  const request = await changeRequest(MemoryTool.Correct, false);
  const before = await setup.nats.store.head(`scope-${scopeId}`);
  const original = setup.nats.store.append.bind(setup.nats.store);
  async function append(command: Parameters<typeof original>[0])
  {
    const result = await original(command);
    const event = eventTypeSchema.parse(command.event);
    if (event.type === DeliveryExample.Corrected && lostReply) {
      throw new Error('Lost reply');
    }
    return result;
  }
  const appends = vi.spyOn(setup.nats.store, 'append');
  appends.mockImplementation(append);
  const response = await setup.call(request.requestHeaders, request.body, route);
  assert.equal(response.status, 200, response.text);
  const received = changeReplySchema.parse(JSON.parse(response.text));
  assert.equal(received.result.structuredContent.outcome,
    lostReply ? DeliveryExample.Unconfirmed : DeliveryExample.Accepted);
  appends.mockRestore();
  const rows = await history(setup.nats.store, `scope-${scopeId}`, 'test');
  const saved = rows.at(-1)!;
  const sequenceCheck = expect(saved.sequence);
  sequenceCheck.toBeGreaterThan(before);
  const rowsCheck = expect(rows);
  rowsCheck.toHaveLength(25);
  const requestId = requestIdSchema.parse(decodeJwt(capability)['requestId']);
  const eventCheck = expect(saved.event);
  eventCheck.toMatchObject({ type: DeliveryExample.Corrected,
    principal: { kind: DeliveryExample.Agent, id: ActorId.Alice }, correlation: {
      conversation: 'conversation', turn: 'turn', request: requestId },
    data: { memoryId: MemoryExample.Target, revision: 2, expectedRevision: 1,
      dependsOn: [{ scopeId, memoryId: MemoryExample.Pinned, revision: 1 }],
      sources: [{ memberId: ActorId.Alice, commandId: 'original-statement' }] } });
  const status = await correctionStatus();
  assert.equal(status.statusCode, 200, status.body);
  const statusCheck = expect(messageObjectSchema.parse(status.json()));
  statusCheck.toMatchObject({ outcome: DeliveryExample.Accepted, changeId: saved.event.id,
    memoryId: MemoryExample.Target, revision: 2, contentStatus: DeliveryExample.Current });
  await setup.runner.run(projection);
  const humanReceipt = await correctionStatus('changes');
  const humanCheck = expect(messageObjectSchema.parse(humanReceipt.json()));
  humanCheck.toMatchObject({ outcome: DeliveryExample.Saved, revision: 1 });
  const bodyCheck = expect(status.body);
  bodyCheck.not.toMatch(/canary|ciphertext|keyId|recallProof/u);
  const { detailFact } = await import('@opencrane/memory-history');
  const detail = await detailFact(correctionOptions(), ActorId.Alice, scope, MemoryExample.Target);
  const detailCheck = expect(detail);
  detailCheck.toMatchObject({ fact: { revision: 2, text: 'Replacement private canary' } });
  await setup.runner.rebuild(projection);
  const detailFactCheck = expect(await detailFact(correctionOptions(), ActorId.Alice, scope,
    MemoryExample.Target));
  detailFactCheck.toEqual(detail);
  const chat = await readChatFacts(setup.nats.store, 'test', 'conversation', 'turn');
  const referencesCheck = expect(chat.memoryContext?.references);
  referencesCheck.toContainEqual({ scopeId, memoryId: MemoryExample.Target, revision: 1 });
  const next = await setup.call(headers, call, route);
  assert.equal(next.status, 403);
  assert.equal(await setup.nats.store.head(`scope-${scopeId}`), saved.sequence);
  await checkSupersededReceipt();
}

it.each([false, true])('saves one agent correction and recovers only its receipt (lost=%s)',
  savedAgentCorrection);

async function revokeCorrectionAtAppend()
{
  const request = await changeRequest(MemoryTool.Correct, false);
  const token = await changeToken(request);
  const before = await setup.nats.store.head(`scope-${scopeId}`);
  const original = setup.nats.store.append.bind(setup.nats.store);
  let intercepted = false;
  async function append(command: Parameters<typeof original>[0])
  {
    const event = eventTypeSchema.parse(command.event);
    if (event.type === DeliveryExample.Corrected) {
      intercepted = true;
      const fields = { resourceType: DeliveryExample.Write, resourceId: scopeId,
        granteeKind: MemoryExample.Assistant, granteeId: 'assistant', revokedBy: ActorId.Alice };
      await setup.append(grantStream(DeliveryExample.Write, scopeId), 'grant.revoked', fields);
    }
    return original(command);
  }
  const appends = vi.spyOn(setup.nats.store, 'append');
  appends.mockImplementation(append);
  try {
    const response = await sendChange(request, token);
    assert.equal(intercepted, true);
    assert.equal(response.statusCode, 403);
    const responseCheck = expect(messageObjectSchema.parse(response.json()));
    responseCheck.toEqual({ status: MemoryExample.Refused });
    assert.equal(await setup.nats.store.head(`scope-${scopeId}`), before);
  } finally {
    appends.mockRestore();
  }
}

it('refuses an agent correction revoked inside the append boundary', revokeCorrectionAtAppend);

/** Check both the saved event count and the change ID reported by the receipt. */
async function checkSingleCorrection(before: number)
{
  const rows = await history(setup.nats.store, `scope-${scopeId}`, 'test');
  const additions = rows.filter(afterOriginal);
  function afterOriginal(row: (typeof rows)[number])
  {
    return row.sequence > before;
  }
  const additionsCheck = expect(additions);
  additionsCheck.toHaveLength(1);
  const afterCleanupReceipt = await correctionStatus();
  const afterCleanupCheck = expect(messageObjectSchema.parse(afterCleanupReceipt.json()));
  afterCleanupCheck.toMatchObject({ outcome: DeliveryExample.Accepted, revision: 2,
    changeId: additions[0]!.event.id });
}

async function racedCorrection(changed: boolean)
{
  memoryClock();
  const first = await changeRequest(MemoryTool.Correct, false);
  const second = structuredClone(first);
  if (changed) {
    second.body.params.arguments.text = 'Changed replacement';
  }
  const firstClaims = await preparedChangeClaims(first);
  const secondClaims = await preparedChangeClaims(second);
  const before = await setup.nats.store.head(`scope-${scopeId}`);
  const firstToken = await setup.tokens.memoryContext(firstClaims, Date.now() + MemoryTime.PassMs);
  const secondToken = await setup.tokens.memoryContext(secondClaims, Date.now() + MemoryTime.PassMs);
  const entered = Promise.withResolvers<void>();
  const saved = Promise.withResolvers<void>();
  const originalHistory = commandHistory.commandHistory;
  let initialReads = 0;
  async function readCommand(...args: Parameters<typeof originalHistory>)
  {
    const state = await originalHistory(...args);
    if (args[1].principalKind !== DeliveryExample.Agent || initialReads >= 2) {
      return state;
    }
    initialReads += 1;
    assert.equal(state.original, undefined);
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
  const commandHistorySpy = vi.spyOn(commandHistory, 'commandHistory');
  commandHistorySpy.mockImplementation(readCommand);
  const originalCorrect = correctionCommands.correct;
  let calls = 0;
  async function correct(...args: Parameters<typeof originalCorrect>)
  {
    calls += 1;
    try {
      return await originalCorrect(...args);
    } finally {
      saved.resolve();
    }
  }
  const correctSpy = vi.spyOn(correctionCommands, 'correct');
  correctSpy.mockImplementation(correct);
  const firstResult = sendChange(first, firstToken);
  const secondResult = sendChange(second, secondToken);
  function endedBeforeBothEntered(): never
  {
    throw new Error('A correction finished before both requests entered the command');
  }
  const firstFinished = firstResult.then(endedBeforeBothEntered);
  const secondFinished = secondResult.then(endedBeforeBothEntered);
  let results: Awaited<ReturnType<typeof sendChange>>[];
  try {
    await Promise.race([entered.promise, firstFinished, secondFinished]);
    results = await Promise.all([firstResult, secondResult]);
  } finally {
    entered.resolve();
    saved.resolve();
    await Promise.all([firstResult, secondResult]);
  }
  assert.equal(calls, 2);
  assert.equal(initialReads, 2);
  const statuses = results.map(responseStatus);
  const statusesCheck = expect(statuses);
  statusesCheck.toContain(200);
  if (changed) {
    statusesCheck.toContain(403);
  }
  await checkSingleCorrection(before);
}

it.each([false, true])('saves one correction when command attempts race (changed=%s)', racedCorrection);

async function invalidCorrection(change: typeof invalidCorrections[number])
{
  await invalidChange(change);
}

it.each(invalidCorrections)('refuses an agent correction with %s', invalidCorrection);

async function removedDuringCorrectionStaging()
{
  const request = await changeRequest(MemoryTool.Correct, false);
  const before = await setup.nats.store.head(`scope-${scopeId}`);
  const token = await changeToken(request);
  const originalRead = setup.nats.store.readStream.bind(setup.nats.store);
  const originalCipher = crypto.createCipheriv;
  let staged = false;
  let removed = false;
  let unavailable = false;
  let stagedAccessChecks = 0;
  function createCipher(...args: Parameters<typeof originalCipher>)
  {
    const cipher = originalCipher(...args);
    staged = true;
    return cipher;
  }
  async function* readStream(...args: Parameters<typeof originalRead>)
  {
    if (staged && args[0] === DeliveryExample.Catalogue) {
      stagedAccessChecks += 1;
    }
    if (staged && !removed && args[0] === DeliveryExample.Catalogue) {
      removed = true;
      await setup.append(MemoryStream.Member, 'member.removed', {
        memberId: ActorId.Alice, removedBy: 'owner' });
    }
    if (removed && args[0] === MemoryStream.Assistant) {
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
    const correctionsCheck = expect(corrections);
    correctionsCheck.toHaveBeenCalledTimes(1);
    const refused = expect(corrections.mock.results[0]!.value);
    await refused.rejects.toBeInstanceOf(MemberAccessRefused);
    assert.equal(stagedAccessChecks, 1);
    assert.equal(removed, true);
    assert.equal(unavailable, true);
    assert.equal(response.statusCode, 403);
    const responseCheck = expect(messageObjectSchema.parse(response.json()));
    responseCheck.toEqual({ status: MemoryExample.Refused });
    assert.equal(await setup.nats.store.head(`scope-${scopeId}`), before);
  } finally {
    corrections.mockRestore();
    reads.mockRestore();
    cipher.mockRestore();
  }
}

it('keeps a staged correction refused after member removal and a later dependency error',
  removedDuringCorrectionStaging);

async function correctionExpiresAtAppend()
{
  const request = await changeRequest(MemoryTool.Correct, false);
  const rows = await history(setup.nats.store, `scope-${scopeId}`, 'test');
  const fields = z.object({ memoryId: z.string(), expiresAt: z.nullable(z.string()) });
  let expires = 0;
  for (const row of rows) {
    const fact = fields.parse(row.event.data);
    if (fact.memoryId === MemoryExample.Target) {
      expires = Date.parse(fact.expiresAt!);
    }
  }
  const expiresCheck = expect(expires);
  expiresCheck.toBeGreaterThan(Date.now());
  const before = await setup.nats.store.head(`scope-${scopeId}`);
  const token = await changeToken(request);
  const original = setup.nats.store.append.bind(setup.nats.store);
  const clock = vi.spyOn(Date, 'now');
  async function append(command: Parameters<typeof original>[0])
  {
    const event = eventTypeSchema.parse(command.event);
    if (event.type === DeliveryExample.Corrected) {
      clock.mockReturnValue(expires);
    }
    return original(command);
  }
  const appends = vi.spyOn(setup.nats.store, 'append');
  appends.mockImplementation(append);
  try {
    const response = await sendChange(request, token);
    assert.equal(response.statusCode, 403, response.body);
    assert.equal(await setup.nats.store.head(`scope-${scopeId}`), before);
  } finally {
    appends.mockRestore();
    clock.mockRestore();
  }
}

it('refuses a correction whose loaded target expires inside append',
  { meta: { correctionExpiry: true } }, correctionExpiresAtAppend);

async function changedPendingCorrection()
{
  const request = await changeRequest(MemoryTool.Correct, false);
  const before = await setup.nats.store.head(`scope-${scopeId}`);
  const appends = vi.spyOn(setup.nats.store, 'append');
  appends.mockResolvedValueOnce({ status: DeliveryExample.Unavailable, cause: new Error('Reply lost') });
  try {
    const first = await sendChange(request);
    const firstCheck = expect(messageObjectSchema.parse(first.json()));
    firstCheck.toMatchObject({ result: { structuredContent: { outcome: DeliveryExample.Unconfirmed } } });
    request.body.params.arguments.text = 'Changed replacement';
    const changed = await sendChange(request);
    assert.equal(changed.statusCode, 403, changed.body);
    assert.equal(appends.mock.calls.length, 1);
    const latestReceipt = await correctionStatus();
    const receiptCheck = expect(messageObjectSchema.parse(latestReceipt.json()));
    receiptCheck.toEqual({ outcome: DeliveryExample.Unconfirmed });
    assert.equal(await setup.nats.store.head(`scope-${scopeId}`), before);
  } finally {
    appends.mockRestore();
  }
}

it('refuses changed input while an agent correction remains unknown', changedPendingCorrection);

async function correctionInvalidatesDependency()
{
  const request = await changeRequest(MemoryTool.Correct, false);
  const before = await setup.nats.store.head(`scope-${scopeId}`);
  const response = await sendChange(request);
  assert.equal(response.statusCode, 403, response.body);
  assert.equal(await setup.nats.store.head(`scope-${scopeId}`), before);
}

it('refuses a correction that would invalidate another loaded dependency',
  { meta: { correctionDependency: true } }, correctionInvalidatesDependency);

/** Check which events may prevent the last step of a change. */
const interveningActivity = [ContextExample.Loaded, MemoryExample.Closed, DeliveryExample.Unrelated] as const;

async function correctionPublicationActivity(change: typeof interveningActivity[number])
{
  await publicationActivity(change);
}

it.each(interveningActivity)(
  'checks %s conversation activity before publishing a correction', correctionPublicationActivity);

async function closedBeforePublicationWithUnavailableMembership(operation: ChangeOperation)
{
  const request = await changeRequest(operation, false);
  const eventType = operation === MemoryTool.Correct ? DeliveryExample.Corrected : DeliveryExample.Forgotten;
  const token = await changeToken(request);
  const before = await setup.nats.store.head(`scope-${scopeId}`);
  const originalAppend = setup.nats.store.append.bind(setup.nats.store);
  const originalRead = setup.nats.store.readStream.bind(setup.nats.store);
  let publishing = false;
  let closureSeen = false;
  async function append(command: Parameters<typeof originalAppend>[0])
  {
    const event = eventTypeSchema.parse(command.event);
    if (event.type === eventType) {
      await setup.append('participation-conversation', MemoryExample.ConversationClosed, {
        conversationId: 'conversation', closedBy: ActorId.Alice });
      publishing = true;
    }
    return originalAppend(command);
  }
  async function* readStream(...args: Parameters<typeof originalRead>)
  {
    if (closureSeen && args[0] === MemoryStream.Member) {
      throw new Error('Membership store unavailable');
    }
    for await (const row of originalRead(...args)) {
      if (publishing && row.event.type === MemoryExample.ConversationClosed) {
        closureSeen = true;
      }
      yield row;
    }
  }
  const appends = vi.spyOn(setup.nats.store, 'append');
  appends.mockImplementation(append);
  const reads = vi.spyOn(setup.nats.store, 'readStream');
  reads.mockImplementation(readStream);
  // Keep the signed deadline valid while testing the saved closure refusal.
  vi.useFakeTimers({ toFake: ['Date', 'performance'] });
  try {
    const response = await sendChange(request, token);
    assert.equal(closureSeen, true);
    assert.equal(await setup.nats.store.head(`scope-${scopeId}`), before);
    assert.equal(response.statusCode, 403, response.body);
    const responseCheck = expect(messageObjectSchema.parse(response.json()));
    responseCheck.toEqual({ status: MemoryExample.Refused });
  } finally {
    vi.useRealTimers();
    reads.mockRestore();
    appends.mockRestore();
  }
}

it.each([MemoryTool.Correct, MemoryTool.Forget] as const)(
  'keeps %s refused after closure when a later membership read is unavailable',
  closedBeforePublicationWithUnavailableMembership);

async function removedBeforeCorrectionPublication(throws: boolean)
{
  await removedBeforePublication(throws);
}

it.each([false, true])(
  'keeps saved removal ahead of publication dependency errors (throws=%s)',
  removedBeforeCorrectionPublication);

async function forgetPublicationActivity(change: typeof interveningActivity[number])
{
  await publicationActivity(change, MemoryTool.Forget);
}

it.each(interveningActivity)(
  'checks %s conversation activity before publishing a Forget', forgetPublicationActivity);

async function removedBeforeForgetPublication(throws: boolean)
{
  await removedBeforePublication(throws, MemoryTool.Forget);
}

it.each([false, true])('keeps Forget refused after saved removal (throws=%s)',
  removedBeforeForgetPublication);

async function recordCleanup(changeId: string,
  outcome: typeof DeliveryExample.Unavailable | typeof WorkStatus.Completed)
{
  const id = crypto.randomUUID();
  const data = { schemaVersion: 1, scopeId, scopeKind: MemoryScope.Person, ownerId: ActorId.Alice,
    changeId, outcome,
    ...(outcome === DeliveryExample.Unavailable ? { failureCode: MemoryExample.CleanupExhausted } : {}) };
  const event = memoryCleanupRecordedEventSchema.parse({ id, commandId: id,
    silo: 'test', subject: `scope-${scopeId}`, type: DeliveryExample.Cleaned,
    source: 'opencrane-worker', time: new Date().toISOString(),
    principal: { kind: ContextExample.Server, id: 'opencrane-worker' }, correlation: {}, data });
  await setup.nats.seed([event]);
  return event;
}

/** Verify a receipt read and a complete replay neither reveal the forgotten fact nor write data. */
async function checkForgetReplay(scope: Pick<MemoryIdentity, 'scopeId' | 'scopeKind' | 'ownerId'>,
  files: string[])
{
  const { readAgentChange } = await import('@opencrane/memory-changes/forget');
  const decrypts = vi.spyOn(crypto, 'createDecipheriv');
  const writes = vi.spyOn(setup.nats.store, 'append');
  await readAgentChange(correctionOptions(), ActorId.Alice, scope, 'change');
  const decryptsCheck = expect(decrypts);
  decryptsCheck.not.toHaveBeenCalled();
  const writesCheck = expect(writes);
  writesCheck.not.toHaveBeenCalled();
  decrypts.mockRestore();
  writes.mockRestore();
  const readdirSyncCheck = expect(readdirSync(memoryFixtureDirectory(setup)));
  readdirSyncCheck.toEqual(files);
  const { detailFact } = await import('@opencrane/memory-history');
  function replayDecrypt(identity: MemoryIdentity, value: EncryptedFact)
  {
    const responseCheck = expect([MemoryExample.Target, MemoryExample.Pinned]);
    responseCheck.not.toContain(identity.memoryId);
    return keys.decrypt(identity, value);
  }
  const replayProjection = memoryProjection({ decrypt: replayDecrypt });
  const replayWrites = vi.spyOn(setup.nats.store, 'append');
  await setup.runner.rebuild(replayProjection);
  const replayWritesCheck = expect(replayWrites);
  replayWritesCheck.not.toHaveBeenCalled();
  replayWrites.mockRestore();
  const replayFilesCheck = expect(readdirSync(memoryFixtureDirectory(setup)));
  replayFilesCheck.toEqual(files);
  const detailFactCheck = expect(await detailFact(correctionOptions(), ActorId.Alice, scope,
    MemoryExample.Target));
  detailFactCheck.toMatchObject({
    status: DeliveryExample.Unavailable, reason: DeliveryExample.Erased });
}

/** Check when the fact becomes hidden and when cleanup can report a completion time. */
async function checkForgetCleanup(changeId: string)
{
  const { memoryChanges } = await import('@opencrane/memory-changes/watch-revisions');
  const chat = await readChatFacts(setup.nats.store, 'test', 'conversation', 'turn');
  const detect = memoryChanges(correctionOptions());
  await detect(chat.memoryContext!);
  const invalidated = await readChatFacts(setup.nats.store, 'test', 'conversation', 'turn');
  const memoryContextCheck = expect(invalidated.memoryContext);
  memoryContextCheck.toMatchObject({ status: ContextExample.Invalidated, reason: ContextExample.Changed });
  await recordCleanup(changeId, DeliveryExample.Unavailable);
  const afterChangeReceipt = await correctionStatus();
  const afterChangeCheck = expect(messageObjectSchema.parse(afterChangeReceipt.json()));
  afterChangeCheck.toMatchObject({ hidden: true, cleanupStatus: DeliveryExample.Unavailable });
  const completed = await recordCleanup(changeId, WorkStatus.Completed);
  const afterCleanupReceipt = await correctionStatus();
  const afterCleanupCheck = expect(messageObjectSchema.parse(afterCleanupReceipt.json()));
  afterCleanupCheck.toMatchObject({ hidden: true,
    cleanupStatus: DeliveryExample.Erased, forgottenAt: completed.time });
}

async function savedAgentForget(lostReply: boolean)
{
  const request = await changeRequest(MemoryTool.Forget, false);
  const scope = { scopeId, scopeKind: MemoryScope.Person, ownerId: ActorId.Alice };
  const { remember } = await import('@opencrane/memory-changes/commands');
  await remember(correctionOptions(), ActorId.Alice, scope, { commandId: 'change', text: 'Human fact',
    kind: DeliveryExample.Fact, pinned: false, expiresAt: null, sources: [], dependsOn: [] });
  const initialReceipt = await correctionStatus();
  const initialCheck = expect(messageObjectSchema.parse(initialReceipt.json()));
  initialCheck.toEqual({ outcome: DeliveryExample.Unconfirmed });
  const before = await history(setup.nats.store, `scope-${scopeId}`, 'test');
  const original = setup.nats.store.append.bind(setup.nats.store);
  async function append(command: Parameters<typeof original>[0])
  {
    const result = await original(command);
    const event = eventTypeSchema.parse(command.event);
    if (event.type === DeliveryExample.Forgotten) {
      assert.equal(result.status, 'appended');
      if (lostReply) {
        throw new Error('Lost reply');
      }
    }
    return result;
  }
  const appends = vi.spyOn(setup.nats.store, 'append');
  appends.mockImplementation(append);
  // Hold time still so this case tests receipt recovery after a real accepted append.
  vi.useFakeTimers({ toFake: ['Date', 'performance'] });
  let response: Awaited<ReturnType<typeof setup.call>>;
  try {
    response = await setup.call(request.requestHeaders, request.body, route);
  } finally {
    vi.useRealTimers();
    appends.mockRestore();
  }
  assert.equal(response.status, 200, response.text);
  const received = changeReplySchema.parse(JSON.parse(response.text));
  assert.equal(received.result.structuredContent.outcome,
    lostReply ? DeliveryExample.Unconfirmed : DeliveryExample.Accepted);
  const rows = await history(setup.nats.store, `scope-${scopeId}`, 'test');
  const rowsCheck = expect(rows);
  rowsCheck.toHaveLength(before.length + 1);
  const saved = rows.at(-1)!;
  const eventCheck = expect(saved.event);
  eventCheck.toMatchObject({ type: DeliveryExample.Forgotten,
    principal: { kind: DeliveryExample.Agent, id: ActorId.Alice }, correlation: {
      conversation: 'conversation', turn: 'turn',
        request: requestIdSchema.parse(decodeJwt(capability)['requestId']) },
    data: { memoryId: MemoryExample.Target, revision: 2, expectedRevision: 1 } });
  const files = readdirSync(memoryFixtureDirectory(setup));
  const status = await correctionStatus();
  assert.equal(status.statusCode, 200, status.body);
  const statusCheck = expect(messageObjectSchema.parse(status.json()));
  statusCheck.toMatchObject({ operation: MemoryTool.Forget, outcome: DeliveryExample.Accepted,
    changeId: saved.event.id, hidden: true, cleanupStatus: DeliveryExample.Pending });
  const bodyCheck = expect(status.body);
  bodyCheck.not.toMatch(/canary|ciphertext|keyId|recallProof|forgottenAt/u);
  await setup.runner.run(projection);
  const humanReceipt = await correctionStatus('changes');
  const humanCheck = expect(messageObjectSchema.parse(humanReceipt.json()));
  humanCheck.toMatchObject({ outcome: DeliveryExample.Saved, revision: 1 });
  await checkForgetReplay(scope, files);
  const next = await setup.call(headers, call, route);
  assert.equal(next.status, 403);
  const retry = await setup.call(request.requestHeaders, request.body, route);
  assert.equal(retry.status, 403);
  assert.equal(await setup.nats.store.head(`scope-${scopeId}`), saved.sequence);
  await checkForgetCleanup(saved.event.id);
}

it.each([false, true])('saves one agent Forget and recovers without resending (lost=%s)',
  { meta: { correctionDependency: true } }, savedAgentForget);

async function forgetPolicy(value: typeof ToolMode.Ask | typeof ToolMode.Block)
{
  await changePolicy(value, MemoryTool.Forget);
}

it.each([ToolMode.Ask, ToolMode.Block] as const)('checks Forget policy independently of recall: %s',
  forgetPolicy);

async function invalidForget(change: typeof invalidForgetClaims[number])
{
  await invalidChange(change, MemoryTool.Forget);
}

it.each(invalidForgetClaims)('refuses an agent Forget with %s', invalidForget);

async function forgetWithoutKeys()
{
  const request = await changeRequest(MemoryTool.Forget, false);
  const rows = await history(setup.nats.store, `scope-${scopeId}`, 'test');
  for (const row of rows) {
    const key = z.object({ memoryId: z.string(), keyId: z.string() });
    const data = key.parse(row.event.data);
    if (data.memoryId === MemoryExample.Target) {
      rmSync(`${memoryFixtureDirectory(setup)}/${data.keyId.slice(4)}`);
    }
  }
  const response = await setup.call(request.requestHeaders, request.body, route);
  assert.equal(response.status, 200, response.text);
  const latestReceipt = await correctionStatus();
  const receiptCheck = expect(messageObjectSchema.parse(latestReceipt.json()));
  receiptCheck.toMatchObject({ operation: MemoryTool.Forget, hidden: true,
    cleanupStatus: DeliveryExample.Pending });
}

it('accepts metadata-proved Forget without the target key', forgetWithoutKeys);

async function racedForget(other: typeof MemoryTool.Forget | typeof MemoryTool.Correct)
{
  const first = await changeRequest(MemoryTool.Forget, false);
  const second = structuredClone(first);
  if (other === MemoryTool.Correct) {
    second.body.params.name = MemoryTool.Correct;
    second.requestHeaders['mcp-name'] = MemoryTool.Correct;
    Object.assign(second.body.params.arguments, { text: 'Replacement private canary',
      kind: DeliveryExample.Fact, pinned: false, expiresAt: null,
      dependsOn: [{ scopeId, memoryId: MemoryExample.Pinned, revision: 1 }] });
  }
  const firstClaims = await preparedChangeClaims(first);
  const secondClaims = await preparedChangeClaims(second);
  const before = await history(setup.nats.store, `scope-${scopeId}`, 'test');
  // Hold time still to test lock ordering. Separate cases check signed expiry.
  vi.useFakeTimers({ toFake: ['Date', 'performance'] });
  let results: Awaited<ReturnType<typeof sendChange>>[];
  try {
    const firstToken = await setup.tokens.memoryContext(firstClaims, Date.now() + MemoryTime.PassMs);
    const secondToken = await setup.tokens.memoryContext(secondClaims, Date.now() + MemoryTime.PassMs);
    results = await Promise.all([sendChange(first, firstToken), sendChange(second, secondToken)]);
  } finally {
    vi.useRealTimers();
  }
  const statuses = results.map(responseStatus);
  const statusesCheck = expect(statuses);
  statusesCheck.toContain(200);
  const after = await history(setup.nats.store, `scope-${scopeId}`, 'test');
  const afterCheck = expect(after);
  afterCheck.toHaveLength(before.length + 1);
  const latestReceipt = await correctionStatus();
  const receiptCheck = expect(messageObjectSchema.parse(latestReceipt.json()));
  receiptCheck.toMatchObject({ outcome: DeliveryExample.Accepted, revision: 2,
    changeId: after.at(-1)!.event.id });
}

it.each([MemoryTool.Forget, MemoryTool.Correct] as const)('saves one change when Forget races %s',
  racedForget);

async function forgetWithoutLoadedEvidence()
{
  const request = await changeRequest(MemoryTool.Forget, false, 1, false);
  const before = await setup.nats.store.head(`scope-${scopeId}`);
  await refusedChange(request);
  assert.equal(await setup.nats.store.head(`scope-${scopeId}`), before);
}

it('refuses Forget with a target proof but no loaded evidence', forgetWithoutLoadedEvidence);
