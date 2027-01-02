/** @file Refuse altered identities and stale grants before any facts reach the caller. */

// Install the test gateway hooks before loading the Node modules observed by spies.
import {
  app,
  call,
  capability,
  clearCapability,
  headers,
  memberId,
  metadata,
  mode,
  projection,
  publishMemory,
  renewGatewayCredentials,
  route,
  scopeId,
  setup,
} from '../../../support/memory/mcp/fixture.ts';
import assert from 'node:assert/strict';
import { setTimeout as pause } from 'node:timers/promises';
import { decodeJwt } from 'jose';
import { expect, it, vi } from 'vitest';
import { testAuthConfig } from '@opencrane/auth-fixture';
import { grantStream } from '@opencrane/authz/members';
import { readChatFacts } from '@opencrane/conversations-history-summary';
import { envelope } from '@opencrane/event-store/model-event';
import { startTestDecision } from '@opencrane/models-requests-fixture/decision';
import { memoryScopeId } from '@opencrane/projections-memory-key-custody';
import { buildServer } from '../../../../src/server.ts';
import {
  AccessCase,
  ActorId,
  Execution,
  GrantResource,
  SharedEvent,
  WorkStatus,
} from '../../../conversations/examples.ts';
import { checkInvoiceRecall } from '../../../support/memory/facts/memory-search.ts';
import { tokenTimeSchema } from '../../../support/memory/mcp/contracts.ts';
import type { ChangedClaims } from '../../../support/memory/mcp/requests/change.types.ts';
import {
  assertRecallFinalRefused,
  assertRecallPreparationRefused,
  grantMemory,
  preparationToken,
  recallClaims,
  signedRecall,
} from '../../../support/memory/mcp/requests/recall.ts';
import { DeliveryExample } from '../../delivery/examples.ts';
import { ordinaryMemberExample } from '../../examples.ts';
import {
  MemoryEvent,
  MemoryExample,
  MemoryScope,
  MemoryStream,
  MemoryTime,
  MemoryTool,
  ToolMode,
} from '../examples.ts';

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
    const chat = await readChatFacts(setup.nats.store, MemoryExample.Silo, MemoryExample.Conversation,
      MemoryExample.Turn);
    assert.equal(chat.memoryContext?.recallBytes, replyBytes);
    const claims = decodeJwt(capability);
    const claimsCheck = expect(claims);
    claimsCheck.toMatchObject({ silo: MemoryExample.Silo, requester: ActorId.Alice,
      assistant: MemoryExample.Assistant,
      computer: MemoryExample.Computer, generation: 1, conversation: MemoryExample.Conversation,
        turn: MemoryExample.Turn,
      thread: DeliveryExample.Thread, operation: MemoryTool.Recall, scopes: [scopeId],
        contentAccess: MemoryExample.Private });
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
        scopeId: memoryScopeId(MemoryExample.Silo, MemoryScope.Person, ActorId.Bob), query: '' } } },
      { ...call, params: { ...call.params, arguments: {
        scopeId: memoryScopeId(MemoryExample.Silo, MemoryScope.Notes, MemoryExample.Assistant),
          query: '' } } },
      { ...call, params: { ...call.params, arguments: {
        scopeId: memoryScopeId(MemoryExample.Silo, MemoryScope.Group, AccessCase.Sales), query: '' } } },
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
  const revoked = envelope(MemoryExample.Silo, grantStream(DeliveryExample.Read, scopeId),
    MemoryEvent.GrantRevoked, fields);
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
    const fields = { assistantId: MemoryExample.Assistant, computerId: MemoryExample.Computer,
      conversationId: MemoryExample.Conversation, turnId: 'forged', threadId: 'forged-thread',
      requesterId: ActorId.Alice, task: MemoryExample.ChatTurn, payingGroupId: MemoryExample.PersonalPayer,
      executionMode: Execution.Restricted };
    const start = envelope(MemoryExample.Silo, MemoryStream.Computer, 'computer.turn_started', fields);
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
      { assistantId: MemoryExample.Assistant, computerId: MemoryExample.Computer, generation: 1,
        tokenId: 'token:initial' });
    try {
      await assertRecallPreparationRefused(setup, app);
    } finally {
      await setup.append(MemoryStream.Computer, 'computer.ready',
        { assistantId: MemoryExample.Assistant, computerId: MemoryExample.Computer, generation: 1,
          podUid: 'pod' });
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
  { resourceType: GrantResource.ToolServer, resourceId: DeliveryExample.Server,
    granteeKind: ordinaryMemberExample,
    granteeId: ActorId.Alice },
  { resourceType: GrantResource.ToolServer, resourceId: DeliveryExample.Server,
    granteeKind: MemoryExample.Assistant,
    granteeId: MemoryExample.Assistant },
];
async function refusesRevokedGrant(grant: (typeof revokedGrants)[number])
{
  const token = await signedRecall(setup);
  const subject = grantStream(grant.resourceType, grant.resourceId);
  const revoked = await setup.append(subject, MemoryEvent.GrantRevoked, { ...grant,
    revokedBy: ActorId.Alice });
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
      const memory = { silo: MemoryExample.Silo, store: setup.nats.store, db: setup.db,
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
        revoked = await setup.append(subject, MemoryEvent.GrantRevoked, { resourceType: DeliveryExample.Read,
          resourceId: scopeId, granteeId: ActorId.Alice, revokedBy: ActorId.Alice });
      } else if (change === MemoryExample.Computer) {
        await setup.append(MemoryStream.Computer, 'computer.lost',
          { assistantId: MemoryExample.Assistant, computerId: MemoryExample.Computer });
      } else if (change === uploadedFile) {
        await setup.append(MemoryStream.Conversation, 'file.uploaded', {
          conversationId: MemoryExample.Conversation, fileId: 'file', uploadedBy: ActorId.Alice,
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
      await grantMemory(setup, ordinaryMemberExample, ActorId.Alice);
    }
    if (change === MemoryExample.Computer) {
      await setup.append(MemoryStream.Computer, 'computer.ready',
        { assistantId: MemoryExample.Assistant, computerId: MemoryExample.Computer, generation: 1,
          podUid: 'pod' });
    }
  }
}

it.each(admissionChanges)('rechecks changes during backend admission: %s',
  changesDuringAdmission);

it('rechecks stale grants at the backend and refuses an ended turn upstream', async function stale()
{
  assert.equal((await setup.call(headers, call, route)).status, 200);
  const valid = capability;
  const revoked = await setup.append(grantStream(DeliveryExample.Read, scopeId), MemoryEvent.GrantRevoked, {
    resourceType: DeliveryExample.Read, resourceId: scopeId, granteeKind: MemoryExample.Assistant,
    granteeId: MemoryExample.Assistant, revokedBy: ActorId.Alice });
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
      granteeId: MemoryExample.Assistant, grantedBy: ActorId.Alice });
    await setup.auth.handler.handle(grant, setup.db);
    const restoredMetadata = { ...metadata, callId: 'restored-access' };
    const restored = { ...call, params: { ...call.params, _meta: restoredMetadata } };
    assert.equal((await setup.call(headers, restored, route)).status, 200);
    const active = capability;
    await setup.append(MemoryStream.Computer, 'computer.turn_closed', {
      assistantId: MemoryExample.Assistant, computerId: MemoryExample.Computer,
        conversationId: MemoryExample.Conversation,
      turnId: MemoryExample.Turn, requesterId: ActorId.Alice, task: MemoryExample.ChatTurn,
      payingGroupId: MemoryExample.PersonalPayer, status: WorkStatus.Completed });
    const ended = await app.inject({ method: 'POST', url: route,
      headers: { ...headers, 'x-memory-context': active }, payload: restored });
    assert.equal(ended.statusCode, 403);
    clearCapability();
    assert.equal((await setup.call(headers, call, route)).status, 403);
    assert.equal(capability, '');
  } finally { database.mockRestore(); }
});
