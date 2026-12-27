/** @file Exercise private Memory reads and writes through a personal assistant. */

import '../../support/memory/delivery/observation/process.ts';
import '../../support/memory/delivery/observation/socket.ts';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { expect, it, vi } from 'vitest';
import { z } from 'zod';
import Fastify from 'fastify';

import { grantStream } from '@opencrane/authz/members';
import { encodeSession } from '@opencrane/auth-sessions';
import { parseMemoryRequest } from '@opencrane/tools-mcp-policy';
import { readToolPolicy } from '@opencrane/tools-review/choices';
import { memoryWrittenEventSchema } from '@opencrane/events-memory-records';
import { memoryScopeId } from '@opencrane/projections-memory-key-custody';
import type { Db } from '@opencrane/projections/db';
import { testAuthConfig } from '@opencrane/auth-fixture';
import { readChatFacts } from '@opencrane/conversations-history-summary';
import * as refusalLog from '@opencrane/memory-operations/operations';
import * as memoryContext from '@opencrane/models-decisions-memory/context';

import { seedMemoryHistory } from '../../support/memory/facts/memory-history-seed.ts';
import { initialMemoryTiming } from '../../support/memory/timing/initial-memory-timing.ts';
import type { MemoryFields } from '../../../../../tests/fixtures/computer/src/memory/mcp.types.ts';
import { registerMemoryReads } from '../../../src/memory/routes.ts';
import {
  recallBackend, factText, scopeId, threadId,
} from '../../support/memory/delivery/recall-backend.ts';
import { memoryClock } from '../../support/memory/timing/memory-clock.ts';
import { AccessRole, ActorId, SharedEvent } from '../../conversations/examples.ts';
import { NativeTool } from '../tools/native-examples.ts';
import { ContextExample } from '../context/examples.ts';
import { DeliveryExample } from './examples.ts';

const fact = z.object({ memoryId: z.string(), revision: z.number(), text: z.string() });
const content = z.object({ scopeId: z.string(), facts: z.array(fact), recallProof: z.string() });
const result = z.object({ structuredContent: content });
const page = z.object({ result });
const memoryPage = z.object({ facts: z.array(fact) });

/** Prepare a personal change using the proof supplied by Recall. */
function personalRememberArguments(recallProof: string, commandId: string)
{
  const dependsOn = [{ scopeId, memoryId: 'garden', revision: 1 }];
  return { scopeId, commandId, text: 'I prefer the summer garden.',
    kind: DeliveryExample.Fact, pinned: false, expiresAt: null, sources: [], dependsOn, recallProof };
}

/** Accept the first save with proof that the scope was empty. */
async function savesFirstFactAfterEmptyRecall()
{
  const test = await recallBackend(true, true, false);
  await test.start();
  const reply = await test.native.recall(threadId, { scopeId });
  const recalled = page.parse(reply).result.structuredContent;
  const factsCheck = expect(recalled.facts);
  factsCheck.toEqual([]);
  const args = personalRememberArguments(recalled.recallProof, 'first-personal-fact');
  args.dependsOn = [];
  const saved = await test.native.call(threadId, NativeTool.Remember, args);
  const savedCheck = expect(saved);
  savedCheck.toMatchObject({ result: { structuredContent: { outcome: DeliveryExample.Saved, scopeId } } });
  await test.setup.runner.run(test.projection);
  const visible = await memoryScreenFacts(test);
  const reloaded = memoryPage.parse(JSON.parse(visible));
  const factsCheckAgain = expect(reloaded.facts);
  factsCheckAgain.toEqual([expect.objectContaining({ text: args.text })]);
}
it('saves the first assistant fact after checked empty Recall and reloads it through Memory',
  savesFirstFactAfterEmptyRecall, 120_000);

