import { seedMemoryHistory } from './support/memory/facts/memory-history-seed.ts';
import { initialMemoryTiming } from './support/memory/timing/initial-memory-timing.ts';
import { randomUUID } from 'node:crypto';
import { expect, it, vi } from 'vitest';
import { grantStream } from '@opencrane/authz/members';
import { encodeSession } from '@opencrane/auth/session';
import { parseMemoryRequest } from '@opencrane/models/mcp';
import { readToolPolicy } from '@opencrane/models/tool-policy';
import { memoryWrittenEventSchema } from '@opencrane/events/memory';
import { memoryScopeId } from '@opencrane/projections/memory-keys';
import type { Db } from '@opencrane/projections/db';
import { z } from 'zod';
import Fastify from 'fastify';
import type { MemoryFields } from '../../../tests/fixtures/computer/src/memory/mcp.types.ts';
import { registerMemoryReads } from '../src/memory/routes.ts';
import { recallBackend, factText, scopeId, threadId } from './support/memory/delivery/recall-backend.ts';
import { memoryClock } from './support/memory/timing/memory-clock.ts';
import { testAuthConfig } from '@opencrane/auth/testing/fixtures';
import { readChatFacts } from '@opencrane/conversations/chat-summary';
import * as refusalLog from '@opencrane/memory/operations';
import * as memoryContext from '../../../libs/models/main/src/memory-context.ts';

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
const memoryPage = z.object({ facts: z.array(fact) });

function personalRememberArguments(recallProof: string, commandId: string) {
  const dependsOn = [{ scopeId, memoryId: 'garden', revision: 1 }];
  return { scopeId, commandId, text: 'I prefer the summer garden.',
    kind: 'fact', pinned: false, expiresAt: null, sources: [], dependsOn, recallProof };
}

async function savesFirstFactAfterEmptyRecall() {
  const test = await recallBackend(true, true, false);
  await test.start();
  const reply = await test.native.recall(threadId, { scopeId });
  const recalled = page.parse(reply).result.structuredContent;
  expect(recalled.facts).toEqual([]);
  const args = personalRememberArguments(recalled.recallProof, 'first-personal-fact');
  args.dependsOn = [];
  const saved = await test.native.call(threadId, 'remember', args);
  expect(saved).toMatchObject({ result: { structuredContent: { outcome: 'saved', scopeId } } });
  await test.setup.runner.run(test.projection);
  const visible = await memoryScreenFacts(test);
  const reloaded = memoryPage.parse(JSON.parse(visible));
  expect(reloaded.facts).toEqual([expect.objectContaining({ text: args.text })]);
}
it('saves the first assistant fact after checked empty Recall and reloads it through Memory',
  savesFirstFactAfterEmptyRecall, 120_000);

async function refusesMissingLoadedEvidence() {
  const test = await recallBackend(true, true);
  await test.start();
  const reply = await test.native.recall(threadId, { scopeId });
  const recalled = page.parse(reply).result.structuredContent;
  expect(recalled.facts).toHaveLength(1);
  const args = personalRememberArguments(recalled.recallProof, 'missing-loaded-evidence');
  args.dependsOn = [];
  const saved = await test.native.call(threadId, 'remember', args);
  expect(saved).not.toHaveProperty('result.structuredContent');
  await test.setup.runner.run(test.projection);
  const visible = await memoryScreenFacts(test);
  const reloaded = memoryPage.parse(JSON.parse(visible));
  expect(reloaded.facts).toEqual([expect.objectContaining({ text: factText })]);
}
it('refuses empty dependencies when Recall loaded a personal fact',
  refusesMissingLoadedEvidence, 120_000);

