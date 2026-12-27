/** @file Verify saved spending stops, call charges and access through the Server status route. */

import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';

import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { encodeSession } from '@opencrane/auth-sessions';
import { testAuthConfig } from '@opencrane/auth-fixture';
import * as budgetStops from '@opencrane/budgets-stops/turn';
import { history } from '@opencrane/event-store/event-history';
import { connectEventStore } from '@opencrane/event-store/jetstream';
import type { SettlementOutcome } from '@opencrane/events-budgets/settlements';
import { agentTurnStopRequestedDataSchema } from '@opencrane/events-conversations-turns/lifecycle';
import { priceTableId } from '@opencrane/models-pricing';
import { budgetStopHandler } from '@opencrane/models/budget-stop-handler';
import { fixture } from '@opencrane/models-runtime-fixture';
import { conversations } from '@opencrane/projections-conversations-feed';
import { budgetStopStatusSchema } from '@opencrane/protocol-models-budgets';
import type { BudgetStopStatus } from '@opencrane/protocol-models-budgets/types';
import type { BudgetStopState } from '@opencrane/protocol-models-spending/values';

import { buildServer } from '../../../src/server.ts';

type StopReport = Extract<BudgetStopStatus, { status: typeof BudgetStopState.Stopped }>;
type ExpectedCall = Awaited<ReturnType<typeof saveCall>>;

// Independent wire examples keep changed production values visible to these tests.
const Reply = {
  Stopped: 'stopped',
  NotStopped: 'not_stopped',
  Refused: 'refused',
  Applying: 'access_applying',
  Unavailable: 'unavailable',
} as const;
const CallState = {
  Held: 'held',
  PossiblySent: 'possibly_sent',
  Charged: 'charged',
  Released: 'released',
} as const;
const StopParser = { Load: 'load', Work: 'work' } as const;

const testSilo = 'test';
const requester = 'alice';
const organisation = 'org-test';
const chatId = 'conversation';
const assistant = 'assistant';
const payer = 'personal-default';
const member = 'member';
const owner = 'owner';
const participantRoles = [member, 'admin', owner] as const;
const humanAuthor = 'human';
const agentAuthor = 'agent';
const textContent = 'text';
const assistantSession = 'agent_session';
const completedTurn = 'completed';
const lostComputer = 'computer_lost';

const paidModel = 'gpt-6-luna';
const freeTool = 'mcp-zero-cost';
const groupLimit = 'paying_group';
const siloLimit = 'global';
const monthly = 'monthly';
const daily = 'daily';
const bothPeriods = 'both';
const uncertainSettlement = 'unknown';
const neverSent = 'not_dispatched';
const spendingRestriction = 'budget';
const computerStream = 'computer-assistant';
const chatStream = 'conversation-conversation';
const budgetStream = 'budget-test';
const stopRequested = 'agent.turn_stop_requested';
const reserved = 'budget.reserved';
const settledEvent = 'budget.settled';

const missingStopId = 'unknown';
const missingTurn = 'unknown';
const missingStopCase = 'unknown-stop';
const missingStopFailure = 'missing saved stop';
const additionalKey = 'extra';

let setup: Awaited<ReturnType<typeof fixture>>;
let app: ReturnType<typeof buildServer>;
let turnId: string;
const config = testAuthConfig({ expectedOrgId: organisation });

function headers(sub = requester, orgId = organisation)
{
  const session = { sub, orgId, roles: [], authTime: 0,
    exp: Math.floor(Date.now() / 1000) + 3600 };
  return { cookie: `${config.cookieName}=${encodeSession(config, session)}` };
}

function memberId(_silo: string, _issuer: string, sub: string)
{
  return Promise.resolve(sub);
}

function statusServer(store: typeof setup.nats.store)
{
  const chat = { silo: testSilo, store, db: setup.db, binding: setup.binding, feed: { memberId } };
  return buildServer(config, { chat });
}

async function initialise()
{
  setup = undefined!;
  app = undefined!;
  setup = await fixture();
  await setup.runner.initialise(conversations);
  app = statusServer(setup.nats.store);
  await finish('turn');
  turnId = await message();
}

async function close()
{
  vi.restoreAllMocks();
  const currentApp = app;
  app = undefined!;
  await currentApp?.close();
  const currentSetup = setup;
  setup = undefined!;
  await currentSetup?.close();
}
beforeEach(initialise);
afterEach(close);

async function message(conversationId = chatId)
{
  const saved = await setup.append(`conversation-${conversationId}`, 'message.posted', {
    conversationId, authorKind: humanAuthor, authorId: requester,
    utterance: 'Saved conversation prose', contentType: textContent });
  return saved.id;
}

