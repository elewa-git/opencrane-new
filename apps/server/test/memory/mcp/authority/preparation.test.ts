/** @file Keep cold reads outside the signed pass and refuse stale or mismatched preparations. */

// Install the test gateway hooks before loading the Node modules observed by spies.
import {
  app,
  call,
  capability,
  headers,
  metadata,
  mode,
  route,
  scopeId,
  setup,
} from '../../../support/memory/mcp/fixture.ts';
import assert from 'node:assert/strict';
import * as crypto from 'node:crypto';
import { setTimeout as pause } from 'node:timers/promises';
import { decodeJwt } from 'jose';
import { expect, it, vi } from 'vitest';
import { grantStream } from '@opencrane/authz/members';
import { history } from '@opencrane/event-store/event-history';
import { memoryScopeId } from '@opencrane/projections-memory-key-custody';
import { messageObjectSchema } from '@opencrane/protocol-json';
import * as memoryPreparation from '../../../../../../libs/models/main/src/memory-prepare-request.ts';
import { ActorId } from '../../../conversations/examples.ts';
import { eventTypeSchema } from '../../../support/memory/mcp/contracts.ts';
import {
  changeRequest,
  changeToken,
  sendChange,
} from '../../../support/memory/mcp/requests/change.ts';
import type {
  ChangeOperation,
  ChangeRequest,
  PreparedOperation,
  PreparedRequest,
} from '../../../support/memory/mcp/requests/change.types.ts';
import {
  memoryBinding,
  preparationToken,
  recallClaims,
  seedScopedFacts,
  signedRecall,
} from '../../../support/memory/mcp/requests/recall.ts';
import { memoryClock } from '../../../support/memory/timing/memory-clock.ts';
import { timeMemoryPath } from '../../../support/memory/timing/memory-path-timing.ts';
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
  ToolMode,
} from '../examples.ts';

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
      await setup.append(grantStream(DeliveryExample.Read, scopeId), MemoryEvent.GrantRevoked, revokedGrant);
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
      await setup.append(grantStream(DeliveryExample.Write, scopeId), MemoryEvent.GrantRevoked, fields);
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
    const notesId = memoryScopeId(MemoryExample.Silo, MemoryScope.Notes, MemoryExample.Assistant);
    const notesCall = { ...call, params: { ...call.params,
      arguments: { scopeId: notesId, query: '' },
      _meta: { ...metadata, callId: 'loaded-notes' } } };
    const loaded = await setup.call(headers, notesCall, route);
    assert.equal(loaded.status, 200, loaded.text);
    const grants = await history(setup.nats.store, grantStream(DeliveryExample.Read, notesId),
      MemoryExample.Silo);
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
