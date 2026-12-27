import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { grantStream, memberAuthorisation } from '@opencrane/authz/members';
import { rebuildMembers } from '@opencrane/authz/rebuild';
import { createEventStore } from '@opencrane/event-store/jetstream';
import { grantGivenDataSchema } from '@opencrane/events-grants';
import { installMemoryPolicy } from '@opencrane/tools-catalogue-memory';
import { modelGrantHandler } from '@opencrane/models-access/grants';
import { personalAssistantId } from '@opencrane/people/personal-assistant-id';
import { history } from '@opencrane/event-store/event-history';
import { fga, fixture } from '@opencrane/models-runtime-fixture';
import { computers } from '@opencrane/projections-computers';
import { groups } from '@opencrane/projections-people-groups';
import { memoryKeys, memoryScopeId } from '@opencrane/projections-memory-key-custody';
import { memoryProjection } from '@opencrane/projections-memory-facts';
import { readChatFacts } from '@opencrane/conversations-history-summary';
import { initialMemoryAccess } from '@opencrane/memory-initial-delivery/access';
import { prepareInitialMemory } from '@opencrane/memory-initial-delivery/delivery';
import type { MemoryOptions } from '@opencrane/memory/access/types';
import { personalMemoryKeysFixture } from '../../support/memory/delivery/personal-memory-keys.ts';

let setup: Awaited<ReturnType<typeof fixture>>;
let keys: ReturnType<typeof personalMemoryKeysFixture>;
let options: MemoryOptions;
const assistantId = personalAssistantId('test', 'alice');
const scopeId = memoryScopeId('test', 'person', 'alice');
const noSql = { query: () => Promise.reject(new Error('Grants cannot write SQL')) };
const claims = { silo: 'test', requester: 'alice', assistant: assistantId,
  computer: 'own-computer', generation: 1, conversation: 'own-chat',
  turn: 'own-turn', thread: 'own-thread' };

function memberId() {
  return Promise.resolve('alice');
}

async function addTurn(requester: string, assistant: string, kind = 'personal') {
  let ownerId = requester;
  if (kind === 'team') {
    ownerId = 'memory-team';
  }
  const created = await setup.append(`assistant-${assistant}`, 'assistant.created', {
    assistantId: assistant, ownerId, kind,
  });
  await modelGrantHandler(setup.nats.store).handle(created, noSql);
  const conversationId = `${assistant}-chat`;
  const computerId = `${assistant}-computer`;
  const turnId = `${assistant}-turn`;
  const threadId = `${assistant}-thread`;
  await setup.append(`computer-${assistant}`, 'computer.claimed', {
    assistantId: assistant, computerId, tokenId: 'token:memory', generation: 1,
  });
  await setup.append(`computer-${assistant}`, 'computer.ready', {
    assistantId: assistant, computerId, generation: 1, podUid: 'memory-pod',
  });
  await setup.append(`conversation-${conversationId}`, 'conversation.created', {
    conversationId, assistantId: assistant, createdBy: requester, mode: 'agent_session',
  });
  await setup.append(`conversation-${conversationId}`, 'agent.turn_started', {
    conversationId, assistantId: assistant, turnId,
  });
  await setup.append(`computer-${assistant}`, 'computer.turn_started', {
    assistantId: assistant, computerId, conversationId, turnId, threadId,
    requesterId: requester, task: 'chat_turn', executionMode: 'restricted',
  });
  return { silo: 'test', requester, assistant, computer: computerId, generation: 1,
    conversation: conversationId, turn: turnId, thread: threadId };
}