function read(id = turnId, sub = requester, orgId = organisation)
{
  const request = { url: `/api/conversations/conversation/budget-stops?turnId=${id}`,
    headers: headers(sub, orgId) };
  return app.inject(request);
}

function stoppedReport(response: Awaited<ReturnType<typeof read>>): StopReport
{
  const result = budgetStopStatusSchema.parse(response.json());
  assert.equal(result.status, Reply.Stopped);
  return result;
}

async function stop(deliver = true)
{
  await setup.actor.configure({ scope: groupLimit, scopeId: payer,
    ceilingCents: 0, setBy: requester });
  const rows = await history(setup.nats.store, budgetStream, testSilo);
  const event = rows.at(-1)!.event;
  if (deliver) {
    await setup.runner.run(conversations);
    const handler = budgetStopHandler(setup.nats.store, setup.db);
    await handler.handle(event, setup.db);
  }
  return event.id;
}

async function reportsQueuedStop()
{
  const stopId = await stop();
  const response = await read();
  assert.equal(response.statusCode, 200);
  const result = budgetStopStatusSchema.parse(response.json());
  const reportCheck = expect(result);
  reportCheck.toMatchObject({ status: Reply.Stopped, stopId,
    reasons: [{ scope: groupLimit, period: monthly, cause: 'zero_ceiling',
      limitCents: 0, remedy: 'ask_admin' }] });
  if (result.status !== Reply.Stopped)
    throw new Error('Expected stopped');
  const workCheck = expect(result.work);
  workCheck.toContainEqual({ turnId, execution: 'not_started' });
  assert.equal(response.headers['cache-control'], 'no-store');
}
it('reads the saved queued stop with its reason and requester limit', reportsQueuedStop);

async function deliverLatest()
{
  const rows = await history(setup.nats.store, budgetStream, testSilo);
  await setup.runner.run(conversations);
  const handler = budgetStopHandler(setup.nats.store, setup.db);
  await handler.handle(rows.at(-1)!.event, setup.db);
}

async function start(id = turnId, payingGroupId = payer)
{
  await setup.append(computerStream, 'computer.turn_started', {
    assistantId: assistant, computerId: 'computer', conversationId: chatId,
    turnId: id, threadId: id, requesterId: requester, task: 'chat_turn', payingGroupId });
}

async function finish(id = turnId)
{
  await setup.append(computerStream, 'computer.turn_closed', {
    assistantId: assistant, computerId: 'computer', conversationId: chatId,
    turnId: id, requesterId: requester, task: 'chat_turn', status: completedTurn });
}

async function participant(memberId: string, role: string, add = true)
{
  const joined = await setup.append(`member-${memberId}`, 'member.joined', {
    memberId, email: `${memberId}@example.test`, displayName: memberId, role });
  await setup.auth.handler.handle(joined, setup.db);
  if (!add)
    return;
  const added = await setup.append('participation-conversation', 'participant.added', {
    conversationId: chatId, participantId: memberId, addedBy: requester });
  await setup.auth.handler.handle(added, setup.db);
}

async function remove(memberId = requester)
{
  const removed = await setup.append('participation-conversation', 'participant.removed', {
    conversationId: chatId, participantId: memberId, removedBy: requester });
  await setup.auth.handler.handle(removed, setup.db);
}

async function recordUsage(call: Parameters<typeof setup.actor.beginCall>[0])
{
  const permit = await setup.actor.beginCall(call);
  await setup.actor.effect(permit, { inputTokens: 100_000, outputTokens: 100_000 });
  const evidence = await history(setup.nats.store, `effect-${permit}`, testSilo);
  await setup.actor.settleRecorded(permit, evidence.at(-1)!.event.id);
}
const scopes = [groupLimit, assistant, monthly, daily, bothPeriods] as const;

