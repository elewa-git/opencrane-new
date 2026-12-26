/** @file Build the personal plan and Memory history used by Server tests. */

import { expect, vi } from 'vitest';
import { z } from 'zod';

import { turnTokenAudience } from '@opencrane/auth/tokens';
import { grantStream } from '@opencrane/authz/members';
import { turnCommand } from '@opencrane/computers-lifecycle/turns';
import { requiredExecutionMode } from '@opencrane/conversations/admission';
import { readChatFacts } from '@opencrane/conversations/chat-summary';
import { envelope } from '@opencrane/event-store/model-event';
import type { EventPayload } from '@opencrane/events-definitions/types';
import type { Query } from '@opencrane/projections/db';
import { memoryKeys, memoryScopeId } from '@opencrane/projections/memory-keys';
import { installMemoryPolicy } from '@opencrane/tools-catalogue/memory-policy';

import { releaseTurnCredentials } from '../../../../src/chat/credentials/turn-credentials.ts';
import { personalMemoryKeysFixture } from '../delivery/personal-memory-keys.ts';
import type { privatePlanMessages } from '../../models/private-plan-chats.ts';

type Fixture = Awaited<ReturnType<typeof privatePlanMessages>>;
const privateFact = 'fact';
const humanAuthor = 'human';
const readAccess = 'memory_read';
const useServer = 'mcp_server';
const server = 'memory';
const member = 'member';
const agentGrant = 'assistant';
const owner = 'person';
const appended = 'appended';
const visible = 'available';
const personal = 'personal';
const started = 'started';
const restricted = 'restricted';
const planAccepted = 200;
const initialMemory = 'Initial personal memory follows';
const service = 'opencrane-server';
const granted = 'grant.given';
const revoked = 'grant.revoked';
const savedFact = 'memory.written';
const administrator = 'admin';
const factText = 'The winter garden opens on Thursdays.';
const text = z.string();
const number = z.number();
const identifiers = z.array(text);
const revisions = z.array(number);
const argumentValues = [text, number, z.boolean(), z.date(), identifiers, revisions, z.null()] as const;
const argument = z.union(argumentValues);
const parameterList = z.array(argument);
const parametersSchema = parameterList.optional();
const frame = z.object({ model: text, token: text, initialInput: text });

/** Fail any database read outside the lifetime of the private plan fixture. */
function unexpectedRead(): Promise<never>
{
  throw new Error('Private plan database unavailable outside the test');
}