async function start() {
  setup = await fixture();
  await setup.stopDispatch();
  await setup.runtime.stop();
  const role = await setup.append('member-alice', 'member.role_changed', {
    memberId: 'alice', previousRole: 'owner', newRole: 'member', changedBy: 'alice',
  });
  await setup.auth.handler.handle(role, setup.db);
  keys = personalMemoryKeysFixture();
  options = { silo: 'test', store: setup.nats.store, db: setup.db, binding: setup.binding,
    keyDirectory: keys.directory, feed: { memberId } };
  await installMemoryPolicy(setup.nats.store, 'test');
  Object.assign(claims, await addTurn('alice', assistantId));
  const memory = memoryKeys(keys.directory);
  for (const projection of [groups, computers, memoryProjection({ decrypt: memory.decrypt })]) {
    await setup.runner.initialise(projection);
    await setup.runner.run(projection);
  }
  const identity = { silo: 'test', scopeId, scopeKind: 'person' as const,
    ownerId: 'alice', memoryId: 'preferred-label', revision: 1 };
  memory.provision(identity);
  const fact = { ...identity, schemaVersion: 1, kind: 'preference', pinned: true,
    expiresAt: null, sources: [], dependsOn: [],
    ...memory.encrypt(identity, 'My preferred note label is Juniper-742.') };
  const { silo: _silo, ...payload } = fact;
  await setup.append(`scope-${scopeId}`, 'memory.written', payload);
  await setup.runner.run(memoryProjection({ decrypt: memory.decrypt }));
}

async function close() {
  vi.restoreAllMocks();
  await setup?.close();
}
beforeEach(start, 120_000);
afterEach(close);

/** Share an in-flight grant check within a load and read it again for the next load. */
async function permissionCacheLifetime()
{
  const auth = memberAuthorisation(options.binding);
  const actsFor = vi.spyOn(auth, 'actsFor');
  const first = await initialMemoryAccess(options, claims.requester, performance.now() + 10_000);
  const pending = first.actsFor(claims.requester, claims.assistant);
  const repeated = first.actsFor(claims.requester, claims.assistant);
  expect(repeated).toBe(pending);
  await pending;
  expect(actsFor).toHaveBeenCalledTimes(1);

  const second = await initialMemoryAccess(options, claims.requester, performance.now() + 10_000);
  await second.actsFor(claims.requester, claims.assistant);
  expect(actsFor).toHaveBeenCalledTimes(2);
}
it('shares a pending permission check only within the same load', permissionCacheLifetime);

/** Keep the original reason private even when the permission provider throws a string. */
async function permissionFailureCause()
{
  const auth = memberAuthorisation(options.binding);
  const reason = 'Private permission failure';
  vi.spyOn(auth, 'check').mockRejectedValueOnce(reason);
  const failure = { message: 'memory_context_unavailable', cause: reason };
  await expect(prepareInitialMemory(options, claims)).rejects.toMatchObject(failure);
  const chat = await readChatFacts(options.store, claims.silo, claims.conversation, claims.turn);
  expect(chat.memoryContext).toBeUndefined();
}
it('preserves the original permission failure behind a safe refusal', permissionFailureCause);

async function completeOnboarding(memberId = 'alice') {
  const payload = {
    schemaVersion: 1, memberId, generation: 1, welcomeId: 'welcome',
    scriptVersion: 'welcome-v1', variant: 'assistant', finalAnswerId: 'answer',
    confirmationRef: 'welcome-v1-complete',
  };
  const id = randomUUID();
  const completed = { id, commandId: id, silo: 'test', subject: `personal-${memberId}`,
    time: new Date().toISOString(), correlation: {},
    type: 'onboarding.completed', data: payload, source: 'opencrane-ops',
    principal: { kind: 'system' as const, id: 'onboarding-completion' } };
  const saved = await setup.nats.store.append({ event: completed, expectedSequence: 0 });
  expect(saved.status).toBe('appended');
  const handler = modelGrantHandler(setup.nats.store);
  if (handler.eventTypes.includes(completed.type)) {
    await handler.handle(completed, noSql);
  }
  const grants = await history(setup.nats.store, 'grant-*', 'test');
  for (const row of grants) await setup.auth.handler.handle(row.event, setup.db);
  return completed;
}