async function reasonsForScope(scope: typeof scopes[number])
{
  if (scope === groupLimit || scope === assistant) {
    const scopeId = scope === assistant ? assistant : payer;
    await setup.actor.configure({ scope, scopeId, ceilingCents: 1, setBy: requester });
  } else {
    const ceilingCents = scope === daily ? 20000 : 1;
    const dailyCeilingCents = scope === monthly ? 2000 : 1;
    await setup.actor.configure({ scope: siloLimit, ceilingCents, dailyCeilingCents,
      defaultPayingGroupId: payer, setBy: requester });
  }
  const call = { model: paidModel, priceTableId, computerId: 'computer',
    assistantId: assistant, requesterId: requester, conversationId: chatId,
    turnId, threadId: turnId, payingGroupId: payer, contextDigest: '0'.repeat(64) };
  await recordUsage(call);
  await assert.rejects(setup.actor.beginCall(call), /spending/u);
  await deliverLatest();
  const response = await read();
  assert.equal(response.statusCode, 200);
  const result = budgetStopStatusSchema.parse(response.json());
  assert.equal(result.status, Reply.Stopped);
  if (result.status !== Reply.Stopped)
    throw new Error('Expected stopped');
  assert.equal(result.reasons.length, scope === bothPeriods ? 2 : 1);
  const now = new Date();
  const monthReset = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
  const dayReset = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));
  for (const reason of result.reasons) {
    const expectedReset = reason.period === daily ? dayReset : monthReset;
    assert.deepEqual(reason, { scope: scope === groupLimit || scope === assistant ? scope : siloLimit,
      period: reason.period, cause: 'limit_reached', resetAt: expectedReset.toISOString(),
      remedy: 'ask_admin_or_wait', limitCents: 1 });
  }
  if (scope === daily)
    assert.equal(result.reasons[0]!.period, daily);
  if (scope === bothPeriods) {
    const periods = result.reasons.map(period);
    assert.deepEqual(periods, [monthly, daily]);
  }
}

function period(reason: StopReport['reasons'][number])
{
  return reason.period;
}
it.each(scopes)('returns the saved %s reasons, reset and remedy', reasonsForScope);

async function checkNotStopped()
{
  const response = await read();
  assert.deepEqual(response.json(), { status: Reply.NotStopped });
}

async function hidesOtherScopes()
{
  await start();
  for (const scope of [groupLimit, assistant]) {
    await setup.actor.configure({ scope, scopeId: 'other', ceilingCents: 0, setBy: requester });
    await deliverLatest();
  }
  await checkNotStopped();
  for (const scope of [groupLimit, assistant]) {
    await setup.actor.configure({ scope, scopeId: 'other', ceilingCents: 1, setBy: requester });
  }
  await setup.actor.configure({ scope: siloLimit, ceilingCents: 1, dailyCeilingCents: 2000,
    defaultPayingGroupId: payer, setBy: requester });
  const call = { model: paidModel, priceTableId, computerId: 'other',
    assistantId: 'other', requesterId: requester, conversationId: 'other', turnId: 'other',
    threadId: 'other', payingGroupId: 'other', contextDigest: '0'.repeat(64) };
  await recordUsage(call);
  await assert.rejects(setup.actor.beginCall(call), /spending/u);
  await deliverLatest();
  await checkNotStopped();
  const next = { ...call, conversationId: chatId, turnId, threadId: turnId,
    assistantId: assistant, payingGroupId: payer };
  await assert.rejects(setup.actor.beginCall(next), /spending/u);
  await deliverLatest();
  const response = await read();
  const result = budgetStopStatusSchema.parse(response.json());
  const reportCheck = expect(result);
  reportCheck.toMatchObject({ reasons: [{ scope: siloLimit }] });
  if (result.status === Reply.Stopped)
    assert.equal(result.reasons.length, 1);
}
it('omits stops belonging to another payer or assistant', hidesOtherScopes);

async function hidesAmountsAndRefusesPrivateTurns()
{
  for (const role of participantRoles)
    await participant(role, role);
  const visible = await message();
  await stop();
  for (const role of participantRoles) {
    const response = await read(visible, role);
    assert.equal(response.statusCode, 200);
    assert.doesNotMatch(response.body, /cents/iu);
    await participant(`outside-${role}`, role, false);
    const outside = await read(visible, `outside-${role}`);
    assert.deepEqual(outside.json(), { status: Reply.Refused });
    assert.equal((await read(visible, `outside-${role}`)).statusCode, 403);
  }
  for (const [id, sub, org] of [[turnId, member, organisation],
    [missingTurn, requester, organisation], [visible, requester, 'foreign-org']]) {
    const response = await read(id, sub, org);
    assert.equal(response.statusCode, 403);
    assert.deepEqual(response.json(), { status: Reply.Refused });
  }
  await remove(member);
  assert.equal((await read(visible, member)).statusCode, 403);
  const agent = await setup.append(chatStream, 'message.posted', {
    conversationId: chatId, authorKind: agentAuthor, authorId: assistant,
    utterance: 'Saved conversation prose', contentType: textContent });
  assert.equal((await read(agent.id)).statusCode, 403);
}
it('limits cents to the author and refuses hidden turns regardless of role',
  hidesAmountsAndRefusesPrivateTurns);

