/** @file Keep assistant writes inside the requested private scope with valid dependencies. */

// Install the test gateway hooks before loading the Node modules observed by spies.
import {
  app,
  call,
  closeMemoryServices,
  govern,
  headers,
  keys,
  memberId,
  projection,
  route,
  scopeId,
  setup,
} from '../../../support/memory/mcp/fixture.ts';
import assert from 'node:assert/strict';
import { expect, it, vi } from 'vitest';
import { z } from 'zod';
import { testAuthConfig } from '@opencrane/auth-fixture';
import { grantStream } from '@opencrane/authz/members';
import { parseMemoryRequest } from '@opencrane/tools-mcp-policy';
import { fixture } from '@opencrane/models-runtime-fixture';
import { memoryScopeId } from '@opencrane/projections-memory-key-custody';
import { messageObjectSchema } from '@opencrane/protocol-json';
import { buildServer } from '../../../../src/server.ts';
import { AccessCase, ActorId, Execution, SharedEvent } from '../../../conversations/examples.ts';
import { memoryFixtureDirectory } from '../../../support/memory/facts/memory-directory.ts';
import { memoryBinding, seedScopedFacts } from '../../../support/memory/mcp/requests/recall.ts';
import {
  recallProofSchema,
  recalledRemember,
  rememberHeaders,
} from '../../../support/memory/mcp/requests/remember.ts';
import { DeliveryExample } from '../../delivery/examples.ts';
import { ordinaryMemberExample } from '../../examples.ts';
import { MemoryExample, MemoryScope, MemoryServer, MemoryTime, MemoryTool } from '../examples.ts';

/** Request a real recall proof so a later refusal cannot be explained by missing evidence. */
async function recallSharedFact(target: typeof setup, backend: typeof app, selectedId: string)
{
  const recallArguments = { scopeId: selectedId, query: '' };
  const recallBody = { ...call, params: { ...call.params, arguments: recallArguments } };
  const parsed = parseMemoryRequest(JSON.stringify(recallBody), headers);
  const claims = { silo: MemoryExample.Silo, requester: ActorId.Alice, assistant: MemoryExample.Assistant,
    computer: MemoryExample.Computer, generation: 1, conversation: MemoryExample.Conversation,
      turn: MemoryExample.Turn,
    thread: DeliveryExample.Thread, operation: MemoryTool.Recall, scopes: [selectedId],
      contentAccess: MemoryExample.Private,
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
    const selectedId = memoryScopeId(MemoryExample.Silo, scopeKind, ownerId);
    for (const granteeKind of [ordinaryMemberExample, MemoryExample.Assistant]) {
      const granteeId = granteeKind === ordinaryMemberExample ? ActorId.Alice : MemoryExample.Assistant;
      const fields = { resourceType: DeliveryExample.Write, resourceId: selectedId,
        granteeKind, granteeId, grantedBy: ActorId.Alice };
      const grant = await target.append(grantStream(DeliveryExample.Write, selectedId),
        SharedEvent.GrantGiven, fields);
      await target.auth.handler.handle(grant, target.db);
    }
    const memory = { silo: MemoryExample.Silo, store: target.nats.store, db: target.db,
      binding: target.binding, feed: { memberId }, identity: target.identity,
      dispatchGeneration: MemoryServer.Generation,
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
      refusedCheck.toEqual({ status: MemoryExample.Refused, reason: MemoryExample.PersonalOnly });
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
      assert.equal(denied.error, MemoryExample.PersonalOnly);
      assert.equal(await target.nats.store.head(`scope-${selectedId}`), before);
      const { remember: commandRemember } = await import('@opencrane/memory-changes/commands');
      const agent = { deadline: performance.now() + MemoryTime.PassMs,
        conversation: MemoryExample.Conversation,
        turn: MemoryExample.Turn, requestId: claims.requestId, confirm: confirmAgent,
          checkAccess: confirmAgent };
      const scope = { scopeId: selectedId, scopeKind, ownerId };
      const deniedWrite = expect(commandRemember(memory, ActorId.Alice, scope, argumentsValue, agent));
      await deniedWrite.rejects.toThrow(MemoryExample.PersonalOnly);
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
  const memory = { silo: MemoryExample.Silo, store: setup.nats.store, db: setup.db,
    binding: setup.binding, feed: { memberId }, keyDirectory: memoryFixtureDirectory(setup) };
  const scope = { scopeId: memoryScopeId(MemoryExample.Silo, MemoryScope.Person, ActorId.Bob),
    scopeKind: MemoryScope.Person, ownerId: ActorId.Bob };
  const agent = { deadline: performance.now() + MemoryTime.PassMs, conversation: MemoryExample.Conversation,
    turn: MemoryExample.Turn, requestId: MemoryServer.RequestId, confirm: confirmAgent,
      checkAccess: confirmAgent };
  const append = vi.spyOn(setup.nats.store, 'append');
  try {
    const deniedWrite = expect(commandRemember(memory, ActorId.Alice, scope, body.params.arguments, agent));
    await deniedWrite.rejects.toThrow(MemoryExample.PersonalOnly);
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
  const identity = { silo: MemoryExample.Silo, scopeId, scopeKind: MemoryScope.Person,
    ownerId: ActorId.Alice, memoryId: 'expiring-dependency', revision: 1 };
  keys.provision(identity);
  await setup.append(`scope-${scopeId}`, MemoryExample.Written, {
    schemaVersion: 1, scopeId, scopeKind: MemoryScope.Person, ownerId: ActorId.Alice,
    memoryId: identity.memoryId, revision: 1, kind: DeliveryExample.Fact, pinned: false,
    expiresAt: new Date(expires).toISOString(), sources: [], dependsOn: [],
    ...keys.encrypt(identity, 'Short-lived fact') });
  const { remember: commandRemember } = await import('@opencrane/memory-changes/commands');
  const memory = { silo: MemoryExample.Silo, store: setup.nats.store, db: setup.db,
    binding: setup.binding, feed: { memberId }, keyDirectory: memoryFixtureDirectory(setup) };
  const scope = { scopeId, scopeKind: MemoryScope.Person, ownerId: ActorId.Alice };
  const dependency = { scopeId, memoryId: identity.memoryId, revision: 1 };
  const input = { ...body.params.arguments, dependsOn: [dependency] };
  const agent = { deadline: performance.now() + MemoryTime.PassMs, conversation: MemoryExample.Conversation,
    turn: MemoryExample.Turn, requestId: MemoryServer.RequestId, confirm: confirmAgent,
      checkAccess: confirmAgent };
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