async function ownAssistantLoads() {
  await completeOnboarding();
  const rows = await history(setup.nats.store, grantStream('memory_read', scopeId), 'test');
  expect(rows).toHaveLength(2);
  const grantees: ReturnType<typeof grantGivenDataSchema.parse>[] = [];
  for (const row of rows)
  {
    const grant = grantGivenDataSchema.parse(row.event.data);
    grantees.push(grant);
  }
  expect(grantees).toMatchObject([
    { resourceType: 'memory_read', resourceId: scopeId, granteeKind: 'member', granteeId: 'alice' },
    { resourceType: 'memory_read', resourceId: scopeId,
      granteeKind: 'assistant', granteeId: assistantId },
  ]);
  const pending = await prepareInitialMemory(options, claims);
  await expect(pending.load()).resolves.toEqual({ status: 'loaded', dispatch: 'disabled' });
  const delivered: string[] = [];
  function receive(block: string) {
    delivered.push(block);
  }
  await pending.consume(receive);
  expect(delivered).toHaveLength(1);
  expect(delivered[0]).toContain('Juniper-742');
}
it('loads personal Memory after onboarding without manually supplied Memory grants',
  ownAssistantLoads);

async function unfinishedOnboarding() {
  await expect(prepareInitialMemory(options, claims)).rejects
    .toThrow('memory_context_unavailable');
  for (const resourceType of ['mcp_server', 'memory_read']) {
    const resourceId = resourceType === 'mcp_server' ? 'memory' : scopeId;
    expect(await history(setup.nats.store, grantStream(resourceType, resourceId), 'test'))
      .toEqual([]);
  }
}
it('gives no Memory access before onboarding completes', unfinishedOnboarding);

async function replayAccess() {
  const completed = await completeOnboarding();
  const before = await setup.nats.store.head();
  const cold = await createEventStore(setup.nats.connection);
  await modelGrantHandler(cold).handle(completed, noSql);
  expect(await cold.head()).toBe(before);
  const verification = { verifyAgainst: setup.binding };
  const replayed = await rebuildMembers(fga.apiUrl, 'test', cold, verification);
  expect(replayed.verified).toBe(true);
  const replayOptions = { ...options, store: cold, binding: replayed.binding };
  const pending = await prepareInitialMemory(replayOptions, claims);
  await expect(pending.load()).resolves.toEqual({ status: 'loaded', dispatch: 'disabled' });
}
it('rebuilds the same Memory access from saved events without adding grants', replayAccess);

async function refusedIdentity(identity: string) {
  await completeOnboarding();
  const role = identity === 'admin' ? 'admin' : 'member';
  const joined = await setup.append('member-bob', 'member.joined', {
    memberId: 'bob', email: 'bob@example.test', displayName: 'Bob', role,
  });
  await setup.auth.handler.handle(joined, setup.db);
  let otherClaims: Awaited<ReturnType<typeof addTurn>>;
  if (identity === 'shared') {
    await setup.append('team-memory-team', 'team.created', {
      teamId: 'memory-team', name: 'Shared work', createdBy: 'alice',
    });
    await setup.append('team-memory-team', 'team.member_added', {
      teamId: 'memory-team', memberId: 'alice', addedBy: 'alice',
    });
    otherClaims = await addTurn('alice', 'shared-assistant', 'team');
  } else {
    otherClaims = await addTurn('bob', personalAssistantId('test', 'bob'));
    await completeOnboarding('bob');
    const ownMemory = await prepareInitialMemory(options, otherClaims);
    await expect(ownMemory.load()).resolves
      .toEqual({ status: 'loaded', dispatch: 'disabled' });
    const delivered: string[] = [];
    function receiveOwnFacts(block: string) {
      delivered.push(block);
    }
    await ownMemory.consume(receiveOwnFacts);
    for (const block of delivered) expect(block).not.toContain('Juniper-742');
  }
  if (identity === 'shared') {
    await expect(prepareInitialMemory(options, otherClaims)).rejects
      .toThrow('memory_context_unavailable');
  }
  const substitutedRequester = { ...otherClaims, requester: 'alice' };
  await expect(prepareInitialMemory(options, substitutedRequester)).rejects
    .toThrow('memory_context_unavailable');
  const auth = memberAuthorisation(options.binding);
  expect((await auth.use('assistant', otherClaims.assistant, 'memory_read', scopeId)).allowed)
    .toBe(false);
  expect((await auth.use('person', 'bob', 'memory_read', scopeId)).allowed).toBe(false);
}
it.each(['other member', 'shared', 'admin'])(
  'refuses personal Memory to $0', refusedIdentity);