async function reportsWork()
{
  await start();
  await setup.append('conversation-other', 'conversation.created', {
    conversationId: 'other', assistantId: assistant, createdBy: requester, mode: assistantSession });
  await message('other');
  const queued = await message();
  const closedBefore = await message();
  await start(closedBefore);
  await finish(closedBefore);
  await stop();
  const response = await read();
  const reportCheck = expect(stoppedReport(response));
  reportCheck.toMatchObject({ work: [
    { turnId, execution: 'stopping' }, { turnId: queued, execution: 'not_started' }] });
  const closed = await read(closedBefore);
  assert.deepEqual(closed.json(), { status: Reply.NotStopped });
  await finish();
  const finished = await read();
  const finishedCheck = expect(stoppedReport(finished));
  finishedCheck.toMatchObject({ work: [
    { turnId, execution: 'ended' }, { turnId: queued, execution: 'not_started' }] });
}
it('distinguishes running, queued and ended work without changing an earlier close', reportsWork);

async function hidesWorkBeforeLateJoin()
{
  const earlierTurn = turnId;
  await participant('late-member', member);
  const laterTurn = await message();
  const stopId = await stop();
  await setup.append(chatStream, stopRequested, {
    conversationId: chatId, turnId: earlierTurn, reason: spendingRestriction, stopId });
  await setup.append(chatStream, stopRequested, {
    conversationId: chatId, turnId: laterTurn, reason: spendingRestriction, stopId });

  const response = await read(laterTurn, 'late-member');
  assert.equal(response.statusCode, 200);
  const report = stoppedReport(response);
  const reportCheck = expect(report);
  reportCheck.toMatchObject({ work: [{ turnId: laterTurn, execution: 'not_started' }] });
  const visible = report.work;
  const turnIds = visible.map(workTurnId);
  assert.ok(!turnIds.includes(earlierTurn));
}

function workTurnId(work: StopReport['work'][number])
{
  return work.turnId;
}
it('hides saved Stop work from before a participant joined', hidesWorkBeforeLateJoin);

async function rejectsMalformedCallStatus()
{
  await saveCall(callCases[2]!);
  await stopSavedCalls();
  const response = await read();
  const result = budgetStopStatusSchema.parse(response.json());
  if (result.status !== Reply.Stopped)
    throw new Error('Expected stopped');
  const validCall = result.calls[0]!;
  const invalidCalls = [
    { ...validCall, reference: '' },
    { ...validCall, chargedCents: 1.5 },
    { ...validCall, chargedCents: -1 },
    { reference: validCall.reference, status: CallState.Released, heldCents: 1 },
    { ...validCall, extra: true },
  ];
  for (const call of invalidCalls) {
    const candidate = { ...result, calls: [call] };
    const parsed = budgetStopStatusSchema.safeParse(candidate);
    const validity = expect(parsed.success);
    validity.toBe(false);
  }
}
it('rejects empty references, invalid cents, wrong status amounts and extra call fields',
  rejectsMalformedCallStatus);

async function includesChargedCentsForRequester()
{
  const expected = await saveCall(callCases[2]!);
  await stopSavedCalls();
  const response = await read();
  assert.deepEqual(stoppedReport(response).calls, [expected]);
}
it('includes charged cents in the requester reply', includesChargedCentsForRequester);

async function routeRejectsMalformedStop(parser: typeof StopParser[keyof typeof StopParser])
{
  const stopId = await stop();
  await setup.append(chatStream, stopRequested, {
    conversationId: chatId, turnId, reason: spendingRestriction, stopId });
  const validStop = { conversationId: chatId, turnId, reason: spendingRestriction, stopId };
  // Make only the selected route step see bad data so the other parser cannot hide its removal.
  const malformedStop = new Proxy(validStop, {
    ownKeys(target)
    {
      const failure = new Error();
      const stack = failure.stack;
      const isLoadParser = stack?.includes('stopRecord');
      const isWorkParser = stack?.includes('stoppedWork');
      const shouldFail = (parser === StopParser.Load && isLoadParser) ||
        (parser === StopParser.Work && isWorkParser);
      const keys = Reflect.ownKeys(target);
      if (shouldFail)
        return [...keys, additionalKey];
      return keys;
    },
    getOwnPropertyDescriptor(target, property)
    {
      if (property === additionalKey) {
        return { configurable: true, enumerable: true, value: true, writable: false };
      }
      return Reflect.getOwnPropertyDescriptor(target, property);
    },
  });
  await finish();
  const original = setup.nats.store.readStream.bind(setup.nats.store);
  async function* malformedStopRow(stream: string, from?: number, deadline?: number)
  {
    for await (const row of original(stream, from, deadline)) {
      if (stream === chatStream &&
          row.event.type === stopRequested) {
        yield { ...row, event: { ...row.event, data: malformedStop } };
        continue;
      }
      yield row;
    }
  }
  const reader = vi.spyOn(setup.nats.store, 'readStream');
  reader.mockImplementation(malformedStopRow);

  const response = await read();
  assert.equal(response.statusCode, 503);
  assert.deepEqual(response.json(), { status: Reply.Unavailable });
}