async function personalToolsSaveToMemory() {
  const test = await recallBackend(true, true);
  test.deployment.remove();
  await test.start();
  let remembering = false;
  let fullScopeReadAfterAdmission = false;
  let writeGrantReads = 0;
  const writeGrantSubject = grantStream('memory_write', scopeId);
  const grantPosition = await test.setup.nats.store.head(writeGrantSubject);
  const writeReadStarts: number[] = [];
  const originalRead = test.setup.nats.store.readStream.bind(test.setup.nats.store);
  async function* rejectHistoryInShortCheck(...args: Parameters<typeof originalRead>) {
    const [subject, from = 1, deadline] = args;
    if (remembering && test.wire.executing && subject === `scope-${scopeId}` && from === 1) {
      fullScopeReadAfterAdmission = true;
      throw new Error('Personal Remember read full scope history after admission');
    }
    if (remembering && test.wire.executing && subject === writeGrantSubject) {
      writeGrantReads += 1;
      writeReadStarts.push(from);
      if (writeGrantReads > 1) {
        throw new Error('Personal Remember reread its original write grant history');
      }
    }
    if (subject === 'conversation-chat' && from === 1 && deadline !== undefined
      && deadline - performance.now() <= 2000) {
      throw new Error('Conversation history was read inside the short access check');
    }
    yield* originalRead(...args);
  }
  const reads = vi.spyOn(test.setup.nats.store, 'readStream');
  reads.mockImplementation(rejectHistoryInShortCheck);
  const query = { scopeId, query: 'garden' };
  const recalled = page.parse(await test.native.recall(threadId, query)).result.structuredContent;
  expect(recalled.scopeId).toBe(scopeId);
  expect(recalled.facts).toEqual([expect.objectContaining({ text: factText })]);
  const args = personalRememberArguments(recalled.recallProof, 'personal-remember');
  remembering = true;
  const saved = await test.native.call(threadId, 'remember', args);
  remembering = false;
  expect(fullScopeReadAfterAdmission).toBe(false);
  expect(writeGrantReads).toBe(1);
  expect(writeReadStarts).toEqual([grantPosition + 1]);
  expect(saved).toMatchObject({ result: { structuredContent: { outcome: 'saved', scopeId } } });
  await test.setup.runner.run(test.projection);
  const visible = await memoryScreenFacts(test);
  expect(visible).toContain(args.text);
}

it('offers personal Recall and Remember and saves a fact visible through the Memory screen API',
  personalToolsSaveToMemory, 120_000);

async function remembersWithoutRepeatedPolicyHistory() {
  const test = await recallBackend(true, true);
  await test.start();
  const clock = memoryClock();
  const recalled = page.parse(await test.native.recall(threadId, { scopeId }));
  const args = personalRememberArguments(recalled.result.structuredContent.recallProof,
    'remember-policy-read');
  const policy = await readToolPolicy(test.setup.nats.store, 'test', 'memory');
  const originalRead = test.setup.nats.store.readStream.bind(test.setup.nats.store);
  let policyReads = 0;
  const policyReadStarts: number[] = [];
  async function* measuredRead(...parameters: Parameters<typeof originalRead>) {
    const [subject, from = 1] = parameters;
    const policyRead = test.wire.executing && subject === 'mcp-memory';
    if (policyRead) {
      policyReads += 1;
      policyReadStarts.push(from);
      // Charge each broker request even when the checked catalogue has no newer events.
      clock.advance(50);
    }
    for await (const row of originalRead(...parameters)) {
      // Model a finite broker read without sleeping or extending the signed check.
      if (policyRead) {
        clock.advance(50);
      }
      yield row;
    }
  }
  const reads = vi.spyOn(test.setup.nats.store, 'readStream');
  reads.mockImplementation(measuredRead);
  const response = await test.native.call(threadId, 'remember', args);
  expect(response).toMatchObject({ result: { structuredContent: { outcome: 'saved', scopeId } } });
  expect(policyReads).toBe(1);
  expect(policyReadStarts).toEqual([policy.sequence + 1]);
  await test.setup.runner.run(test.projection);
  expect(await memoryScreenFacts(test)).toContain(args.text);
}
it('keeps one incremental policy read throughout the original Remember access check',
  remembersWithoutRepeatedPolicyHistory, 120_000);

async function confirmsSavedRememberBeforeExpiry() {
  const test = await recallBackend(true, true);
  await test.start();
  const clock = memoryClock();
  const recalled = page.parse(await test.native.recall(threadId, { scopeId }));
  const args = personalRememberArguments(recalled.result.structuredContent.recallProof,
    'remember-final-confirmation');
  const readRights = memoryContext.memoryRights;
  async function measuredRights(...parameters: Parameters<typeof readRights>) {
    const rights = await readRights(...parameters);
    if (parameters[3].input?.operation !== 'remember') return rights;
    const remaining = parameters[4] - performance.now();
    const admissionCost = Math.ceil(remaining * 0.6);
    const confirmationCost = Math.ceil(remaining * 0.085);
    // Model the measured work while keeping the original signed deadline.
    clock.advance(admissionCost);
    async function confirm() {
      clock.advance(confirmationCost);
      return rights.confirm();
    }
    return { ...rights, confirm };
  }
  const checks = vi.spyOn(memoryContext, 'memoryRights');
  checks.mockImplementation(measuredRights);
  const response = await test.native.call(threadId, 'remember', args);
  await test.setup.runner.run(test.projection);
  expect(await memoryScreenFacts(test)).toContain(args.text);
  expect(response).toMatchObject({ result: { structuredContent: { outcome: 'saved', scopeId } } });
}
it('returns the saved Remember receipt within the original window after checking the final turn',
  confirmsSavedRememberBeforeExpiry, 120_000);