/** Save a fact and allow the member and assistant to use it through the private plan. */
export async function privatePlanMemory(fixture: Fixture)
{
  const { actor, binding, bob } = fixture;
  const { store, silo } = actor;
  const { directory } = personalMemoryKeysFixture();
  const scopeId = memoryScopeId(silo, owner, bob.requesterId);
  async function save(subject: string, type: string, data: EventPayload)
  {
    const event = envelope(silo, subject, type, data);
    event.source = service;
    event.principal = { kind: humanAuthor, id: administrator };
    const expectedSequence = await store.head(subject);
    const append = { event, expectedSequence };
    const result = await store.append(append);
    if (result.status !== appended)
      throw new Error('Could not save the Memory fixture');
    return { time: event.time, position: result.sequence };
  }
  await installMemoryPolicy(store, silo);
  const resources = [[useServer, server], [readAccess, scopeId]] as const;
  const grantees = [[member, bob.requesterId], [agentGrant, bob.assistantId]] as const;
  for (const [resourceType, resourceId] of resources) {
    for (const [granteeKind, granteeId] of grantees) {
      const data = { resourceType, resourceId, granteeKind, granteeId, grantedBy: administrator };
      const stream = grantStream(resourceType, resourceId);
      await save(stream, granted, data);
    }
  }
  async function revokeAssistantRead()
  {
    const data = { resourceType: readAccess, resourceId: scopeId, granteeKind: agentGrant,
      granteeId: bob.assistantId, revokedBy: administrator };
    const stream = grantStream(readAccess, scopeId);
    await save(stream, revoked, data);
  }
  const identity = { silo, scopeId, scopeKind: owner, ownerId: bob.requesterId,
    memoryId: 'winter-garden', revision: 1 } as const;
  const keys = memoryKeys(directory);
  keys.provision(identity);
  const encrypted = keys.encrypt(identity, factText);
  const fact = { ...identity, ...encrypted, schemaVersion: 1, kind: privateFact, pinned: false,
    expiresAt: null, sources: [], dependsOn: [] };
  const { silo: _silo, ...data } = fact;
  const saved = await save('scope-' + scopeId, savedFact, data);
  // Signed Recall checks the saved fact and its sources separately from the search text.
  const metadata = { memory_id: identity.memoryId, revision: identity.revision,
    owner_id: identity.ownerId, scope_kind: identity.scopeKind, position: saved.position,
    forgotten: false, dependency_count: fact.dependsOn.length, expires_at: fact.expiresAt,
    content_status: visible };
  /** Check the identifiers in the real queries and return only this member's fact. */
  async function query(sql: string, values?: object)
  {
    const parameters = parametersSchema.parse(values);
    if (sql.includes('FROM memory_dependencies')) {
      const expected = [silo, scopeId, [identity.memoryId]];
      const request = expect(parameters?.slice(0, 3));
      request.toEqual(expected);
      return { rows: [] };
    }
    if (sql.includes('FROM memory_facts')) {
      const requestedScope = expect(parameters?.slice(0, 2));
      requestedScope.toEqual([silo, scopeId]);
      if (sql.includes('dependency_count')) {
        const requestedIds = expect(parameters?.[2]);
        requestedIds.toEqual([identity.memoryId]);
        return { rows: [metadata] };
      }
      if (sql.includes('pinned=true'))
        return { rows: [] };
      const row = { ...metadata, search_text: keys.decrypt(identity, encrypted),
        kind: fact.kind, pinned: fact.pinned, saved_at: saved.time };
      return { rows: [row] };
    }
    if (sql.includes('FROM projection_checkpoints') && sql.includes("name='memory'")) {
      const head = await store.head();
      const checkpoint = { sequence: String(head), generation: '1' };
      return { rows: [checkpoint] };
    }
    throw new Error('Unexpected Memory projection query');
  }
  function memberId()
  {
    return Promise.resolve(bob.requesterId);
  }
  const db: Query = { query: unexpectedRead };
  const read = vi.spyOn(db, 'query');
  read.mockImplementation(query);
  const options = { store, silo, binding, keyDirectory: directory, db, feed: { memberId } };
  return { options, scopeId, factText, revokeAssistantRead };
}

/** Verify the initial input and the plan selected by the issued turn credentials. */
export async function signedPrivateMemoryTurn(fixture: Fixture,
  memory: Awaited<ReturnType<typeof privatePlanMemory>>)
{
  const chat = { ...fixture.bob, threadId: 'private-memory-thread' };
  const { conversationId, assistantId, computerId, threadId } = chat;
  const turnId = 'personal-memory';
  const choice = await fixture.choosePlan(chat);
  const fields = { ...choice, executionMode: undefined,
    text: 'Use Recall to find when the winter garden opens.' };
  const posted = await fixture.post(chat, turnId, fields);
  const posting = expect(posted.statusCode);
  posting.toBe(planAccepted);
  const { silo, store, binding } = memory.options;
  const computer = { silo, assistantId, computerId, binding };
  const executionMode = await requiredExecutionMode(personal, undefined, silo);
  const report = { conversationId, turnId, threadId, executionMode, status: started } as const;
  const admitted = await turnCommand(store, computer, report);
  if (!admitted)
    throw new Error('Private Memory turn refused');
  const execution = expect(admitted.executionMode);
  execution.toBe(restricted);
  let reply: object | undefined;
  function receive(initial: object)
  {
    reply = initial;
  }
  const credentialDelivery = {
    report, binding: admitted,
    acknowledgement: {}, deliverInitial: receive,
  };
  await releaseTurnCredentials(memory.options, computer, fixture.tokens, credentialDelivery);
  const { model, token, initialInput } = frame.parse(reply);
  const initial = expect(initialInput);
  initial.toContain(initialMemory);
  const redacted = expect(initialInput);
  redacted.not.toContain(memory.factText);
  const facts = await readChatFacts(store, silo, conversationId, turnId);
  const loaded = expect(facts.memoryContext?.initialLoaded);
  loaded.toBe(true);
  const claims = await fixture.tokens.verify(token, turnTokenAudience);
  const personalPlan = expect(claims['useChatGptPlan']);
  personalPlan.toBe(true);
  const provider = expect(claims['providerId']);
  provider.toBeUndefined();
  const bindingSequence = expect(claims['bindingSequence']);
  bindingSequence.toBeUndefined();
  const request = await fixture.request(chat, token, model, initialInput);
  return { ...request, threadId, model, initialInput };
}