function invalidStopWhileLoading()
{
  return routeRejectsMalformedStop(StopParser.Load);
}
it('validates malformed saved Stop data while loading the record', invalidStopWhileLoading);

function invalidStopWhileBuildingWork()
{
  return routeRejectsMalformedStop(StopParser.Work);
}
it('validates malformed saved Stop data while building work', invalidStopWhileBuildingWork);

async function closesWithoutRecord()
{
  await start();
  await stop(false);
  assert.equal((await read()).statusCode, 503);
  await setup.append(computerStream, 'computer.lost', {
    assistantId: assistant, computerId: 'computer' });
  const response = await read();
  const reportCheck = expect(stoppedReport(response));
  reportCheck.toMatchObject({ status: Reply.Stopped, work: [] });
}
it('waits for the handler or a terminal result after the stop', closesWithoutRecord);

const failures = [budgetStream, computerStream, chatStream,
  missingStopCase];
async function unavailable(subject: string)
{
  await stop();
  if (subject === missingStopCase) {
    const next = await message();
    await setup.append(chatStream, stopRequested, {
      conversationId: chatId, turnId: next, reason: spendingRestriction, stopId: missingStopId });
    turnId = next;
    const work = { conversationId: chatId, turnId, assistantId: assistant,
      payingGroupId: payer };
    const query = { work, admittedAt: 0, recordedStopId: missingStopId };
    const deadline = performance.now() + 10_000;
    const pending = budgetStops.turnBudgetStopDetails(setup.nats.store, testSilo, query, deadline);
    await assert.rejects(pending, /Saved stop unavailable/u);
  } else {
    const original = setup.nats.store.readStream.bind(setup.nats.store);
    async function* fail(stream: string, from?: number, deadline?: number)
    {
      if (stream === subject)
        throw new Error('Unusable saved data');
      yield* original(stream, from, deadline);
    }
    const reader = vi.spyOn(setup.nats.store, 'readStream');
    reader.mockImplementation(fail);
  }
  const response = await read();
  assert.equal(response.statusCode, 503);
  assert.deepEqual(response.json(), { status: Reply.Unavailable });
}
it.each(failures)('fails closed for %s', unavailable);

const outsiderFailures = ['computer read', missingStopFailure] as const;

async function refusesOutsiderBeforeReportingFailure(failure: typeof outsiderFailures[number])
{
  await stop();
  if (failure === missingStopFailure) {
    turnId = await message();
    await setup.append(chatStream, stopRequested, {
      conversationId: chatId, turnId, reason: spendingRestriction, stopId: missingStopId });
  } else {
    const original = setup.nats.store.readStream.bind(setup.nats.store);
    async function* failComputerRead(stream: string, from?: number, deadline?: number)
    {
      if (stream === computerStream) {
        throw new Error('Unusable saved data');
      }
      yield* original(stream, from, deadline);
    }
    const reader = vi.spyOn(setup.nats.store, 'readStream');
    reader.mockImplementation(failComputerRead);
  }
  const missing = await read(missingTurn, 'outsider');
  assert.equal(missing.statusCode, 403);
  assert.deepEqual(missing.json(), { status: Reply.Refused });
  const existing = await read(turnId, 'outsider');
  assert.equal(existing.statusCode, missing.statusCode);
  assert.equal(existing.body, missing.body);
  assert.equal(existing.headers['cache-control'], 'no-store');
  const authorised = await read();
  assert.equal(authorised.statusCode, 503);
  assert.deepEqual(authorised.json(), { status: Reply.Unavailable });
}
it.each(outsiderFailures)('refuses an outsider equally for unknown turns and %s failures',
  refusesOutsiderBeforeReportingFailure);

