import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createStore, grantStream, memberAuthorisation } from '@opencrane/authz';
import { createEventStore } from '@opencrane/event-store';
import { history, modelGrantHandler, personalAssistantId } from '@opencrane/models';
import { catalogueEvidence, fga, fixture, reviewCatalogue, toolEvidence }
  from '@opencrane/models/testing';
import { computers, groups, memoryKeys, memoryProjection, memoryScopeId } from '@opencrane/projections';
import { prepareInitialMemory } from '../src/memory/initial-delivery.ts';
import type { MemoryOptions } from '../src/memory/access.ts';
import { personalMemoryKeysFixture } from './support/personal-memory-keys.ts';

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
  await setup.append(`assistant-${assistant}`, 'assistant.created', {
    assistantId: assistant, ownerId: requester, kind,
  });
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
  keys = personalMemoryKeysFixture();
  options = { silo: 'test', store: setup.nats.store, db: setup.db, binding: setup.binding,
    keyDirectory: keys.directory, feed: { memberId } };
  const tool = toolEvidence({ name: 'recall', reviewed: true, costCents: 0 });
  await setup.append('mcp-memory', 'mcp.server_registered', { serverId: 'memory',
    kind: 'remote', locator: 'http://server:3000/mcp/memory/server', registeredBy: 'alice' });
  await setup.append('mcp-memory', 'mcp.server_discovered', { serverId: 'memory',
    connectionId: 'server', accountMode: 'none', ...catalogueEvidence([tool]) });
  await reviewCatalogue(setup, 'memory');
  await setup.append('mcp-memory', 'mcp.tool_mode_set', { serverId: 'memory',
    connectionId: 'server', toolName: 'recall', toolRevision: tool.revision,
    mode: 'allow', setBy: 'alice' });
  await setup.append('mcp-memory', 'mcp.server_published', {
    serverId: 'memory', publishedBy: 'alice',
  });
  Object.assign(claims, await addTurn('alice', assistantId));
  const memory = memoryKeys(keys.directory);
  for (const projection of [groups, computers, memoryProjection({ decrypt: memory.decrypt })]) {
    await setup.runner.initialise(projection);
    await setup.runner.run(projection);
  }
}

async function close() {
  vi.restoreAllMocks();
  await setup?.close();
}
beforeEach(start, 120_000);
afterEach(close);

async function completeOnboarding() {
  const payload = {
    schemaVersion: 1, memberId: 'alice', generation: 1, welcomeId: 'welcome',
    scriptVersion: 'welcome-v1', variant: 'assistant', finalAnswerId: 'answer',
    confirmationRef: 'welcome-v1-complete',
  };
  const id = randomUUID();
  const completed = { id, commandId: id, silo: 'test', subject: 'personal-alice',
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
  const pending = await prepareInitialMemory(options, claims);
  await expect(pending.load()).resolves.toEqual({ status: 'loaded', dispatch: 'disabled' });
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
  const binding = await createStore(fga.apiUrl, 'test');
  const replayed = memberAuthorisation(binding);
  const rows = await history(cold, '>', 'test');
  for (const row of rows) await replayed.handler.handle(row.event, setup.db);
  const replayOptions = { ...options, store: cold, binding };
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
  let otherClaims;
  if (identity === 'shared') {
    otherClaims = await addTurn('alice', 'shared-assistant', 'team');
  } else {
    otherClaims = await addTurn('bob', personalAssistantId('test', 'bob'));
  }
  await expect(prepareInitialMemory(options, otherClaims)).rejects
    .toThrow('memory_context_unavailable');
  const auth = memberAuthorisation(options.binding);
  expect((await auth.use('assistant', otherClaims.assistant, 'memory_read', scopeId)).allowed)
    .toBe(false);
  expect((await auth.use('person', 'bob', 'memory_read', scopeId)).allowed).toBe(false);
}
it.each(['other member', 'shared', 'admin'])(
  'refuses personal Memory to $0', refusedIdentity);