/** Withhold a change when no earlier Recall supports it. */
async function refusesMissingLoadedEvidence()
{
  const test = await recallBackend(true, true);
  await test.start();
  const reply = await test.native.recall(threadId, { scopeId });
  const recalled = page.parse(reply).result.structuredContent;
  assert.equal(recalled.facts.length, 1);
  const args = personalRememberArguments(recalled.recallProof, 'missing-loaded-evidence');
  args.dependsOn = [];
  const saved = await test.native.call(threadId, NativeTool.Remember, args);
  const savedCheck = expect(saved);
  savedCheck.not.toHaveProperty('result.structuredContent');
  await test.setup.runner.run(test.projection);
  const visible = await memoryScreenFacts(test);
  const reloaded = memoryPage.parse(JSON.parse(visible));
  const factsCheck = expect(reloaded.facts);
  factsCheck.toEqual([expect.objectContaining({ text: factText })]);
}
it('refuses empty dependencies when Recall loaded a personal fact',
  refusesMissingLoadedEvidence, 120_000);

/** Follow a private save through the gateway into the member’s visible Memory. */
async function personalToolsSaveToMemory()
{
  const test = await recallBackend(true, true);
  test.deployment.remove();
  await test.start();
  let remembering = false;
  let fullScopeReadAfterAdmission = false;
  let writeGrantReads = 0;
  const writeGrantSubject = grantStream(DeliveryExample.Write, scopeId);
  const grantPosition = await test.setup.nats.store.head(writeGrantSubject);
  const writeReadStarts: number[] = [];
  const originalRead = test.setup.nats.store.readStream.bind(test.setup.nats.store);
  async function* rejectHistoryInShortCheck(...args: Parameters<typeof originalRead>)
  {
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
    if (subject === DeliveryExample.Conversation && from === 1 && deadline !== undefined
      && deadline - performance.now() <= 2000) {
      throw new Error('Conversation history was read inside the short access check');
    }
    yield* originalRead(...args);
  }
  const reads = vi.spyOn(test.setup.nats.store, 'readStream');
  reads.mockImplementation(rejectHistoryInShortCheck);
  const query = { scopeId, query: 'garden' };
  const recalled = page.parse(await test.native.recall(threadId, query)).result.structuredContent;
  assert.equal(recalled.scopeId, scopeId);
  const factsCheck = expect(recalled.facts);
  factsCheck.toEqual([expect.objectContaining({ text: factText })]);
  const args = personalRememberArguments(recalled.recallProof, 'personal-remember');
  remembering = true;
  const saved = await test.native.call(threadId, NativeTool.Remember, args);
  remembering = false;
  assert.equal(fullScopeReadAfterAdmission, false);
  assert.equal(writeGrantReads, 1);
  const writeReadStartsCheck = expect(writeReadStarts);
  writeReadStartsCheck.toEqual([grantPosition + 1]);
  const savedCheck = expect(saved);
  savedCheck.toMatchObject({ result: { structuredContent: { outcome: DeliveryExample.Saved, scopeId } } });
  await test.setup.runner.run(test.projection);
  const visible = await memoryScreenFacts(test);
  const visibleCheck = expect(visible);
  visibleCheck.toContain(args.text);
}

it('offers personal Recall and Remember and saves a fact visible through the Memory screen API',
  personalToolsSaveToMemory, 120_000);