async function confirmsRememberWithMeasuredWriteCosts() {
  const test = await recallBackend(true, true);
  await test.start();
  const clock = memoryClock();
  const recalled = page.parse(await test.native.recall(threadId, { scopeId }));
  const args = personalRememberArguments(recalled.result.structuredContent.recallProof,
    'remember-measured-write');
  const readRights = memoryContext.memoryRights;
  let confirmations = 0;
  async function measuredRights(...parameters: Parameters<typeof readRights>) {
    const rights = await readRights(...parameters);
    if (parameters[3].input?.operation !== 'remember') return rights;
    // Cover the 705 ms signed check and the repeated final checks seen on the dev stack.
    clock.advance(705);
    async function confirm() {
      confirmations += 1;
      clock.advance(550);
      return rights.confirm();
    }
    return { ...rights, confirm };
  }
  const checks = vi.spyOn(memoryContext, 'memoryRights');
  checks.mockImplementation(measuredRights);
  const response = await test.native.call(threadId, 'remember', args);
  expect(confirmations).toBe(3);
  expect(response).toMatchObject({ result: { structuredContent: { outcome: 'saved', scopeId } } });
  await test.setup.runner.run(test.projection);
  expect(await memoryScreenFacts(test)).toContain(args.text);
}
it('confirms Remember with the measured admission and final-check costs',
  confirmsRememberWithMeasuredWriteCosts, 120_000);

async function recallFinishesBeforeRememberLock() {
  const test = await recallBackend(true, true);
  await test.start();
  memoryClock();
  const query = test.memory.db.query.bind(test.memory.db);
  let activeQueries = 0;
  async function trackedQuery<Row extends Record<string, unknown>>(sql: string,
    parameters?: unknown[], options?: { deadline: number }): Promise<{ rows: Row[] }> {
    activeQueries += 1;
    try {
      return await query<Row>(sql, parameters, options);
    } finally {
      activeQueries -= 1;
    }
  }
  const queries = vi.spyOn(test.memory.db, 'query');
  queries.mockImplementation(trackedQuery);
  const lock = test.memory.db.lock!.bind(test.memory.db);
  async function trackedLock<Result>(name: string,
    work: (database: Db) => Promise<Result>,
    options?: { timeoutMs: number; signal?: AbortSignal }): Promise<Result> {
    expect(activeQueries).toBe(0);
    return lock(name, work, options);
  }
  const locks = vi.spyOn(test.memory.db, 'lock');
  locks.mockImplementation(trackedLock);
  const recalled = page.parse(await test.native.recall(threadId, { scopeId }));
  expect(activeQueries).toBe(0);
  expect(locks).not.toHaveBeenCalled();
  const args = personalRememberArguments(recalled.result.structuredContent.recallProof,
    'remember-after-released-recall');
  const response = await test.native.call(threadId, 'remember', args);
  expect(response).toMatchObject({ result: { structuredContent: { outcome: 'saved', scopeId } } });
  expect(locks).toHaveBeenCalledTimes(1);
}
it('finishes Recall database reads before acquiring the only Remember command lock',
  recallFinishesBeforeRememberLock, 120_000);

