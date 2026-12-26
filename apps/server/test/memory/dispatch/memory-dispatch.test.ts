/** @file Exercise permission, replay and concurrency at the Memory backend. */

import assert from 'node:assert/strict';
import { expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { dirname } from 'node:path';
import { decodeJwt } from 'jose';
import { z } from 'zod';

import { readToolPolicy } from '@opencrane/tools-review/choices';
import { testAuthConfig } from '@opencrane/auth/testing/fixtures';

import { buildServer } from '../../../src/server.ts';
import { ActorId } from '../../conversations/examples.ts';
import { DeliveryExample } from '../delivery/examples.ts';
import {
  MemoryTool, ToolMode, MemoryExample, MemoryServer, MemoryEvent,
} from '../mcp/examples.ts';
import { DispatchExample } from '../../support/memory/dispatch/examples.ts';
import {
  setup, app, capability, backendRequests, scopeId, route, recallTool, rememberTool,
  memoryCatalogue, call, headers, memberId, govern, renewCredentials, useMemoryDispatch,
  resetRequestCounts, memoryBinding, signedRecall, recallCall, memoryPass,
  dispatchMemory,
} from '../../support/memory/dispatch/installation.ts';

useMemoryDispatch();

const dispatchChanges = [ToolMode.Block, DispatchExample.Hold, DispatchExample.Generation,
  DispatchExample.Catalogue] as const;

/** Change the policy or backend after authorisation and check that dispatch stops. */
async function refusesChangedMemory(change: typeof dispatchChanges[number], operation: string)
{
  let body = call;
  if (operation === MemoryTool.Remember) {
    const argumentsValue = { scopeId, commandId: `dispatch-${change}`, text: 'Fact',
      kind: DeliveryExample.Fact, pinned: false, expiresAt: null, sources: [], dependsOn: [],
        recallProof: 'proof' };
    body = { ...call, params: { ...call.params, name: MemoryTool.Remember, arguments: argumentsValue } };
  }
  const permit = await memoryPass(body, operation);
  const configured = setup.options.mcpRoutes.at(-1)!;
  const generation = configured.generation;
  const append = setup.nats.store.append.bind(setup.nats.store);
  let changed = false;

  /** Save the competing change just before the first dispatch event. */
  async function changeBeforeAdmission(command: Parameters<typeof append>[0])
  {
    const eventType = z.object({ type: z.string() });
    const event = eventType.parse(command.event);
    if (event.type === MemoryEvent.Admitted && !changed) {
      changed = true;
      if (change === DispatchExample.Generation) {
        configured.generation = DeliveryExample.Replacement;
      } else if (change === ToolMode.Block) {
        const tool = operation === MemoryTool.Recall ? recallTool : rememberTool;
        const policy = { serverId: DeliveryExample.Server, connectionId: 'server', toolName: operation,
          toolRevision: tool.revision, mode: ToolMode.Block, setBy: ActorId.Alice };
        await setup.append(DeliveryExample.Catalogue, MemoryEvent.ModeSet, policy);
      } else if (change === DispatchExample.Catalogue) {
        const changedCatalogue = { serverId: DeliveryExample.Server,
          previousSchemaDigest: memoryCatalogue.schemaDigest, newSchemaDigest: 'b'.repeat(64) };
        await setup.append(DeliveryExample.Catalogue, 'mcp.tools_changed', changedCatalogue);
      } else {
        const outcome = DispatchExample.Failed;
        const checked = new Date();
        const checkedAt = checked.toISOString();
        const check = { serverId: DeliveryExample.Server, outcome, checkedAt,
          reason: DispatchExample.DiscoveryTimeout };
        await setup.append(DeliveryExample.Catalogue, 'mcp.catalogue_checked', check);
      }
    }
    return append(command);
  }
  const delayed = vi.spyOn(setup.nats.store, 'append');
  delayed.mockImplementation(changeBeforeAdmission);
  resetRequestCounts();
  try {
    const response = await dispatchMemory(permit, body);
    assert.equal(changed, true);
    assert.equal(response.status, 403);
    assert.equal(capability, '');
    assert.equal(backendRequests, 0);
    if (change === DispatchExample.Hold) {
      const policy = await readToolPolicy(setup.nats.store, MemoryExample.Silo, DeliveryExample.Server);
      assert.equal(policy.expiresAt, null);
    }
  } finally {
    delayed.mockRestore();
    if (generation === undefined) {
      delete configured.generation;
    } else {
      configured.generation = generation;
    }
    await govern(setup);
    if (change === DispatchExample.Catalogue) {
      const held = await readToolPolicy(setup.nats.store, MemoryExample.Silo, DeliveryExample.Server);
      assert.equal(held.published, false);
    }
  }
}

/** Exercise the dispatch check for a read. */
async function refusesChangedRecall(change: typeof dispatchChanges[number])
{
  await refusesChangedMemory(change, MemoryTool.Recall);
}

/** Exercise the dispatch check for a write. */
async function refusesChangedRemember(change: typeof dispatchChanges[number])
{
  await refusesChangedMemory(change, MemoryTool.Remember);
}
it.each(dispatchChanges)('stops recall before the backend after a saved %s', refusesChangedRecall);
it.each(dispatchChanges)('stops remember before the backend after a saved %s', refusesChangedRemember);

/** Keep an authorised request from reaching Memory twice. */
async function refusesMemoryReplay()
{
  const permit = await memoryPass(call, MemoryTool.Recall);
  const first = await dispatchMemory(permit, call);
  assert.equal(first.status, 200, await first.text());
  const captured = capability;
  const hash = createHash('sha256');
  hash.update(permit);
  const policy = await readToolPolicy(setup.nats.store, MemoryExample.Silo, DeliveryExample.Server);
  const expectedDispatch = { permitDigest: hash.digest('hex'),
    backendGeneration: MemoryServer.Generation, schemaDigest: memoryCatalogue.schemaDigest,
    policyRevision: policy.policyRevision };
  const expectedContext = { dispatch: expectedDispatch };
  const decodeJwtCheck = expect(decodeJwt(captured));
  decodeJwtCheck.toMatchObject(expectedContext);
  const second = await dispatchMemory(permit, call);
  assert.equal(second.status, 403);
  const requestHeaders = { ...headers, 'x-memory-context': captured };
  const request = { method: 'POST' as const, url: route, headers: requestHeaders, payload: call };
  const replay = await app.inject(request);
  assert.equal(replay.statusCode, 403);
}
it('consumes the memory pass and captured backend context once', refusesMemoryReplay);

/** Reject an already used context even at the original backend. */
async function refusesCapturedMemoryContext()
{
  const first = await setup.call(headers, call, route);
  assert.equal(first.status, 200, first.text);
  const requestHeaders = { ...headers, 'x-memory-context': capability };
  const request = { method: 'POST' as const, url: route, headers: requestHeaders, payload: call };
  const replay = await app.inject(request);
  assert.equal(replay.statusCode, 403);
}
it('refuses direct replay of the signed memory context', refusesCapturedMemoryContext);

const backendChanges = [DispatchExample.Generation, DispatchExample.Catalogue, 'policy'] as const;

/** Reject a context after its server, schema or policy changes. */
async function refusesChangedBackendContext(change: typeof backendChanges[number])
{
  const dispatch = await memoryBinding(setup);
  if (change === DispatchExample.Generation) {
    dispatch.backendGeneration = DeliveryExample.Replacement;
  } else if (change === DispatchExample.Catalogue) {
    dispatch.schemaDigest = 'b'.repeat(64);
  } else {
    dispatch.policyRevision += 1;
  }
  const token = await signedRecall(setup, { dispatch });
  const requestHeaders = { ...headers, 'x-memory-context': token };
  const request = { method: 'POST' as const, url: route, headers: requestHeaders, payload: call };
  const response = await app.inject(request);
  assert.equal(response.statusCode, 403);
}
it.each(backendChanges)('checks the signed %s binding at the memory backend',
  refusesChangedBackendContext);

/** Keep used contexts spent after the server restarts. */
async function refusesReplayAfterRestart()
{
  const first = await setup.call(headers, call, route);
  assert.equal(first.status, 200, first.text);
  const captured = capability;
  const memory = { silo: MemoryExample.Silo, store: setup.nats.store, db: setup.db,
    binding: setup.binding, feed: { memberId }, identity: setup.identity,
    dispatchGeneration: MemoryServer.Generation, keyDirectory: dirname(setup.options.configFile) };
  const restarted = buildServer(testAuthConfig(), { memory });
  try {
    const requestHeaders = { ...headers, 'x-memory-context': captured };
    const request = { method: 'POST' as const, url: route, headers: requestHeaders, payload: call };
    const response = await restarted.inject(request);
    assert.equal(response.statusCode, 403);
    const nextCall = recallCall('after-restart');
    const fresh = await signedRecall(setup, {}, nextCall, restarted);
    const freshHeaders = { ...headers, 'x-memory-context': fresh };
    const freshRequest = { ...request, headers: freshHeaders, payload: nextCall };
    const allowed = await restarted.inject(freshRequest);
    assert.equal(allowed.statusCode, 200, allowed.body);
  } finally {
    await restarted.close();
  }
}
it('refuses a captured memory context after the backend restarts', refusesReplayAfterRestart);

/** Deliver a context to one concurrent caller only. */
async function consumesConcurrentContextOnce()
{
  const token = await signedRecall(setup);
  const requestHeaders = { ...headers, 'x-memory-context': token };
  const request = { method: 'POST' as const, url: route, headers: requestHeaders, payload: call };
  const responses = await Promise.all([app.inject(request), app.inject(request)]);

  /** Compare the two response codes regardless of completion order. */
  function status(response: (typeof responses)[number])
  {
    return response.statusCode;
  }
  const statuses = responses.map(status);
  statuses.sort();
  const statusesCheck = expect(statuses);
  statusesCheck.toEqual([200, 403]);
}
it('consumes concurrent copies of one signed context only once', consumesConcurrentContextOnce);

/** Let independent calls compete without overwriting their evidence. */
async function allowsConcurrentMemory()
{
  const secondCall = recallCall('concurrent-second');
  const passes = await Promise.all([memoryPass(call, MemoryTool.Recall), memoryPass(secondCall,
    MemoryTool.Recall)]);
  const first = passes[0];
  const second = passes[1];
  const append = setup.nats.store.append.bind(setup.nats.store);
  const bothReady = Promise.withResolvers<void>();
  let admissions = 0;

  /** Wait for both calls before admitting either one. */
  async function overlap(command: Parameters<typeof append>[0])
  {
    const eventType = z.object({ type: z.string() });
    const event = eventType.parse(command.event);
    if (event.type === MemoryEvent.Admitted) {
      admissions += 1;
      if (admissions === 2) {
        bothReady.resolve();
      }
      await bothReady.promise;
    }
    return append(command);
  }
  const delayed = vi.spyOn(setup.nats.store, 'append');
  delayed.mockImplementation(overlap);
  const before = backendRequests;
  try {
    const replies = await Promise.all([dispatchMemory(first, call), dispatchMemory(second, secondCall)]);
    const statuses: number[] = [];
    for (const reply of replies) {
      statuses.push(reply.status);
    }
    const statusesCheck = expect(statuses);
    statusesCheck.toContain(200);
    assert.equal(statuses.every(allowedOrConflict), true);
    assert.equal(admissions, 3);
    assert.equal(backendRequests, before + 2);
  } finally {
    bothReady.resolve();
    delayed.mockRestore();
  }
}

/** Accept a completed call or a refusal to use stale evidence. */
function allowedOrConflict(status: number)
{
  return status === 200 || status === 403;
}
it('serialises evidence for concurrent memory calls on the same tool', allowsConcurrentMemory);

/** Preserve a spending stop across credential renewal. */
async function refusesStoppedMemory()
{
  const permit = await memoryPass(call, MemoryTool.Recall);
  const before = backendRequests;
  const admissions = setup.actor.state.dispatches.length;
  const limit = { scope: DispatchExample.PayingGroup, scopeId: MemoryExample.PersonalPayer,
    ceilingCents: 0, setBy: ActorId.Alice };
  await setup.actor.configure(limit);
  const response = await dispatchMemory(permit, call);
  assert.equal(response.status, 403, await response.text());
  assert.equal(backendRequests, before);
  const admissionCount = expect(admissions);
  admissionCount.toBeGreaterThan(0);
  assert.equal(setup.actor.state.dispatches.length, admissions);
  const reservationsCheck = expect(setup.actor.state.reservations);
  reservationsCheck.toEqual([]);
  await setup.actor.configure({ ...limit, ceilingCents: 20000 });
  await renewCredentials();
  const renewed = await setup.call(headers, call, route);
  assert.notEqual(renewed.status, 200, renewed.text);
  assert.equal(backendRequests, before);
}
it('stops memory before the shared gate and keeps the renewed turn stopped', refusesStoppedMemory);