async function slowRead(removal: boolean)
{
  await stop();
  const original = setup.nats.store.readStream.bind(setup.nats.store);
  let delayed = false;
  async function* slow(subject: string, from?: number, deadline?: number)
  {
    if (subject === chatStream && !delayed) {
      delayed = true;
      assert.ok(deadline! - performance.now() > 2000);
      await delay(2100);
      if (removal)
        await remove();
    }
    yield* original(subject, from, deadline);
  }
  const reader = vi.spyOn(setup.nats.store, 'readStream');
  reader.mockImplementation(slow);
  const response = await read();
  assert.equal(response.statusCode, removal ? 403 : 200);
  if (removal)
    assert.deepEqual(response.json(), { status: Reply.Refused });
}
it.each([false, true])('loads slow history before checking access (removal: %s)', slowRead);

async function readOnlyAndRestart()
{
  const calls: ExpectedCall[] = [];
  for (const scenario of callCases.slice(0, 4)) {
    const saved = await saveCall(scenario);
    calls.push(saved);
  }
  await stopSavedCalls();
  const before = await setup.nats.store.head();
  const append = vi.spyOn(setup.nats.store, 'append');
  const response = await read();
  const reportCheck = expect(stoppedReport(response));
  reportCheck.toMatchObject({ calls });
  await app.close();
  app = statusServer(setup.nats.store);
  const restarted = await read();
  assert.deepEqual(restarted.json(), response.json());
  const fresh = await connectEventStore(setup.nats.env('command'));
  const second = statusServer(fresh.store);
  try {
    const request = { url: `/api/conversations/conversation/budget-stops?turnId=${turnId}`,
      headers: headers() };
    const connected = await second.inject(request);
    assert.deepEqual(connected.json(), response.json());
    assert.equal(append.mock.calls.length, 0);
    assert.equal(await setup.nats.store.head(), before);
    assert.equal(setup.received(), 0);
    assert.doesNotMatch(response.body, /configurationId|settled|reserved|attempted|personal-default/u);
    const result = budgetStopStatusSchema.parse(response.json());
    const positionsCheck = expect(result);
    positionsCheck.toMatchObject({ positions: {
      conversation: await setup.nats.store.head(chatStream),
      computer: await setup.nats.store.head(computerStream),
      budget: await setup.nats.store.head(budgetStream) } });
    assert.equal(budgetStopStatusSchema.safeParse({ ...result, settledCents: 1 }).success, false);
  } finally {
    await second.close();
    await fresh.close();
  }
}
it('reads without appending or calling upstream and agrees after a fresh connection', readOnlyAndRestart);

async function refusesSessionFirst()
{
  const readStream = vi.spyOn(setup.nats.store, 'readStream');
  const url = `/api/conversations/conversation/budget-stops?turnId=${turnId}`;
  assert.equal((await app.inject({ url })).statusCode, 401);
  assert.equal((await read(turnId, requester, 'foreign')).statusCode, 403);
  setup.binding.silo = 'foreign';
  assert.equal((await read()).statusCode, 403);
  assert.equal(readStream.mock.calls.length, 0);
}
it('refuses missing, foreign organisation and foreign silo sessions before loading', refusesSessionFirst);

interface CallCase {
  name: string;
  status: StopReport['calls'][number]['status'];
  dispatch?: boolean;
  expired?: boolean;
  outcome?: typeof SettlementOutcome[keyof typeof SettlementOutcome];
  charge?: number;
  free?: boolean;
}
const callCases: CallCase[] = [
  { name: 'unknown settlement with expiry', status: CallState.PossiblySent, outcome: uncertainSettlement,
    charge: 0, dispatch: true, expired: true },
  { name: 'confirmed non-dispatch with expiry', status: CallState.Released,
    outcome: neverSent, charge: 0, dispatch: true, expired: true },
  { name: 'settlement with dispatch and expiry', status: CallState.Charged,
    charge: 3, dispatch: true, expired: true },
  { name: 'open reservation', status: CallState.Held },
  { name: 'admitted dispatch', status: CallState.PossiblySent, dispatch: true },
  { name: 'expiry after dispatch', status: CallState.PossiblySent, dispatch: true, expired: true },
  { name: 'expiry without dispatch', status: CallState.Released, expired: true },
  { name: 'zero-cent charge', status: CallState.Charged, charge: 0 },
  { name: 'free dispatch', status: CallState.PossiblySent, free: true },
];
async function saveCall(scenario: CallCase, conversationId = chatId, id = turnId)
{
  const reference = crypto.randomUUID();
  const modelCall = { model: scenario.free ? freeTool : paidModel, priceTableId,
    computerId: 'computer', assistantId: assistant, requesterId: requester, conversationId,
    turnId: id, threadId: id, payingGroupId: payer, contextDigest: '0'.repeat(64) };
  if (!scenario.free) {
    await setup.append(budgetStream, reserved, { reservationId: reference,
      permitId: reference, amountCents: 7, payingGroupId: payer,
      assistantId: assistant, modelCall });
  }
  if (scenario.dispatch || scenario.free) {
    const dispatch = { callId: crypto.randomUUID(), decisionId: 'decision',
      bodyDigest: '0'.repeat(64), modelCall,
      ...(scenario.free ? { callId: reference } : { reservationId: reference }) };
    await setup.append(budgetStream, 'budget.call_dispatch_admitted', dispatch);
  }
  if (scenario.expired) {
    await setup.append(budgetStream, 'budget.reservation_expired', { reservationId: reference });
  }
  if (scenario.charge !== undefined) {
    await setup.append(budgetStream, settledEvent, { reservationId: reference,
      permitId: reference, settledCents: scenario.charge, outcome: scenario.outcome });
  }
  const result = { reference, status: scenario.status };
  if (scenario.status === CallState.Charged)
    return { ...result, chargedCents: scenario.charge };
  if (scenario.status === CallState.Held || scenario.status === CallState.PossiblySent) {
    return { ...result, heldCents: 0 };
  }
  return result;
}

