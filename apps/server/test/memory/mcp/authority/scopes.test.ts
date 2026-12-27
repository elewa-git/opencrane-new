/** @file Verify which facts each assistant may recall with live and recorded grants. */

// Install the test gateway hooks before loading the Node modules observed by spies.
import {
  app,
  call,
  closeMemoryServices,
  govern,
  headers,
  memberId,
  metadata,
  restartMemoryGateway,
  route,
  scopeId,
  setup,
} from '../../../support/memory/mcp/fixture.ts';
import assert from 'node:assert/strict';
import { decodeJwt } from 'jose';
import { expect, it, vi } from 'vitest';
import { testAuthConfig } from '@opencrane/auth-fixture';
import { grantStream } from '@opencrane/authz/members';
import type { MemoryIdentity } from '@opencrane/events-memory-records';
import { fixture } from '@opencrane/models-runtime-fixture';
import { memoryScopeId } from '@opencrane/projections-memory-key-custody';
import { buildServer } from '../../../../src/server.ts';
import {
  AccessCase,
  ActorId,
  AssistantKind,
  Execution,
  GrantResource,
  SharedEvent,
} from '../../../conversations/examples.ts';
import { memoryFixtureDirectory } from '../../../support/memory/facts/memory-directory.ts';
import { scopedReplySchema } from '../../../support/memory/mcp/contracts.ts';
import {
  allowScopedRead,
  assertRecallPreparationRefused,
  grantMemory,
  isolatedBackend,
  preparationToken,
  recallClaims,
  scopedRequester,
  seedScopedFacts,
  signedRecall,
} from '../../../support/memory/mcp/requests/recall.ts';
import { DeliveryExample } from '../../delivery/examples.ts';
import { ordinaryMemberExample } from '../../examples.ts';
import {
  MemoryEvent,
  MemoryExample,
  MemoryScope,
  MemoryServer,
  MemoryStream,
  MemoryTime,
  MemoryTool,
} from '../examples.ts';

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
    MemoryEvent.GrantRevoked, revokedFields);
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
    const memory = { silo: MemoryExample.Silo, store: target.nats.store, db: target.db,
      binding: target.binding, feed: { memberId }, identity: target.identity,
      dispatchGeneration: MemoryServer.Generation, keyDirectory: memoryFixtureDirectory(target) };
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
    target.options.mcpRoutes.push({ serverId: DeliveryExample.Server,
      connectionId: MemoryServer.Connection, upstream,
      generation: MemoryServer.Generation, revisionHeader: 'x-opencrane-mcp-revision' });
    await restartMemoryGateway(target);
    await refuseUnboundScopes(target, backend);
    for (const scope of scopes) {
      const selectedId = memoryScopeId(MemoryExample.Silo, scope.scopeKind, scope.ownerId);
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
      const expectedContext = { scopes: [selectedId], contentAccess: MemoryExample.Private };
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
  const fields = { assistantId: MemoryExample.Assistant, changedBy: ActorId.Alice,
    changedFields: ['active'] };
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
    sources: [{ conversationId: MemoryExample.Conversation, messageId: 'plausible' }], dependsOn: [] };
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
  const unboundScopes = [memoryScopeId(MemoryExample.Silo, MemoryScope.Group, 'other'),
    memoryScopeId(MemoryExample.Silo, MemoryScope.Notes, 'other')];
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
    await grantMemory(target, ordinaryMemberExample, ActorId.Alice, false);
    await grantMemory(target, MemoryExample.Assistant, MemoryExample.Assistant, false);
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
      MemoryEvent.GrantRevoked, { resourceType: DeliveryExample.Read, resourceId: scopeId,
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
      await grantMemory(target, ordinaryMemberExample, ActorId.Alice);
      await grantMemory(target, MemoryExample.Assistant, MemoryExample.Assistant);
      backend = await isolatedBackend(target);
      await assertRecallPreparationRefused(target, backend);
      for (const granteeKind of [ordinaryMemberExample, MemoryExample.Assistant]) {
        const granteeId = granteeKind === ordinaryMemberExample ? ActorId.Alice : MemoryExample.Assistant;
        const fields = { resourceType: GrantResource.ToolServer, resourceId: DeliveryExample.Server,
          granteeKind, granteeId, grantedBy: ActorId.Alice };
        const grant = await target.append(grantStream(GrantResource.ToolServer, DeliveryExample.Server),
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
      await grantMemory(target, ordinaryMemberExample, ActorId.Alice);
      await grantMemory(target, MemoryExample.Assistant, MemoryExample.Assistant);
      backend = await isolatedBackend(target);
      await assertRecallPreparationRefused(target, backend);
    } finally {
      await closeMemoryServices(target, backend);
    }
  }, MemoryTime.SetupMs);
