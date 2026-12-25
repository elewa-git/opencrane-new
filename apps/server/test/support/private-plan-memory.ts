/** @file Build the personal plan and Memory history used by Server tests. */
import type { EventPayload } from '@opencrane/events-definitions/types';
import { turnTokenAudience } from '@opencrane/auth/tokens';
import { grantStream } from '@opencrane/authz/members';
import { installMemoryPolicy } from '@opencrane/tools-catalogue/memory-policy';
import { envelope } from '@opencrane/event-store/model-event';
import { memoryKeys, memoryScopeId } from '@opencrane/projections/memory-keys';
import { expect, vi } from 'vitest';
import { z } from 'zod';
import { readChatFacts } from '@opencrane/conversations/chat-summary';
import { releaseTurnCredentials } from '../../src/chat/turn-credentials.ts';
import { requiredExecutionMode } from '@opencrane/conversations/admission';
import { turnCommand } from '@opencrane/computers-lifecycle/turns';
import { personalMemoryKeysFixture } from './personal-memory-keys.ts';
import type { privatePlanMessages } from './private-plan-chats.ts';

type Fixture = Awaited<ReturnType<typeof privatePlanMessages>>;
const factText = 'The winter garden opens on Thursdays.';
const frame = z.object({ model: z.string(), token: z.string(), initialInput: z.string() });

export async function privatePlanMemory(fixture: Fixture) {
  const { actor, binding, bob } = fixture;
  const { store, silo } = actor;
  const { directory } = personalMemoryKeysFixture();
  const scopeId = memoryScopeId(silo, 'person', bob.requesterId);
  async function save(subject: string, type: string, data: EventPayload) {
    const event = envelope(silo, subject, type, data);
    event.source = 'opencrane-server';
    event.principal = { kind: 'human', id: 'admin' };
    const result = await store.append({ event, expectedSequence: await store.head(subject) });
    if (result.status !== 'appended') throw new Error('Could not save the Memory fixture');
    return { time: event.time, position: result.sequence };
  }
  await installMemoryPolicy(store, silo);
  const resources = [['mcp_server', 'memory'], ['memory_read', scopeId]] as const;
  const grantees = [['member', bob.requesterId], ['assistant', bob.assistantId]] as const;
  for (const [resourceType, resourceId] of resources) {
    for (const [granteeKind, granteeId] of grantees) {
      const data = { resourceType, resourceId, granteeKind, granteeId, grantedBy: 'admin' };
      await save(grantStream(resourceType, resourceId), 'grant.given', data);
    }
  }
  async function revokeAssistantRead() {
    const data = { resourceType: 'memory_read', resourceId: scopeId, granteeKind: 'assistant',
      granteeId: bob.assistantId, revokedBy: 'admin' };
    await save(grantStream('memory_read', scopeId), 'grant.revoked', data);
  }
  const identity = { silo, scopeId, scopeKind: 'person' as const, ownerId: bob.requesterId,
    memoryId: 'winter-garden', revision: 1 };
  const keys = memoryKeys(directory);
  keys.provision(identity);
  const encrypted = keys.encrypt(identity, factText);
  const fact = { ...identity, ...encrypted, schemaVersion: 1, kind: 'fact', pinned: false,
    expiresAt: null, sources: [], dependsOn: [] };
  const { silo: _silo, ...data } = fact;
  const saved = await save('scope-' + scopeId, 'memory.written', data);
  // Signed Recall checks the saved fact and its sources separately from the search text.
  const metadata = { memory_id: identity.memoryId, revision: identity.revision,
    owner_id: identity.ownerId, scope_kind: identity.scopeKind, position: saved.position,
    forgotten: false, dependency_count: fact.dependsOn.length, expires_at: fact.expiresAt,
    content_status: 'available' };
  async function query(sql: string, parameters?: unknown[]) {
    if (sql.includes('FROM memory_dependencies')) {
      expect(parameters?.slice(0, 3)).toEqual([silo, scopeId, [identity.memoryId]]);
      return { rows: [] };
    }
    if (sql.includes('FROM memory_facts')) {
      expect(parameters?.slice(0, 2)).toEqual([silo, scopeId]);
      if (sql.includes('dependency_count')) {
        expect(parameters?.[2]).toEqual([identity.memoryId]);
        return { rows: [metadata] };
      }
      if (sql.includes('pinned=true')) return { rows: [] };
      const row = { ...metadata, search_text: keys.decrypt(identity, encrypted),
        kind: fact.kind, pinned: fact.pinned, saved_at: saved.time };
      return { rows: [row] };
    }
    if (sql.includes('FROM projection_checkpoints') && sql.includes("name='memory'")) {
      return { rows: [{ sequence: String(await store.head()), generation: '1' }] };
    }
    throw new Error('Unexpected Memory projection query');
  }
  function memberId() {
    return Promise.resolve(bob.requesterId);
  }
  const options = { store, silo, binding, keyDirectory: directory,
    db: { query: vi.fn().mockImplementation(query) }, feed: { memberId } };
  return { options, scopeId, factText, revokeAssistantRead };
}

export async function signedPrivateMemoryTurn(fixture: Fixture,
  memory: Awaited<ReturnType<typeof privatePlanMemory>>) {
  const chat = { ...fixture.bob, threadId: 'private-memory-thread' };
  const { conversationId, assistantId, computerId, threadId } = chat;
  const turnId = 'personal-memory';
  const choice = await fixture.choosePlan(chat);
  const fields = { ...choice, executionMode: undefined,
    text: 'Use Recall to find when the winter garden opens.' };
  const posted = await fixture.post(chat, turnId, fields);
  expect(posted.statusCode).toBe(200);
  const { silo, store, binding } = memory.options;
  const computer = { silo, assistantId, computerId, binding };
  const executionMode = await requiredExecutionMode('personal', undefined, silo);
  const report = { conversationId, turnId, threadId, executionMode, status: 'started' as const };
  const admitted = await turnCommand(store, computer, report);
  if (!admitted) throw new Error('Private Memory turn refused');
  expect(admitted.executionMode).toBe('restricted');
  let reply: unknown;
  function receive(initial: object) {
    reply = initial;
  }
  await releaseTurnCredentials(memory.options, computer, fixture.tokens, report, admitted, {}, receive);
  const { model, token, initialInput } = frame.parse(reply);
  expect(initialInput).toContain('Initial personal memory follows');
  expect(initialInput).not.toContain(memory.factText);
  const facts = await readChatFacts(store, silo, conversationId, turnId);
  expect(facts.memoryContext?.initialLoaded).toBe(true);
  const claims = await fixture.tokens.verify(token, turnTokenAudience);
  expect(claims['useChatGptPlan']).toBe(true);
  expect(claims['providerId']).toBeUndefined();
  expect(claims['bindingSequence']).toBeUndefined();
  const request = await fixture.request(chat, token, model, initialInput);
  return { ...request, threadId, model, initialInput };
}