async function stopSavedCalls()
{
  // Reload the writer after seeding events outside its command queue.
  await setup.restartActor();
  return stop();
}

async function reportsCall(scenario: CallCase)
{
  const expected = await saveCall(scenario);
  await stopSavedCalls();
  const response = await read();
  assert.equal(response.statusCode, 200);
  const report = stoppedReport(response);
  assert.deepEqual(report.calls, [expected]);
  assert.equal(budgetStopStatusSchema.safeParse(response.json()).success, true);
  const extra = { ...report, calls: [{ ...expected, unexpected: true }] };
  assert.equal(budgetStopStatusSchema.safeParse(extra).success, false);
}
it.each(callCases)('reports $name', reportsCall);

const reservationSchema = z.object({ reservationId: z.string() });

async function keepsClosedChatReservation()
{
  await start();
  const expected = await saveCall({ name: 'uncertain call', status: CallState.PossiblySent,
    dispatch: true });
  await stopSavedCalls();
  const before = await read();
  assert.equal(before.statusCode, 200);
  assert.deepEqual(stoppedReport(before).calls, [expected]);
  await setup.append(chatStream, 'conversation.closed', {
    conversationId: chatId, closedBy: requester,
  });

  const response = await read();
  assert.equal(response.statusCode, 200);
  assert.deepEqual(stoppedReport(response).calls, [expected]);
  const budgetRows = await history(setup.nats.store, budgetStream, testSilo);
  function matchesReservation(row: (typeof budgetRows)[number])
  {
    if (row.event.type !== reserved && row.event.type !== settledEvent)
      return false;
    const data = reservationSchema.parse(row.event.data);
    return data.reservationId === expected.reference;
  }
  const reservations = budgetRows.filter(matchesReservation);
  assert.equal(reservations.length, 1);
  await setup.append(budgetStream, settledEvent, {
    reservationId: expected.reference, permitId: expected.reference,
    settledCents: 3,
  });
  const settled = await read();
  assert.equal(settled.statusCode, 200);
  assert.deepEqual(stoppedReport(settled).calls, [
    { reference: expected.reference, status: CallState.Charged, chargedCents: 3 },
  ]);
}
it('keeps an uncertain call visible when its conversation closes', keepsClosedChatReservation);

async function isolatesCalls()
{
  await participant('bob', member);
  turnId = await message();
  const calls: ExpectedCall[] = [];
  for (const scenario of [callCases[0]!, callCases[8]!, ...callCases.slice(1, 4)]) {
    const saved = await saveCall(scenario);
    calls.push(saved);
    await saveCall(scenario, 'other', turnId);
    await saveCall(scenario, chatId, 'other-turn');
  }
  await stopSavedCalls();
  const requesterReply = await read();
  assert.deepEqual(stoppedReport(requesterReply).calls, calls);
  function withoutCents(call: ExpectedCall)
  {
    return { reference: call.reference, status: call.status };
  }
  const response = await read(turnId, 'bob');
  assert.equal(response.statusCode, 200);
  const visibleCalls = calls.map(withoutCents);
  assert.deepEqual(stoppedReport(response).calls, visibleCalls);
  assert.doesNotMatch(response.body, /cents/iu);
}
it('keeps saved call order, joins dispatches once and limits calls and cents to their turn',
  isolatesCalls);