/** Keep a long policy history out of repeated access checks. */
async function remembersWithoutRepeatedPolicyHistory()
{
  const test = await recallBackend(true, true);
  await test.start();
  const clock = memoryClock();
  const recalled = page.parse(await test.native.recall(threadId, { scopeId }));
  const args = personalRememberArguments(recalled.result.structuredContent.recallProof,
    'remember-policy-read');
  const policy = await readToolPolicy(test.setup.nats.store, 'test', DeliveryExample.Server);
  const originalRead = test.setup.nats.store.readStream.bind(test.setup.nats.store);
  let policyReads = 0;
  const policyReadStarts: number[] = [];
  async function* measuredRead(...parameters: Parameters<typeof originalRead>)
  {
    const [subject, from = 1] = parameters;
    const policyRead = test.wire.executing && subject === DeliveryExample.Catalogue;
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
  const response = await test.native.call(threadId, NativeTool.Remember, args);
  const responseCheck = expect(response);
  responseCheck.toMatchObject({ result: { structuredContent: { outcome: DeliveryExample.Saved,
    scopeId } } });
  assert.equal(policyReads, 1);
  const policyReadStartsCheck = expect(policyReadStarts);
  policyReadStartsCheck.toEqual([policy.sequence + 1]);
  await test.setup.runner.run(test.projection);
  const memoryScreenFactsCheck = expect(await memoryScreenFacts(test));
  memoryScreenFactsCheck.toContain(args.text);
}
it('keeps one incremental policy read throughout the original Remember access check',
  remembersWithoutRepeatedPolicyHistory, 120_000);

/** Check the deadline before acknowledging the write. */
async function confirmsSavedRememberBeforeExpiry()
{
  const test = await recallBackend(true, true);
  await test.start();
  const clock = memoryClock();
  const recalled = page.parse(await test.native.recall(threadId, { scopeId }));
  const args = personalRememberArguments(recalled.result.structuredContent.recallProof,
    'remember-final-confirmation');
  const readRights = memoryContext.memoryRights;

  /** Charge admission and confirmation against the original signed deadline. */
  async function measuredRights(...parameters: Parameters<typeof readRights>)
  {
    const rights = await readRights(...parameters);
    if (parameters[3].input?.operation !== NativeTool.Remember)
      return rights;
    const remaining = parameters[4] - performance.now();
    const admissionCost = Math.ceil(remaining * 0.6);
    const confirmationCost = Math.ceil(remaining * 0.085);
    // Model the measured work while keeping the original signed deadline.
    clock.advance(admissionCost);

    /** Advance the clock for a single permission confirmation. */
    async function confirm()
    {
      clock.advance(confirmationCost);
      return rights.confirm();
    }
    return { ...rights, confirm };
  }
  const checks = vi.spyOn(memoryContext, 'memoryRights');
  checks.mockImplementation(measuredRights);
  const response = await test.native.call(threadId, NativeTool.Remember, args);
  await test.setup.runner.run(test.projection);
  const memoryScreenFactsCheck = expect(await memoryScreenFacts(test));
  memoryScreenFactsCheck.toContain(args.text);
  const responseCheck = expect(response);
  responseCheck.toMatchObject({ result: { structuredContent: { outcome: DeliveryExample.Saved,
    scopeId } } });
}
it('returns the saved Remember receipt within the original window after checking the final turn',
  confirmsSavedRememberBeforeExpiry, 120_000);

/** Include actual write time when confirming a new fact. */
async function confirmsRememberWithMeasuredWriteCosts()
{
  const test = await recallBackend(true, true);
  await test.start();
  const clock = memoryClock();
  const recalled = page.parse(await test.native.recall(threadId, { scopeId }));
  const args = personalRememberArguments(recalled.result.structuredContent.recallProof,
    'remember-measured-write');
  const readRights = memoryContext.memoryRights;
  let confirmations = 0;

  /** Model the measured cost of each check without replacing the permission decision. */
  async function measuredRights(...parameters: Parameters<typeof readRights>)
  {
    const rights = await readRights(...parameters);
    if (parameters[3].input?.operation !== NativeTool.Remember)
      return rights;
    // Cover the 705 ms signed check and the repeated final checks seen on the dev stack.
    clock.advance(705);

    /** Count and time every confirmation required before returning the saved receipt. */
    async function confirm()
    {
      confirmations += 1;
      clock.advance(550);
      return rights.confirm();
    }
    return { ...rights, confirm };
  }
  const checks = vi.spyOn(memoryContext, 'memoryRights');
  checks.mockImplementation(measuredRights);
  const response = await test.native.call(threadId, NativeTool.Remember, args);
  assert.equal(confirmations, 3);
  const responseCheck = expect(response);
  responseCheck.toMatchObject({ result: { structuredContent: { outcome: DeliveryExample.Saved,
    scopeId } } });
  await test.setup.runner.run(test.projection);
  const memoryScreenFactsCheck = expect(await memoryScreenFacts(test));
  memoryScreenFactsCheck.toContain(args.text);
}
it('confirms Remember with the measured admission and final-check costs',
  confirmsRememberWithMeasuredWriteCosts, 120_000);

/** Require all Recall queries to finish before Remember takes the lock. */
async function recallFinishesBeforeRememberLock()
{
  const test = await recallBackend(true, true);
  await test.start();
  memoryClock();
  const queries = vi.spyOn(test.memory.db, 'query');
  const pendingRead = 'incomplete';

  /** Observe unfinished reads without changing the database query signature. */
  function assertReadsFinished()
  {
    for (const read of queries.mock.settledResults)
      assert.notEqual(read.type, pendingRead);
  }
  const lock = test.memory.db.lock!.bind(test.memory.db);

  /** Observe when a write acquires the command lock. */
  async function trackedLock<Result>(name: string,
    work: (database: Db) => Promise<Result>,
    options?: Parameters<NonNullable<Db['lock']>>[2]): Promise<Result>
  {
    assertReadsFinished();
    return lock(name, work, options);
  }
  const locks = vi.spyOn(test.memory.db, 'lock');
  locks.mockImplementation(trackedLock);
  const recalled = page.parse(await test.native.recall(threadId, { scopeId }));
  assertReadsFinished();
  const locksCheck = expect(locks);
  locksCheck.not.toHaveBeenCalled();
  const args = personalRememberArguments(recalled.result.structuredContent.recallProof,
    'remember-after-released-recall');
  const response = await test.native.call(threadId, NativeTool.Remember, args);
  const responseCheck = expect(response);
  responseCheck.toMatchObject({ result: { structuredContent: { outcome: DeliveryExample.Saved,
    scopeId } } });
  assert.equal(locks.mock.calls.length, 1);
}
it('finishes Recall database reads before acquiring the only Remember command lock',
  recallFinishesBeforeRememberLock, 120_000);

/** Do not use a previous turn’s report as proof for this turn. */
async function remembersAfterEarlierRecallTurn(activity: typeof DeliveryExample.Report | typeof DeliveryExample.Stop)
{
  const test = await recallBackend(true, true);
  test.deployment.remove();
  await test.write('pinned', factText, true);
  await test.setup.runner.run(test.projection);
  await test.start();
  memoryClock();
  const query = { scopeId };
  const first = page.parse(await test.native.recall(threadId, query, {}, 'call_memory_recall'));
  assert.equal(first.result.structuredContent.facts[0]?.text, factText);
  test.finish();

  /** Wait for the original turn to end before starting a new request. */
  async function completed()
  {
    const chat = await readChatFacts(test.setup.nats.store, 'test', ContextExample.ChatId, test.turnId);
    assert.equal(chat.turnEnded, true);
  }
  await vi.waitFor(completed);
  const next = await test.admit();
  await next.start();
  const originalQuery = test.setup.db.query.bind(test.setup.db);
  let reported = false;
  let reportSaved = false;

  /** Append a report during the final generation check and forward the original deadline. */
  async function reportDuringFinalQuery<Arguments extends Parameters<Db['query']>>(
    ...parameters: Arguments
  )
  {
    const result = await originalQuery.apply(test.setup.db, parameters);
    const statement = parameters[0];
    const finalQuery = statement.includes('projection_generations');
    if (test.wire.executing && !reported && finalQuery) {
      reported = true;
      const data = { conversationId: ContextExample.ChatId, turnId: next.turnId,
        utterance: 'Checking your saved facts.' };
      await test.setup.append(DeliveryExample.Conversation, 'agent.reasoning_summarised', data);
      reportSaved = true;
      if (activity === DeliveryExample.Stop) {
        const stop = { conversationId: ContextExample.ChatId, turnId: next.turnId,
          requestedBy: ActorId.Alice };
        await test.setup.append(DeliveryExample.Conversation, 'agent.turn_stop_requested', stop);
      }
    }
    return result;
  }
  const queries = vi.spyOn(test.setup.db, 'query');
  queries.mockImplementation(reportDuringFinalQuery);
  const refusals = vi.spyOn(refusalLog, 'logMemoryToolRefusal');
  test.wire.statuses.length = 0;
  const response = await test.native.recall(threadId, query, {}, 'call_memory_recall');
  assert.equal(reported, true);
  assert.equal(reportSaved, true);
  if (activity === DeliveryExample.Stop) {
    const statusesCheck = expect(test.wire.statuses);
    statusesCheck.toEqual([200, 403]);
    const responseCheck = expect(response);
    responseCheck.not.toHaveProperty('result.structuredContent');
    const stringifyCheck = expect(JSON.stringify(response));
    stringifyCheck.not.toContain(factText);
    return;
  }
  const refusalsCheck = expect(refusals);
  refusalsCheck.not.toHaveBeenCalled();
  const statusesCheck = expect(test.wire.statuses);
  statusesCheck.toEqual([200, 200]);
  const recalled = page.parse(response);
  assert.equal(recalled.result.structuredContent.facts[0]?.text, factText);
  const args = personalRememberArguments(recalled.result.structuredContent.recallProof,
    'remember-after-recall-turn');
  const pinnedReference = { scopeId, memoryId: 'pinned', revision: 1 };
  args.dependsOn.push(pinnedReference);
  const saved = await test.native.call(threadId, NativeTool.Remember, args);
  const savedCheck = expect(saved);
  savedCheck.toMatchObject({ result: { structuredContent: { outcome: DeliveryExample.Saved, scopeId } } });
  await test.setup.runner.run(test.projection);
  const memoryScreenFactsCheck = expect(await memoryScreenFacts(test));
  memoryScreenFactsCheck.toContain(args.text);
}
it.each([DeliveryExample.Report, DeliveryExample.Stop] as const)(
  'checks Recall before Remember when a %s arrives during its final query in the next turn',
  remembersAfterEarlierRecallTurn, 120_000);

/** Change the selected caller or grant while a save is in progress. */
async function changeRememberAccess(test: Awaited<ReturnType<typeof recallBackend>>,
  change: typeof DeliveryExample.Grant | typeof DeliveryExample.Policy)
{
  if (change === DeliveryExample.Policy) {
    const data = { serverId: DeliveryExample.Server, unpublishedBy: ActorId.Alice };
    await test.setup.append(DeliveryExample.Catalogue, 'mcp.server_unpublished', data);
    return;
  }
  const subject = grantStream(DeliveryExample.Write, scopeId);
  const grant = { resourceType: DeliveryExample.Write, resourceId: scopeId,
    granteeKind: NativeTool.Assistant, granteeId: NativeTool.Assistant };
  const revocation = { ...grant, revokedBy: ActorId.Alice };
  const restoration = { ...grant, grantedBy: ActorId.Alice };
  await test.setup.append(subject, 'grant.revoked', revocation);
  await test.setup.append(subject, SharedEvent.GrantGiven, restoration);
}

/** Refuse a save after the requester loses access. */
async function refusesChangedRememberAccess(change: typeof DeliveryExample.Grant | typeof DeliveryExample.Policy)
{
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

  /** Change the grant or policy as soon as the assistant attempts a write. */
  async function changeBeforeAppend(...parameters: Parameters<typeof originalAppend>)
  {
    const written = memoryWrittenEventSchema.safeParse(parameters[0].event);
    if (written.success && written.data.principal?.kind === DeliveryExample.Agent) {
      changed = true;
      await changeRememberAccess(test, change);
    }
    return originalAppend(...parameters);
  }
  const appends = vi.spyOn(test.setup.nats.store, 'append');
  appends.mockImplementation(changeBeforeAppend);
  const before = await test.setup.nats.store.head(`scope-${scopeId}`);
  const response = await test.native.call(threadId, NativeTool.Remember, args);
  assert.equal(changed, true);
  const responseCheck = expect(response);
  responseCheck.not.toHaveProperty('result.structuredContent');
  const after = await test.setup.nats.store.head(`scope-${scopeId}`);
  assert.equal(after, before);
}

it.each([DeliveryExample.Grant, DeliveryExample.Policy] as const)('refuses Remember when %s changes before the append',
  refusesChangedRememberAccess, 120_000);

/** Protect another person’s facts even when the caller holds both grants. */
async function refusesOtherPerson(operation: typeof NativeTool.Recall | typeof NativeTool.Remember)
{
  const test = await recallBackend(true, true);
  await test.start();
  const otherScope = memoryScopeId('test', NativeTool.Person, ActorId.Bob);
  await test.write('foreign-fact', 'Private to Bob', false, ActorId.Bob);
  await test.setup.runner.run(test.projection);
  for (const resourceType of [DeliveryExample.Read, DeliveryExample.Write]) {
    for (const [granteeKind, granteeId] of [[AccessRole.Member, ActorId.Alice], [NativeTool.Assistant,
      NativeTool.Assistant]]) {
      const grant = { resourceType, resourceId: otherScope, granteeKind, granteeId,
        grantedBy: ActorId.Alice };
      const event = await test.setup.append(grantStream(resourceType, otherScope),
        SharedEvent.GrantGiven, grant);
      await test.setup.auth.handler.handle(event, test.setup.db);
    }
  }
  let args: MemoryFields = { scopeId: otherScope };
  if (operation === NativeTool.Remember) {
    const own = page.parse(await test.native.recall(threadId, { scopeId }));
    args = { scopeId: otherScope, commandId: DeliveryExample.Foreign, text: 'Private to Bob',
      kind: DeliveryExample.Fact,
      pinned: false, expiresAt: null, sources: [],
      dependsOn: [{ scopeId, memoryId: 'garden', revision: 1 }],
      recallProof: own.result.structuredContent.recallProof };
  }
  const before = await test.setup.nats.store.head(`scope-${otherScope}`);
  const response = await test.native.call(threadId, operation, args);
  const responseCheck = expect(response);
  responseCheck.not.toHaveProperty('result.structuredContent');
  assert.equal(await test.setup.nats.store.head(`scope-${otherScope}`), before);
}
it.each([NativeTool.Recall, NativeTool.Remember] as const)('refuses another member’s personal scope for %s',
  refusesOtherPerson, 120_000);

/** Refuse reads as soon as the member loses the personal grant. */
async function refusesRemovedGrant()
{
  const test = await recallBackend(true, true);
  await test.start();
  const before = page.parse(await test.native.recall(threadId, { scopeId }));
  assert.equal(before.result.structuredContent.facts[0]?.text, factText);
  const data = { resourceType: DeliveryExample.Read, resourceId: scopeId,
    granteeKind: NativeTool.Assistant, granteeId: NativeTool.Assistant, revokedBy: ActorId.Alice };
  await test.setup.append(grantStream(DeliveryExample.Read, scopeId), 'grant.revoked', data);
  const started = performance.now();
  const response = await test.native.recall(threadId, { scopeId });
  assert.ok(performance.now() - started < 2000);
  const responseCheck = expect(response);
  responseCheck.not.toHaveProperty('result.structuredContent');
  const stringifyCheck = expect(JSON.stringify(response));
  stringifyCheck.not.toContain(factText);
}
it('refuses a removed personal read grant within the existing two-second limit',
  refusesRemovedGrant, 120_000);

/** Read the signed-in member’s facts using the same route as the Memory screen. */
async function memoryScreenFacts(test: Awaited<ReturnType<typeof recallBackend>>)
{
  const app = Fastify();
  const config = testAuthConfig({ expectedOrgId: 'org-acme' });
  registerMemoryReads(app, config, test.memory);
  try {
    const session = { sub: 'idp-alice', orgId: 'org-acme', roles: [ActorId.Owner],
      authTime: 1790856000, exp: 2000000000 };
    const headers = { cookie: `${config.cookieName}=${encodeSession(config, session)}` };
    const url = `/api/memory/${scopeId}/facts`;
    const response = await app.inject({ method: 'GET', url, headers });
    assert.equal(response.statusCode, 200);
    return response.body;
  } finally {
    await app.close();
  }
}

/** Confirm that changing a loaded fact also updates the member’s Memory screen. */
async function changesLoadedPersonalFact(operation: typeof NativeTool.Correct | typeof NativeTool.Forget)
{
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
  if (operation === NativeTool.Correct) {
    args = { ...target, text: 'I now walk to the summer garden.', kind: DeliveryExample.Fact,
      pinned: false, expiresAt: null, dependsOn: [] };
  }
  const response = await test.native.call(threadId, operation, args);
  const outcome = DeliveryExample.Accepted;
  const responseCheck = expect(response);
  responseCheck.toMatchObject({ result: { structuredContent: { outcome, scopeId } } });
  await test.setup.runner.run(test.projection);
  const visible = await memoryScreenFacts(test);
  const visibleCheck = expect(visible);
  visibleCheck.not.toContain(factText);
  if (operation === NativeTool.Correct) {
    const visibleCheck = expect(visible);
    visibleCheck.toContain('I now walk to the summer garden.');
  }
}
it.each([NativeTool.Correct, NativeTool.Forget] as const)('delivers personal %s and updates the Memory screen API',
  changesLoadedPersonalFact, 120_000);

/** Reject a signed Remember call that skipped the one-use history check. */
async function refusesUnpreparedPersonalRemember()
{
  const test = await recallBackend(true, true);
  await test.start();
  memoryClock();
  const recalled = page.parse(await test.native.recall(threadId, { scopeId }));
  const args = { scopeId, commandId: 'unprepared-remember', text: 'A new private fact.',
    kind: DeliveryExample.Fact, pinned: false, expiresAt: null, sources: [],
    dependsOn: [{ scopeId, memoryId: 'garden', revision: 1 }],
    recallProof: recalled.result.structuredContent.recallProof };
  const metadata = { threadId, callId: 'unprepared-call',
    'io.modelcontextprotocol/protocolVersion': '2026-07-28',
    'io.modelcontextprotocol/clientCapabilities': {} };
  const body = { jsonrpc: '2.0', id: 1, method: 'tools/call', params: {
    name: NativeTool.Remember, arguments: args, _meta: metadata } };
  const headers = { 'content-type': 'application/json', 'mcp-method': 'tools/call',
    'mcp-name': NativeTool.Remember, 'mcp-protocol-version': '2026-07-28' };
  const parsed = parseMemoryRequest(JSON.stringify(body), headers);
  const policy = await readToolPolicy(test.setup.nats.store, 'test', DeliveryExample.Server);
  const dispatch = { permitDigest: 'a'.repeat(64), backendGeneration: 'memory-instance',
    schemaDigest: policy.catalogue!.schemaDigest, policyRevision: policy.policyRevision };
  const claims = { silo: 'test', requester: ActorId.Alice, assistant: NativeTool.Assistant,
    computer: 'computer',
    generation: 1, conversation: ContextExample.ChatId, turn: test.turnId, thread: threadId,
    operation: NativeTool.Remember, scopes: [scopeId], contentAccess: 'private',
    bodyDigest: parsed.bodyDigest, callId: metadata.callId, requestId: randomUUID(),
    contextPosition: 0, dispatch };
  const token = await test.setup.tokens.memoryContext(claims, Date.now() + 2000);

  /** Locate the test deployment that handles personal Memory requests. */
  function isMemory(candidate: typeof test.setup.options.mcpRoutes[number])
  {
    return candidate.serverId === DeliveryExample.Server;
  }
  const route = test.setup.options.mcpRoutes.find(isMemory);
  if (!route)
    throw new Error('Missing Memory backend');
  const before = await test.setup.nats.store.head(`scope-${scopeId}`);
  const request = { method: 'POST', headers: { ...headers, 'x-memory-context': token },
    body: JSON.stringify(body) };
  const response = await fetch(`http://${route.upstream}/mcp/memory/server`, request);
  assert.equal(response.status, 403);
  assert.equal(await test.setup.nats.store.head(`scope-${scopeId}`), before);
}
it('requires one-use history preparation for a personal Remember even with a valid signed pass',
  refusesUnpreparedPersonalRemember, 120_000);

/** Keep the original Recall deadline after replaying a large installation history. */
async function recallsWithLongInstallationHistory(eventCount: number)
{
  const test = await recallBackend(true, true);
  test.deployment.remove();
  await seedMemoryHistory(test.memory.store, test.setup.nats.seed.bind(test.setup.nats), eventCount);
  // Build the catalogue once, as installation does before accepting turns.
  await readToolPolicy(test.memory.store, 'test', DeliveryExample.Server);
  const timing = initialMemoryTiming(test.memory, false);
  await timing.measure('prepare', test.start);
  test.finish();

  /** Wait for the first turn to finish so the next request cannot share its context. */
  async function completed()
  {
    const chat = await readChatFacts(test.setup.nats.store, 'test', ContextExample.ChatId, test.turnId);
    assert.equal(chat.turnEnded, true);
  }
  await vi.waitFor(completed);
  const next = await test.admit();
  await timing.measure('prepare', next.start);

  /** Ask for the person’s facts using the credentials of the second turn. */
  async function recall()
  {
    return test.native.recall(threadId, { scopeId });
  }
  const started = performance.now();
  const response = await timing.measure('signed', recall);
  assert.ok(performance.now() - started < 2000);
  const recalled = page.parse(response);
  assert.equal(recalled.result.structuredContent.facts[0]?.text, factText);
}
it.each([1500, 4000])('returns Recall in a separate turn with %i installation events',
  recallsWithLongInstallationHistory, 120_000);