async function remembersAfterEarlierRecallTurn(activity: 'report' | 'stop') {
  const test = await recallBackend(true, true);
  test.deployment.remove();
  await test.write('pinned', factText, true);
  await test.setup.runner.run(test.projection);
  await test.start();
  memoryClock();
  const query = { scopeId };
  const first = page.parse(await test.native.recall(threadId, query, {}, 'call_memory_recall'));
  expect(first.result.structuredContent.facts[0]?.text).toBe(factText);
  test.finish();
  async function completed() {
    const chat = await readChatFacts(test.setup.nats.store, 'test', 'chat', test.turnId);
    expect(chat.turnEnded).toBe(true);
  }
  await vi.waitFor(completed);
  const next = await test.admit();
  await next.start();
  const originalQuery = test.setup.db.query.bind(test.setup.db);
  let reported = false;
  let reportSaved = false;
  async function reportDuringFinalQuery(...parameters: Parameters<typeof originalQuery>) {
    const result = await originalQuery(...parameters);
    const finalQuery = String(parameters[0]).includes('projection_generations');
    if (test.wire.executing && !reported && finalQuery) {
      reported = true;
      const data = { conversationId: 'chat', turnId: next.turnId,
        utterance: 'Checking your saved facts.' };
      await test.setup.append('conversation-chat', 'agent.reasoning_summarised', data);
      reportSaved = true;
      if (activity === 'stop') {
        const stop = { conversationId: 'chat', turnId: next.turnId, requestedBy: 'alice' };
        await test.setup.append('conversation-chat', 'agent.turn_stop_requested', stop);
      }
    }
    return result;
  }
  const queries = vi.spyOn(test.setup.db, 'query');
  queries.mockImplementation(reportDuringFinalQuery);
  const refusals = vi.spyOn(refusalLog, 'logMemoryToolRefusal');
  test.wire.statuses.length = 0;
  const response = await test.native.recall(threadId, query, {}, 'call_memory_recall');
  expect(reported).toBe(true);
  expect(reportSaved).toBe(true);
  if (activity === 'stop') {
    expect(test.wire.statuses).toEqual([200, 403]);
    expect(response).not.toHaveProperty('result.structuredContent');
    expect(JSON.stringify(response)).not.toContain(factText);
    return;
  }
  expect(refusals).not.toHaveBeenCalled();
  expect(test.wire.statuses).toEqual([200, 200]);
  const recalled = page.parse(response);
  expect(recalled.result.structuredContent.facts[0]?.text).toBe(factText);
  const args = personalRememberArguments(recalled.result.structuredContent.recallProof,
    'remember-after-recall-turn');
  const pinnedReference = { scopeId, memoryId: 'pinned', revision: 1 };
  args.dependsOn.push(pinnedReference);
  const saved = await test.native.call(threadId, 'remember', args);
  expect(saved).toMatchObject({ result: { structuredContent: { outcome: 'saved', scopeId } } });
  await test.setup.runner.run(test.projection);
  expect(await memoryScreenFacts(test)).toContain(args.text);
}
it.each(['report', 'stop'] as const)(
  'checks Recall before Remember when a %s arrives during its final query in the next turn',
  remembersAfterEarlierRecallTurn, 120_000);

async function changeRememberAccess(test: Awaited<ReturnType<typeof recallBackend>>,
  change: 'grant' | 'policy') {
  if (change === 'policy') {
    const data = { serverId: 'memory', unpublishedBy: 'alice' };
    await test.setup.append('mcp-memory', 'mcp.server_unpublished', data);
    return;
  }
  const subject = grantStream('memory_write', scopeId);
  const grant = { resourceType: 'memory_write', resourceId: scopeId,
    granteeKind: 'assistant', granteeId: 'assistant' };
  const revocation = { ...grant, revokedBy: 'alice' };
  const restoration = { ...grant, grantedBy: 'alice' };
  await test.setup.append(subject, 'grant.revoked', revocation);
  await test.setup.append(subject, 'grant.given', restoration);
}

async function refusesChangedRememberAccess(change: 'grant' | 'policy') {
  const test = await recallBackend(true, true);
  await test.start();
  memoryClock();
  const query = { scopeId };
  const reply = await test.native.recall(threadId, query);
  const recalled = page.parse(reply);
  const args = personalRememberArguments(recalled.result.structuredContent.recallProof,
    'restored-write-grant');
  const originalAppend = test.setup.nats.store.append.bind(test.setup.nats.store);
  let changed = false;
  async function changeBeforeAppend(...parameters: Parameters<typeof originalAppend>) {
    const written = memoryWrittenEventSchema.safeParse(parameters[0].event);
    if (written.success && written.data.principal?.kind === 'agent') {
      changed = true;
      await changeRememberAccess(test, change);
    }
    return originalAppend(...parameters);
  }
  const appends = vi.spyOn(test.setup.nats.store, 'append');
  appends.mockImplementation(changeBeforeAppend);
  const before = await test.setup.nats.store.head(`scope-${scopeId}`);
  const response = await test.native.call(threadId, 'remember', args);
  expect(changed).toBe(true);
  expect(response).not.toHaveProperty('result.structuredContent');
  const after = await test.setup.nats.store.head(`scope-${scopeId}`);
  expect(after).toBe(before);
}