async function manualStopIsNotBudgetStop()
{
  await setup.append(chatStream, stopRequested, {
    conversationId: chatId, turnId, requestedBy: requester });
  await checkNotStopped();
}
it('does not select a manual stop as the saved spending Stop', manualStopIsNotBudgetStop);

async function earliestEnd()
{
  await start();
  await finish();
  await stop(false);
  await setup.append(chatStream, 'agent.turn_failed', {
    conversationId: chatId, turnId, reason: lostComputer });
  await checkNotStopped();
}
it('uses the earlier computer close even when the chat fails after the Stop', earliestEnd);

async function separateStops()
{
  const firstTurn = turnId;
  const firstStop = await stop();
  await setup.actor.configure({ scope: groupLimit, scopeId: payer,
    ceilingCents: 100, setBy: requester });
  turnId = await message();
  const secondStop = await stop();
  const duplicate = { conversationId: chatId, turnId, reason: spendingRestriction, stopId: secondStop };
  const missingId = { ...duplicate, turnId: undefined };
  const check = agentTurnStopRequestedDataSchema.safeParse(missingId);
  assert.equal(check.success, false);
  await setup.append(chatStream, stopRequested, duplicate);
  const first = await read(firstTurn);
  const firstCheck = expect(stoppedReport(first));
  firstCheck.toMatchObject({ stopId: firstStop,
    work: [{ turnId: firstTurn, execution: 'not_started' }] });
  const second = await read();
  const secondCheck = expect(stoppedReport(second));
  secondCheck.toMatchObject({ stopId: secondStop,
    work: [{ turnId, execution: 'not_started' }] });
}
it('keeps each Stop work list separate and lists a redelivered turn once', separateStops);

async function refusesWrongStart()
{
  await stop();
  await setup.append(computerStream, 'computer.turn_started', {
    assistantId: assistant, computerId: 'computer', conversationId: 'other', turnId,
    threadId: turnId, requesterId: requester, task: 'chat_turn', payingGroupId: payer });
  const response = await read();
  assert.equal(response.statusCode, 503);
  assert.deepEqual(response.json(), { status: Reply.Unavailable });
}
it('refuses a saved start naming another conversation', refusesWrongStart);

async function totalDeadline()
{
  const original = setup.nats.store.readStream.bind(setup.nats.store);
  const now = performance.now.bind(performance);
  let elapsed = 0;
  let loading = true;
  function time()
  {
    return now() + elapsed;
  }
  async function* slow(stream: string, from?: number, deadline?: number)
  {
    yield* original(stream, from, deadline);
    if (loading && (stream === chatStream || stream === computerStream)) {
      elapsed += 3400;
    }
  }
  const details = budgetStops.turnBudgetStopDetails;
  async function timedDetails(...args: Parameters<typeof details>)
  {
    const result = await details(...args);
    elapsed += 3400;
    loading = false;
    return result;
  }
  const detailsReader = vi.spyOn(budgetStops, 'turnBudgetStopDetails');
  detailsReader.mockImplementation(timedDetails);
  const clock = vi.spyOn(performance, 'now');
  clock.mockImplementation(time);
  const reader = vi.spyOn(setup.nats.store, 'readStream');
  reader.mockImplementation(slow);
  const response = await read();
  assert.equal(response.statusCode, 503);
  assert.deepEqual(response.json(), { status: Reply.Unavailable });
}
it('refuses a total history read past ten seconds even when individual reads finish', totalDeadline);

async function pendingAccess()
{
  await participant('bob', member, false);
  await setup.append('participation-conversation', 'participant.added', {
    conversationId: chatId, participantId: 'bob', addedBy: requester });
  turnId = await message();
  await stop();
  const response = await read(turnId, 'bob');
  assert.equal(response.statusCode, 425);
  assert.deepEqual(response.json(), { status: Reply.Applying });
}
it('withholds Stop data while access is still applying', pendingAccess);

async function roleLoss()
{
  await stop();
  const changed = await setup.append('member-alice', 'member.role_changed', {
    memberId: requester, previousRole: owner, newRole: member, changedBy: requester });
  await setup.auth.handler.handle(changed, setup.db);
  const removed = await setup.append('member-alice', 'member.removed', {
    memberId: requester, removedBy: requester });
  await setup.auth.handler.handle(removed, setup.db);
  const response = await read();
  assert.equal(response.statusCode, 403);
  assert.deepEqual(response.json(), { status: Reply.Refused });
}
it('refuses a former owner after losing silo membership', roleLoss);
