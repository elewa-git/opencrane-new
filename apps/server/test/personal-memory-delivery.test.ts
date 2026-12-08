import { expect, it, vi } from 'vitest';
import { grantStream } from '@opencrane/authz';
import { encodeSession } from '@opencrane/auth';
import { memoryScopeId } from '@opencrane/projections';
import { z } from 'zod';
import Fastify from 'fastify';
import { registerMemoryReads } from '../src/memory/routes.ts';
import { recallBackend, factText, scopeId, threadId } from './support/recall-backend.ts';
import { memoryClock } from './support/memory-clock.ts';
import { testAuthConfig } from './support/test-auth-config.ts';

async function filesystem() {
  return { ...await vi.importActual<typeof import('node:fs')>('node:fs') };
}
async function processes() {
  return { ...await vi.importActual<typeof import('node:child_process')>('node:child_process') };
}
vi.mock('node:fs', filesystem);
vi.mock('node:child_process', processes);
function createMockOptions() {
  return { spy: true };
}
const mockOptions = vi.hoisted(createMockOptions);
vi.mock('node:net', mockOptions);

const fact = z.object({ memoryId: z.string(), revision: z.number(), text: z.string() });
const content = z.object({ scopeId: z.string(), facts: z.array(fact), recallProof: z.string() });
const result = z.object({ structuredContent: content });
const page = z.object({ result });

async function personalToolsSaveToMemory() {
  const test = await recallBackend(true, true);
  test.deployment.remove();
  await test.start();
  memoryClock();
  const originalRead = test.setup.nats.store.readStream.bind(test.setup.nats.store);
  async function* rejectHistoryInShortCheck(...args: Parameters<typeof originalRead>) {
    const [subject, from = 1, deadline] = args;
    if (subject === 'conversation-chat' && from === 1 && deadline !== undefined
      && deadline - performance.now() <= 2000) {
      throw new Error('Conversation history was read inside the short access check');
    }
    yield* originalRead(...args);
  }
  vi.spyOn(test.setup.nats.store, 'readStream').mockImplementation(rejectHistoryInShortCheck);
  const query = { scopeId, query: 'garden' };
  const recalled = page.parse(await test.native.recall(threadId, query)).result.structuredContent;
  expect(recalled.scopeId).toBe(scopeId);
  expect(recalled.facts).toEqual([expect.objectContaining({ text: factText })]);
  const dependsOn = [{ scopeId, memoryId: 'garden', revision: 1 }];
  const args = { scopeId, commandId: 'personal-remember', text: 'I prefer the summer garden.',
    kind: 'fact', pinned: false, expiresAt: null, sources: [], dependsOn,
    recallProof: recalled.recallProof };
  const saved = await test.native.call(threadId, 'remember', args);
  expect(saved).toMatchObject({ result: { structuredContent: { outcome: 'saved', scopeId } } });
  await test.setup.runner.run(test.projection);
  const visible = await memoryScreenFacts(test);
  expect(visible).toContain(args.text);
}

it('offers personal Recall and Remember and saves a fact visible through the Memory screen API',
  personalToolsSaveToMemory, 120_000);

async function refusesOtherPerson(operation: 'recall' | 'remember') {
  const test = await recallBackend(true, true);
  await test.start();
  const otherScope = memoryScopeId('test', 'person', 'bob');
  await test.write('foreign-fact', 'Private to Bob', false, 'bob');
  await test.setup.runner.run(test.projection);
  for (const resourceType of ['memory_read', 'memory_write']) {
    for (const [granteeKind, granteeId] of [['member', 'alice'], ['assistant', 'assistant']]) {
      const grant = { resourceType, resourceId: otherScope, granteeKind, granteeId,
        grantedBy: 'alice' };
      const event = await test.setup.append(grantStream(resourceType, otherScope), 'grant.given', grant);
      await test.setup.auth.handler.handle(event, test.setup.db);
    }
  }
  let args: object = { scopeId: otherScope };
  if (operation === 'remember') {
    const own = page.parse(await test.native.recall(threadId, { scopeId }));
    args = { scopeId: otherScope, commandId: 'foreign', text: 'Private to Bob', kind: 'fact',
      pinned: false, expiresAt: null, sources: [], dependsOn: [],
      recallProof: own.result.structuredContent.recallProof };
  }
  const before = await test.setup.nats.store.head(`scope-${otherScope}`);
  const response = await test.native.call(threadId, operation, args);
  expect(response).not.toHaveProperty('result.structuredContent');
  expect(await test.setup.nats.store.head(`scope-${otherScope}`)).toBe(before);
}
it.each(['recall', 'remember'] as const)('refuses another member’s personal scope for %s',
  refusesOtherPerson, 120_000);

async function refusesRemovedGrant() {
  const test = await recallBackend(true, true);
  await test.start();
  const data = { resourceType: 'memory_read', resourceId: scopeId,
    granteeKind: 'assistant', granteeId: 'assistant', revokedBy: 'alice' };
  await test.setup.append(grantStream('memory_read', scopeId), 'grant.revoked', data);
  const started = performance.now();
  const response = await test.native.recall(threadId, { scopeId });
  expect(performance.now() - started).toBeLessThan(2000);
  expect(response).not.toHaveProperty('result.structuredContent');
  expect(JSON.stringify(response)).not.toContain(factText);
}
it('refuses a removed personal read grant within the existing two-second limit',
  refusesRemovedGrant, 120_000);

async function memoryScreenFacts(test: Awaited<ReturnType<typeof recallBackend>>) {
  const app = Fastify();
  const config = testAuthConfig({ expectedOrgId: 'org-acme' });
  registerMemoryReads(app, config, test.memory);
  try {
    const session = { sub: 'idp-alice', orgId: 'org-acme', roles: ['owner'],
      authTime: 1790856000, exp: 2000000000 };
    const headers = { cookie: `${config.cookieName}=${encodeSession(config, session)}` };
    const url = `/api/memory/${scopeId}/facts`;
    const response = await app.inject({ method: 'GET', url, headers });
    expect(response.statusCode).toBe(200);
    return response.body;
  } finally {
    await app.close();
  }
}

async function changesLoadedPersonalFact(operation: 'correct' | 'forget') {
  const test = await recallBackend(true, true);
  test.deployment.remove();
  await test.start();
  memoryClock();
  const query = { scopeId, query: 'garden' };
  const recalled = page.parse(await test.native.recall(threadId, query));
  const recallProof = recalled.result.structuredContent.recallProof;
  const target = { scopeId, memoryId: 'garden', expectedRevision: 1,
    commandId: `personal-${operation}`, recallProof };
  let args: object = target;
  if (operation === 'correct') {
    args = { ...target, text: 'I now walk to the summer garden.', kind: 'fact',
      pinned: false, expiresAt: null, dependsOn: [] };
  }
  const response = await test.native.call(threadId, operation, args);
  const outcome = 'accepted';
  expect(response).toMatchObject({ result: { structuredContent: { outcome, scopeId } } });
  await test.setup.runner.run(test.projection);
  const visible = await memoryScreenFacts(test);
  expect(visible).not.toContain(factText);
  if (operation === 'correct') {
    expect(visible).toContain('I now walk to the summer garden.');
  }
}
it.each(['correct', 'forget'] as const)('delivers personal %s and updates the Memory screen API',
  changesLoadedPersonalFact, 120_000);