it.each(['grant', 'policy'] as const)('refuses Remember when %s changes before the append',
  refusesChangedRememberAccess, 120_000);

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
  let args: MemoryFields = { scopeId: otherScope };
  if (operation === 'remember') {
    const own = page.parse(await test.native.recall(threadId, { scopeId }));
    args = { scopeId: otherScope, commandId: 'foreign', text: 'Private to Bob', kind: 'fact',
      pinned: false, expiresAt: null, sources: [],
      dependsOn: [{ scopeId, memoryId: 'garden', revision: 1 }],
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
  const before = page.parse(await test.native.recall(threadId, { scopeId }));
  expect(before.result.structuredContent.facts[0]?.text).toBe(factText);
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
  let args: MemoryFields = target;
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

async function refusesUnpreparedPersonalRemember() {
  const test = await recallBackend(true, true);
  await test.start();
  memoryClock();
  const recalled = page.parse(await test.native.recall(threadId, { scopeId }));
  const args = { scopeId, commandId: 'unprepared-remember', text: 'A new private fact.',
    kind: 'fact', pinned: false, expiresAt: null, sources: [],
    dependsOn: [{ scopeId, memoryId: 'garden', revision: 1 }],
    recallProof: recalled.result.structuredContent.recallProof };
  const metadata = { threadId, callId: 'unprepared-call',
    'io.modelcontextprotocol/protocolVersion': '2026-07-28',
    'io.modelcontextprotocol/clientCapabilities': {} };
  const body = { jsonrpc: '2.0', id: 1, method: 'tools/call', params: {
    name: 'remember', arguments: args, _meta: metadata } };
  const headers = { 'content-type': 'application/json', 'mcp-method': 'tools/call',
    'mcp-name': 'remember', 'mcp-protocol-version': '2026-07-28' };
  const parsed = parseMemoryRequest(JSON.stringify(body), headers);
  const policy = await readToolPolicy(test.setup.nats.store, 'test', 'memory');
  const dispatch = { permitDigest: 'a'.repeat(64), backendGeneration: 'memory-instance',
    schemaDigest: policy.catalogue!.schemaDigest, policyRevision: policy.policyRevision };
  const claims = { silo: 'test', requester: 'alice', assistant: 'assistant', computer: 'computer',
    generation: 1, conversation: 'chat', turn: test.turnId, thread: threadId,
    operation: 'remember', scopes: [scopeId], contentAccess: 'private',
    bodyDigest: parsed.bodyDigest, callId: metadata.callId, requestId: randomUUID(),
    contextPosition: 0, dispatch };
  const token = await test.setup.tokens.memoryContext(claims, Date.now() + 2000);
  function isMemory(candidate: typeof test.setup.options.mcpRoutes[number]) {
    return candidate.serverId === 'memory';
  }
  const route = test.setup.options.mcpRoutes.find(isMemory);
  if (!route) throw new Error('Missing Memory backend');
  const before = await test.setup.nats.store.head(`scope-${scopeId}`);
  const request = { method: 'POST', headers: { ...headers, 'x-memory-context': token },
    body: JSON.stringify(body) };
  const response = await fetch(`http://${route.upstream}/mcp/memory/server`, request);
  expect(response.status).toBe(403);
  expect(await test.setup.nats.store.head(`scope-${scopeId}`)).toBe(before);
}
it('requires one-use history preparation for a personal Remember even with a valid signed pass',
  refusesUnpreparedPersonalRemember, 120_000);

async function recallsWithLongInstallationHistory(eventCount: number) {
  const test = await recallBackend(true, true);
  test.deployment.remove();
  await seedMemoryHistory(test.memory.store, test.setup.nats.seed.bind(test.setup.nats), eventCount);
  // Build the catalogue once, as installation does before accepting turns.
  await readToolPolicy(test.memory.store, 'test', 'memory');
  const timing = initialMemoryTiming(test.memory, false);
  await timing.measure('prepare', test.start);
  test.finish();
  async function completed() {
    const chat = await readChatFacts(test.setup.nats.store, 'test', 'chat', test.turnId);
    expect(chat.turnEnded).toBe(true);
  }
  await vi.waitFor(completed);
  const next = await test.admit();
  await timing.measure('prepare', next.start);
  async function recall() {
    return test.native.recall(threadId, { scopeId });
  }
  const started = performance.now();
  const response = await timing.measure('signed', recall);
  expect(performance.now() - started).toBeLessThan(2000);
  const recalled = page.parse(response);
  expect(recalled.result.structuredContent.facts[0]?.text).toBe(factText);
}
it.each([1500, 4000])('returns Recall in a separate turn with %i installation events',
  recallsWithLongInstallationHistory, 120_000);
