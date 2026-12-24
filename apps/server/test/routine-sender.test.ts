import { routineEvent as record, stoppedRoutineBudget } from './support/routine-event.ts';
/* eslint max-lines: ["error", { max: 1980, skipBlankLines: true, skipComments: true }] */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { WebSocket } from 'ws';
import { generateKeyPairSync } from 'node:crypto';
import { tokenIssuer } from '@opencrane/auth';
import { until } from '@opencrane/authz/testing';
import { bridgeChannel } from '../../computer/test/server.ts';
import { connectBridge } from '../src/chat/bridge.ts';
import { assistantProcessor } from '../src/chat/bridge-poll.ts';
import { createLogger } from '@opencrane/observability';
import { holdFixtureClock } from '../../ops/test/support/routine-clock.ts';
import {
  conversationId, input, messageId, preparationIdentity, selection, turnId,
} from './support/routines/sender-identity.ts';
import { expectRoutineInput } from './support/routine-prose.ts';
import { exhaustRoutineBudget, setRoutineBudgetToZero } from './support/routine-spending.ts';
import { routineAsk } from './support/routine-ask.ts';
import { advanceRoutineFixtureClock, checkSlowPayerPublication, sendWithFixtureTime }
  from './support/routine-sender-clock.ts';
import { stopRoutineAfterApproval } from '../src/routine-approval-stop.ts';
import { pauseRoutineAfterRemoval } from '../src/routine-access-pause.ts';
import { pauseRoutineAsAdmin } from '../src/routine-admin-pause.ts';
import { pauseRoutine } from '../src/routine-pause.ts';
import { retireRoutine } from '../src/routine-retire.ts';
import { finishRoutine } from '../src/routine-finish.ts';
import { routineLifecycle } from '../src/routine-lifecycle.ts';
import { routineBridge } from '../src/routine-bridge.ts';
import { applyRoutineStop } from '../src/routine-stop-budget.ts';
import { requestRoutineStop } from '../src/routine-stop.ts';
import { createRoutineSender, inspectRoutineSender } from '../src/routine-sender.ts';
import { createStore, foldRoutineHistory, grantStream, memberAuthorisation } from '@opencrane/authz';
import { natsFixture, event, type ManualClock }
  from '@opencrane/event-store/testing';
import { foldRoutine, type RoutineState } from '@opencrane/events/routine-fold';
import { routineActivationSchema } from '@opencrane/events/routines';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { BudgetActor, rootTotals } from '@opencrane/models';
import { priceTableId } from '@opencrane/models-pricing';
import { envelope } from '@opencrane/event-store/model-event';
import { history } from '@opencrane/event-store/event-history';

import { openfga } from '../../../libs/authz/main/test/services.ts';
import { joinedMember, routine } from '../../../libs/authz/main/test/routine-fixture.ts';
import * as routineSession from '../src/routine-session.ts';
import * as credentials from '../src/chat/turn-credentials.ts';
import { prepareRoutineComputer } from '../src/routine-computer.ts';
import { admitRoutineActivation, readRoutineActivation } from '../src/routine-activation.ts';

let nats: Awaited<ReturnType<typeof natsFixture>>;
let fga: Awaited<ReturnType<typeof openfga>>;
let binding: Awaited<ReturnType<typeof createStore>>;
let actor: BudgetActor;
let directory: string;
let now: number;
let owned: boolean;
let preparedComputer: Awaited<ReturnType<typeof startComputer>>;
let advanceFixtureClock: ((milliseconds: number) => void) | undefined;
const proposedEvent = z.object({ type: z.string() });
const frameSchema = z.record(z.string(), z.unknown());
/** Restart the budget actor against the same saved history. */
function restartBudgetActor()
{
  actor = new BudgetActor(nats.store, 'test');
}

/** Advance the worker's view of expiry without sleeping. */
function advanceWorkerTime(milliseconds: number)
{
  now += milliseconds;
}

/** Revoke the running worker's authority before it can send. */
function loseWorker()
{
  owned = false;
}

/** Let the slow projection scenario advance time just after access becomes visible. */
function onProjection(callback: () => void)
{
  afterProjection = callback;
}

function clock() {
  return now;
}
function checkCurrent() {
  return Promise.resolve(owned);
}
function worker() {
  return { silo: 'test', binding, workerId: 'routine-worker', checkCurrent, now: clock };
}
function forbidden(): never {
  throw new Error('private-service-canary');
}
function advanceFixtureTime(milliseconds: number) {
  advanceFixtureClock?.(milliseconds);
}
async function apply(events: EventEnvelope[]) {
  await nats.seed(events);
  const auth = memberAuthorisation(binding, nats.store);
  const db = { query: forbidden };
  for (const saved of events) await auth.handler.handle(saved, db);
}
let afterProjection = projectionComplete;
function projectionComplete() {}
async function setup() {
  nats = await natsFixture();
  fga = await openfga();
  binding = await createStore(fga.apiUrl, 'test');
  directory = await mkdtemp('/tmp/routine-sender-');

  now = Date.parse('2026-10-11T07:00:00Z');
  owned = true;
  const created = routine('routine.created');
  const original = foldRoutine(undefined, created).definition!;
  const instructions = 'Private routine instructions';
  const definition = { ...original.definition, instructions };
  const active = { ...created, data: { ...original, definition, status: 'active' } };
  const events = [joinedMember('alice')];
  for (const group of ['sales', 'billing']) {
    events.push(record(`created-${group}`, `team-${group}`, 'team.created',
      { teamId: group, name: group, createdBy: 'alice' }));
    events.push(record(`added-${group}`, `team-${group}`, 'team.member_added',
      { teamId: group, memberId: 'alice', addedBy: 'alice' }));
  }
  events.push(record('assistant', 'assistant-sales-assistant', 'assistant.created',
    { assistantId: 'sales-assistant', kind: 'team', ownerId: 'billing', payingGroupId: 'sales' }));
  events.push(active);
  for (const [granteeKind, granteeId] of [['member', 'alice'], ['assistant', 'sales-assistant']]) {
    events.push(record(`grant-${granteeKind}`, grantStream('model', 'gpt-6.1-sol'), 'grant.given',
      { resourceType: 'model', resourceId: 'gpt-6.1-sol', granteeKind, granteeId,
        grantedBy: 'alice' }));
  }
  await apply(events);
  const due = { version: 1, routineId: 'orders', definitionRevision: 1,
    scheduleRevision: 1, controlRevision: 1, definition, occurrenceId: 'occurrence',
    conversationId, messageId, turnId, rootId: 'routine-root-occurrence', source: 'scheduled',
    slot: original.next!, firedAt: original.next!.at, startBy: '2026-10-11T07:01:00Z' };
  const claimed = record('due', 'routine-orders', 'routine.due', due);
  claimed.principal = { kind: 'system', id: 'opencrane-server' };
  await nats.seed([claimed]);
  const ready = record('ready', 'computer-sales-assistant', 'computer.ready',
    { assistantId: 'sales-assistant', computerId: 'computer', generation: 1 });
  await nats.seed([record('claimed', 'computer-sales-assistant', 'computer.claimed',
    { assistantId: 'sales-assistant', computerId: 'computer', generation: 1,
      tokenId: 'token:fixture-computer' }), ready]);
  restartBudgetActor();
  await actor.start(10_000, 10_000, 'sales');
  preparedComputer = await startComputer();
  const preparedSelection = await prepareSenderFixture();
  Object.assign(selection, preparedSelection);
}
async function projectPreparedSession() {
  expect(preparedComputer.nativeStarts).toBe(1);
  const rows = await history(nats.store, `conversation-${conversationId}`, 'test');
  const creation = rows[0]!.event;
  const auth = memberAuthorisation(binding, nats.store);
  await auth.handler.handle(creation, { query: forbidden });
  async function sessionReady() {
    const receipt = await auth.checkApplied(creation.id);
    const access = await auth.conversation('alice', conversationId, 'post');
    return receipt.allowed && access.allowed;
  }
  await until(sessionReady, 10_000);
  afterProjection();
}
async function prepareSenderFixture() {
  const fixtureStartedAt = performance.now();
  let elapsedFixtureTime = 0;
  function advanceClock(milliseconds: number) {
    elapsedFixtureTime += milliseconds;
  }
  const monotonicClock = vi.spyOn(performance, 'now');
  monotonicClock.mockImplementation(() => fixtureStartedAt + elapsedFixtureTime);
  advanceFixtureClock = advanceClock;
  const prepareSession = routineSession.prepareRoutineSession;
  let stage = 'preparation';
  async function projectSession(...args: Parameters<typeof prepareSession>) {
    stage = 'session';
    const result = await prepareSession(...args);
    stage = 'projection';
    // Run the real command first. Apply test permissions outside its two-second write check.
    await projectPreparedSession();
    stage = 'preparation';
    return result;
  }
  const projection = vi.spyOn(routineSession, 'prepareRoutineSession');
  projection.mockImplementation(projectSession);
  try {
    const link = await preparedComputer.wake();
    return await prepareRoutineComputer(nats.store, worker(), input, actor, link, 1);
  } catch (cause) {
    throw new Error(`Sender fixture stage: ${stage}`, { cause });
  } finally {
    projection.mockRestore();
    advanceFixtureClock = undefined;
    monotonicClock.mockRestore();
  }
}
async function cleanup() {
  vi.restoreAllMocks();
  await preparedComputer?.close();
  await fga?.close();
  await nats?.close();
  if (directory) await rm(directory, { recursive: true, force: true });
}
beforeEach(setup);
afterEach(cleanup);
function admit() {
  return admitRoutineActivation(nats.store, worker(), input, selection, 'sender-attempt');
}
function inspect(senderAttemptId = 'sender-attempt') {
  return inspectRoutineSender(nats.store, worker(), input, selection, senderAttemptId);
}
function savedActivation() {
  return readRoutineActivation(nats.store, worker(), input, selection, 'sender-attempt');
}
async function refusesStoppedWork() {
  await actor.configure({ scope: 'assistant', scopeId: 'other-assistant',
    ceilingCents: 0, setBy: 'admin' });
  const stopId = actor.state.stops.at(-1)!.id;
  await admit();
  const estimate = { ...actor.state.limits[0]!, reason: 'bound_refused', attemptedBoundCents: 10_001 };
  await nats.seed([record('estimate', 'budget-test', 'budget.exhausted', { reasons: [estimate] })]);
  const earlier = await savedActivation();
  await earlier.fresh();
  const data = { stopId, work: { conversationId, turnId } };
  await nats.seed([record('exhausted-work', 'budget-test', 'budget.exhausted', data)]);
  const checked = await savedActivation();
  await expect(checked.fresh()).rejects.toThrow('Routine activation refused');
}
it('ignores a previous estimate and honours a stop that names this turn', refusesStoppedWork);

async function rechecksReportedSpending() {
  await admit();
  await exhaustRoutineBudget(actor, { scope: 'global' });
  const checked = await savedActivation();
  await expect(checked.fresh()).rejects.toThrow('Routine activation refused');
  await actor.configure({ scope: 'global', ceilingCents: 100, setBy: 'admin' });
  await checked.fresh();
}
it('blocks release while reported spending exceeds the limit and retries after a raise',
  rechecksReportedSpending);

async function noAdmission() {
  const before = await nats.store.head();
  await expect(inspect()).rejects.toThrow('Routine sender unavailable');
  expect(await nats.store.head()).toBe(before);
}
it('missing admission cannot create an admission or a sender attempt', noAdmission);

async function exactAdmission() {
  const admission = await admit();
  const before = await nats.store.head();
  const results = await Promise.all([inspect(), inspect()]);
  const expected = { status: 'unknown', occurrenceId: 'occurrence', conversationId,
    messageId, turnId, rootId: actor.state.roots[0]!.rootId, senderAttemptId: 'sender-attempt',
    admission: { eventId: admission.eventId, position: admission.position },
    executionAvailable: false };
  expect(results).toEqual([expected, expected]);
  expect(await inspect()).toEqual(expected);
  expect(await nats.store.head()).toBe(before);
  expect(actor.state.roots).toHaveLength(1);
  expect(actor.state.reservations).toEqual([]);
  expect(JSON.stringify(results)).not.toMatch(/Private|ciphertext|keyId|private-service/u);
}
it('duplicate inspections preserve distinct input and turn ids without inferring unsent',
  exactAdmission);

async function rejectsOtherAttempt() {
  await admit();
  const before = await nats.store.head();
  await expect(inspect('another-attempt')).rejects.toThrow('Routine sender unavailable');
  expect(await nats.store.head()).toBe(before);
}
it('a different sender attempt cannot adopt the admission', rejectsOtherAttempt);

async function lostReply() {
  const append = nats.store.append.bind(nats.store);
  async function loseReply(...args: Parameters<typeof append>) {
    await append(...args);
    return forbidden();
  }
  vi.spyOn(nats.store, 'append').mockImplementationOnce(loseReply);
  await expect(admit()).rejects.toThrow('Routine activation refused');
  const before = await nats.store.head();
  const result = await inspect();
  await nats.stop();
  await nats.restart();
  expect(await inspect()).toEqual(result);
  expect(result.status).toBe('unknown');
  expect(await nats.store.head()).toBe(before);
}
it('a lost admission reply and restart do not grant permission to redeliver', lostReply);

async function changes(kind: string) {
  if (kind === 'expiry') {
    advanceWorkerTime(60_000);
  } else if (kind === 'worker') {
    loseWorker();
  } else if (kind === 'member') {
    await nats.seed([record('removed', 'member-alice', 'member.removed',
      { memberId: 'alice', removedBy: 'admin' })]);
  } else if (kind === 'grant') {
    await nats.seed([record('revoked', grantStream('model', 'gpt-6.1-sol'), 'grant.revoked',
      { resourceType: 'model', resourceId: 'gpt-6.1-sol', granteeKind: 'member',
        granteeId: 'alice', revokedBy: 'admin' })]);
  } else if (kind === 'computer') {
    await nats.seed([record('replacement', 'computer-sales-assistant', 'computer.ready',
      { assistantId: 'sales-assistant', computerId: 'computer', generation: 2 })]);
  } else {
    await nats.seed([routine(kind)]);
  }
}
async function delayedAccessChange(kind: string) {
  await admit();
  // Model preparation time without sleeping or starting a computer.
  advanceWorkerTime(14_000);
  await changes(kind);
  const before = await nats.store.head();
  await expect(inspect()).rejects.toThrow('Routine sender unavailable');
  expect(await nats.store.head()).toBe(before);
}
it.each(['member', 'grant', 'worker', 'expiry', 'computer', 'routine.paused', 'routine.retired'])(
  'checks current %s after a fourteen-second preparation wait', delayedAccessChange);

async function alteredAdmission(field: string) {
  await admit();
  const read = nats.store.readStream.bind(nats.store);
  async function* altered(...args: Parameters<typeof read>) {
    for await (const row of read(...args)) {
      if (row.event.type !== 'routine.run_activation_admitted') {
        yield row;
        continue;
      }
      const data = routineActivationSchema.parse(row.event.data);
      yield { ...row, event: { ...row.event, data: { ...data, [field]: 'changed' } } };
    }
  }
  vi.spyOn(nats.store, 'readStream').mockImplementation(altered);
  await expect(inspect()).rejects.toThrow('Routine sender unavailable');
}
it.each(['messageId', 'turnId', 'rootId', 'senderAttemptId'])(
  'refuses a saved admission with another %s', alteredAdmission);

async function retainsUncertainHold() {
  await admit();
  const root = actor.state.roots[0]!;
  const call = { requesterId: 'alice', conversationId, turnId,
    assistantId: 'sales-assistant', payingGroupId: 'sales', ...selection,
    model: 'gpt-6.1-sol', priceTableId, contextDigest: '0'.repeat(64) };
  const hold = await actor.beginCall(call, undefined, undefined, root.rootId);
  await actor.uncertain(hold, 'settle_timeout');
  const before = await nats.store.head();
  expect(await inspect()).toMatchObject({ status: 'unknown', rootId: root.rootId });
  const checked = await savedActivation();
  await checked.fresh();
  expect(rootTotals(actor.state, root.rootId)).toEqual({
    settledCents: 0, heldCents: 0, availableCents: 1000 });
  expect(await nats.store.head()).toBe(before);
}
it('inspection preserves an uncertain call without consuming the allowance', retainsUncertainHold);

async function historyBeforeAccess() {
  await admit();
  const read = nats.store.readStream.bind(nats.store);
  const head = nats.store.head.bind(nats.store);
  const originalNow = performance.now.bind(performance);
  let elapsed = 0;
  let accessStarted = false;
  function delayedClock() {
    return originalNow() + elapsed;
  }
  async function recordHead(target?: string, deadline?: number) {
    if (target === undefined) accessStarted = true;
    expect(target).not.toBe(`conversation-${conversationId}`);
    expect(target).not.toBe('routine-orders');
    return head(target, deadline);
  }
  async function* delayedRead(target: string, from = 1, deadline?: number) {
    if ((target === `conversation-${conversationId}` || target === 'routine-orders') && from === 1) {
      expect(accessStarted).toBe(false);
      elapsed += 3000;
    }
    yield* read(target, from, deadline);
  }
  vi.spyOn(performance, 'now').mockImplementation(delayedClock);
  vi.spyOn(nats.store, 'head').mockImplementation(recordHead);
  vi.spyOn(nats.store, 'readStream').mockImplementation(delayedRead);
  expect(await inspect()).toMatchObject({ status: 'unknown', executionAvailable: false });
  expect(elapsed).toBeGreaterThanOrEqual(6000);
}
it('reads growing histories before fresh access without watching the conversation',
  historyBeforeAccess);

async function unrelatedTraffic() {
  await admit();
  const head = nats.store.head.bind(nats.store);
  let count = 0;
  async function appendActivity(target?: string, deadline?: number) {
    count++;
    const activity = record(`activity-${count}`, 'conversation-other', 'agent.turn_started',
      { conversationId: 'other', turnId: `other-turn-${count}`, assistantId: 'sales-assistant' });
    await nats.seed([activity]);
    return head(target, deadline);
  }
  vi.spyOn(nats.store, 'head').mockImplementation(appendActivity);
  expect(await inspect()).toMatchObject({ status: 'unknown', executionAvailable: false });
  expect(count).toBeGreaterThan(1);
}
it('sustained unrelated activity does not prevent inspection', unrelatedTraffic);


function sender(enabled = true, replay = false) {
  function confirmCompany() {
    return Promise.resolve();
  }
  function confirmCredentialUse(_authorisedVersion: string) {
    return Promise.resolve('1');
  }
  const options = { enabled, replay, confirmCompany,
    configurationDigest: 'a'.repeat(64), custodyRecordVersion: '1',
    confirmCredentialUse };
  return createRoutineSender(options, nats.store, worker(), input, selection,
    'sender-attempt');
}
async function missingCompanyConfirmation() {
  function confirmCredentialUse(_authorisedVersion: string) {
    return Promise.resolve('1');
  }
  const options = { enabled: true, configurationDigest: 'a'.repeat(64),
    custodyRecordVersion: '1', confirmCredentialUse };
  const authority = createRoutineSender(options, nats.store, worker(),
    input, selection, 'sender-attempt');
  const append = vi.spyOn(nats.store, 'append');
  expect(await authority.send(preparedComputer.wake)).toEqual({ status: 'unknown' });
  function isSendAuthorisationAppend(call: typeof append.mock.calls[number]) {
    const command = call[0];
    if (typeof command !== 'object' || command === null || !('event' in command)) {
      return false;
    }
    const event = command.event;
    if (typeof event !== 'object' || event === null || !('type' in event)) {
      return false;
    }
    return event.type === 'routine.run_send_authorised';
  }
  expect(append.mock.calls.some(isSendAuthorisationAppend)).toBe(false);
  const rows = await history(nats.store, 'routine-orders', 'test');
  function isAuthorisation(row: typeof rows[number]) {
    return row.event.type === 'routine.run_send_authorised';
  }
  expect(rows.filter(isAuthorisation)).toEqual([]);
  expect(preparedComputer.sends).toBe(0);
  append.mockRestore();
}
it('refuses an enabled direct sender without company confirmation',
  missingCompanyConfirmation);

async function missingCredentialUseCheck() {
  function confirmCompany() {
    return Promise.resolve();
  }
  const options = { enabled: true, confirmCompany, configurationDigest: 'a'.repeat(64),
    custodyRecordVersion: '1' };
  const authority = createRoutineSender(options, nats.store, worker(), input,
    selection, 'sender-attempt');
  expect(await authority.send(preparedComputer.wake)).toEqual({ status: 'unknown' });
  const rows = await history(nats.store, 'routine-orders', 'test');
  function isAuthorisation(row: typeof rows[number]) {
    return row.event.type === 'routine.run_send_authorised';
  }
  expect(rows.filter(isAuthorisation)).toEqual([]);
  expect(preparedComputer.sends).toBe(0);
}
it('refuses a direct sender without a credential-use check before authorisation',
  missingCredentialUseCheck);

async function refusesCredentialVersionChangedBeforeReleaseReply() {
  function confirmCompany() {
    return Promise.resolve();
  }
  function confirmCredentialUse(_authorisedVersion: string) {
    return Promise.resolve('1');
  }
  const options = { enabled: true, confirmCompany,
    configurationDigest: 'a'.repeat(64), custodyRecordVersion: '1',
    confirmCredentialUse };
  const authority = createRoutineSender(options, nats.store, worker(), input,
    selection, 'sender-attempt');
  const append = nats.store.append.bind(nats.store);
  let releaseReplyDelayed = false;
  async function changeVersionBeforeReply(...supplied: Parameters<typeof append>) {
    const result = await append(...supplied);
    const proposed = proposedEvent.parse(supplied[0].event);
    if (proposed.type === 'routine.run_send_release_authorised') {
      options.custodyRecordVersion = '2';
      releaseReplyDelayed = true;
    }
    return result;
  }
  vi.spyOn(nats.store, 'append').mockImplementation(changeVersionBeforeReply);
  expect(await authority.send(preparedComputer.wake)).toEqual({ status: 'unknown' });
  expect(releaseReplyDelayed).toBe(true);
  expect(preparedComputer.sends).toBe(0);
}
it('does not send after the credential version changes before the release reply',
  refusesCredentialVersionChangedBeforeReleaseReply);
async function recordingComputer(computerId = 'computer') {
  if (computerId === 'computer') return preparedComputer;
  return startComputer(computerId);
}
async function startComputer(computerId = 'computer') {
  const server = createServer();
  let starts = 0;
  let sends = 0;
  let nativeStarts = 0;
  const faults = { failRemoval: false, delayStart: false, stallInterrupt: false };
  const startReply = Promise.withResolvers<void>();
  const interruptReply = Promise.withResolvers<void>();
  function grant(_thread: string, _conversation: string, token: string) {
    if (!token && faults.failRemoval) {
      faults.failRemoval = false;
      return Promise.reject(new Error('private-cleanup-canary'));
    }
    return Promise.resolve();
  }
  function credential() {
    return { value: 'fixture-bridge', expiresAt: Date.now() + 120_000 };
  }
  const executedThreads: string[] = [];
  const runningProcesses = new Set<string>();
  const interruptedThreads: string[] = [];
  const closedThreads: string[] = [];
  let closedSessions = 0;
  function privateSession() {
    const lifetime = Promise.withResolvers<void>();
    let threadId: string | undefined;
    let closed = false;
    function close() {
      if (!closed) {
        closedSessions++;
        if (threadId) {
          closedThreads.push(threadId);
        }
      }
      closed = true;
      lifetime.resolve();
    }
    async function rpc(method: string, params: Record<string, unknown>) {
      if (method === 'thread/start') {
        expect(params).not.toHaveProperty('threadId');
        expect(JSON.stringify(params)).not.toContain('Private routine instructions');
        nativeStarts++;
        threadId = `native-thread-${nativeStarts}`;
      }
      if (method === 'turn/interrupt') {
        interruptedThreads.push(String(params['threadId']));
        if (faults.stallInterrupt) {
          await interruptReply.promise;
        }
      }
      if (method === 'turn/start') {
        expect(closed).toBe(false);
        expect(params['threadId']).toBe(threadId);
        expect(JSON.stringify(params)).toContain('Private routine instructions');
        executedThreads.push(String(threadId));
        runningProcesses.add(String(threadId));
        starts++;
        if (faults.delayStart) {
          await startReply.promise;
        }
      }
      return Promise.resolve({ thread: { id: threadId, ephemeral: true, path: null },
        turn: { id: 'recorded-turn' } });
    }
    const session = { rpc, close, closed: lifetime.promise };
    return Promise.resolve(session);
  }
  const driver = { rpc: forbidden, grant, credential, privateSession, journal: `${directory}/journal` };
  let channel = bridgeChannel(server, driver);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Fixture unavailable');
  const pair = generateKeyPairSync('ec', { namedCurve: 'P-256',
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' } });
  await writeFile(`${directory}/signing.pem`, pair.privateKey, { mode: 0o600 });
  const tokens = await tokenIssuer({ privateKeyPath: `${directory}/signing.pem`,
    issuer: 'https://routine.test/' });
  const connection = { computerId, assistantId: 'sales-assistant',
    bearer: 'fixture-bridge', url: `ws://127.0.0.1:${address.port}/bridge` };
  const options = { silo: 'test', store: nats.store, binding };
  let link = await connectBridge(options, connection, tokens);
  function trackFrames() {
    const send = link.socket.send.bind(link.socket);
    function tracked(bytes: Parameters<typeof send>[0]) {
      if (typeof bytes === 'string') {
        const frame = frameSchema.parse(JSON.parse(bytes));
        if (frame['type'] === 'turn') sends++;
      }
      send(bytes);
    }
    vi.spyOn(link.socket, 'send').mockImplementation(tracked);
  }
  trackFrames();
  function wake() {
    return Promise.resolve(link);
  }
  async function restart() {
    link.socket.terminate();
    await link.settled();
    await channel.close();
    channel = bridgeChannel(server, driver);
    link = await connectBridge(options, connection, tokens);
    trackFrames();
  }
  function finish(threadId: string, nativeTurnId = 'recorded-turn') {
    if (nativeTurnId === 'recorded-turn') runningProcesses.delete(threadId);
    channel.notification({ method: 'turn/completed', params: {
      threadId, turn: { id: nativeTurnId, status: 'completed' } } });
  }
  let closed = false;
  async function close() {
    if (closed) return;
    closed = true;
    startReply.resolve();
    interruptReply.resolve();
    link.socket.terminate();
    await channel.close();
    await link.settled();
    server.close();
  }
  function executed() {
    if (link.socket.readyState === link.socket.CLOSED) {
      throw new Error(`Recording bridge closed: ${link.rejection ?? 'unavailable'}`);
    }
    return starts === 1;
  }
  return { wake, restart, close, executed, get starts() { return starts; },
    get sends() { return sends; }, get nativeStarts() { return nativeStarts; },
    get closedSessions() { return closedSessions; }, executedThreads, interruptedThreads, closedThreads, tokens, faults,
    runningProcesses, releaseStart: startReply.resolve, finish, get channel() { return channel; } };
}
async function savedStarts() {
  const rows = await history(nats.store, 'computer-sales-assistant', 'test');
  function started(row: typeof rows[number]) {
    return row.event.type === 'computer.turn_started';
  }
  return rows.filter(started);
}
async function handsOffOnce() {
  const authority = sender();
  const computer = await recordingComputer();
  const root = actor.state.roots[0]!;
  const budgetPosition = await nats.store.head('budget-test');
  const head = nats.store.head.bind(nats.store);
  let activity = 0;
  let startAppends = 0;
  let conflicted = false;
  const append = nats.store.append.bind(nats.store);
  async function trackStart(...args: Parameters<typeof append>) {
    const proposed = proposedEvent.parse(args[0].event);
    if (proposed.type === 'computer.turn_started') startAppends++;
    return append(...args);
  }
  vi.spyOn(nats.store, 'append').mockImplementation(trackStart);
  async function unrelated(target?: string, deadline?: number) {
    // Keep traffic flowing through preparation, then force one publication conflict.
    if (startAppends > 0 && (target === undefined || conflicted)) return head(target, deadline);
    if (startAppends === 0 && activity >= 4) return head(target, deadline);
    if (startAppends > 0) conflicted = true;
    activity++;
    await nats.seed([record(`busy-${activity}`, 'conversation-other', 'agent.turn_started',
      { conversationId: 'other', turnId: `other-${activity}`, assistantId: 'sales-assistant' })]);
    return head(target, deadline);
  }
  async function wake() {
    advanceWake();
    // Hold fixture time after the long wake so slow scheduling cannot end the send window.
    const afterWake = performance.now();
    vi.spyOn(performance, 'now').mockReturnValue(afterWake);
    vi.spyOn(nats.store, 'head').mockImplementation(unrelated);
    return computer.wake();
  }
  try {
    const results = await Promise.all([authority.send(wake), sender().send(wake)]);
    expect(results).toContainEqual({ status: 'sent' });
    await until(computer.executed);
    const starts = await savedStarts();
    expect(starts).toHaveLength(1);
    expect(starts[0]!.event.data).toMatchObject({ turnId, messageId,
      rootId: actor.state.roots[0]!.rootId, threadId: selection.threadId });
    expect(await readFile(`${directory}/journal.executions`, 'utf8')).toBe(`${turnId}\n`);
    expect(await authority.send(computer.wake)).toEqual({ status: 'unknown' });
    await computer.restart();
    expect(await sender().send(computer.wake)).toEqual({ status: 'unknown' });
    expect(computer.starts).toBe(1);
    expect(computer.nativeStarts).toBe(1);
    expect(computer.sends).toBe(1);
    expect(await savedStarts()).toHaveLength(1);
    expect(actor.state.roots).toHaveLength(1);
    expect(activity).toBeGreaterThan(2);
    expect(startAppends).toBe(2);
    expect(await nats.store.head('budget-test')).toBe(budgetPosition);
    expect(actor.state.reservations).toEqual([]);
    expect(rootTotals(actor.state, root.rootId)).toEqual({
      settledCents: 0, heldCents: 0, availableCents: 1000 });
    const rows = await history(nats.store, `conversation-${conversationId}`, 'test');
    expectRoutineInput(rows);
  } finally { await computer.close(); }
}
it('hands an admitted routine to the real bridge and journal once with distinct ids', handsOffOnce);

function advanceWake() {
  advanceWorkerTime(14_000);
  advanceRoutineFixtureClock(14_000);
}
async function refusesAfterWake(kind: string) {
  const authority = sender();
  const computer = await recordingComputer();
  let wakes = 0;
  async function wake() {
    wakes++;
    advanceWake();
    if (kind === 'Stop') {
      const root = actor.state.roots[0]!;
      const subject = `conversation-${conversationId}`;
      await nats.seed([record('stop', subject, 'agent.turn_stop_requested',
        { conversationId, turnId, requestedBy: 'alice' })]);
      const position = await nats.store.head(subject);
      await actor.stopRoot(root.rootId, 'requester_stop', subject, position);
    } else if (kind === 'owner Stop') {
      const request = { ...input, changeId: 'orders:stop-1',
        expectedPosition: await nats.store.head('routine-orders'),
        expectedDefinitionRevision: 1, expectedScheduleRevision: 1, expectedControlRevision: 1 };
      await requestRoutineStop(nats.store, binding, 'alice', request);
    } else if (kind === 'owner Pause' || kind === 'owner Retire') {
      const request = { routineId: 'orders', changeId: 'orders:control-1',
        expectedPosition: await nats.store.head('routine-orders'),
        expectedDefinitionRevision: 1, expectedScheduleRevision: 1, expectedControlRevision: 1 };
      const command = kind === 'owner Pause' ? pauseRoutine : retireRoutine;
      await command(nats.store, binding, 'alice', request);
      expect(actor.state.roots[0]!.stop).toBeUndefined();
    } else {
      await changes(kind);
    }
    return computer.wake();
  }
  try {
    expect(await authority.send(wake)).toEqual({ status: 'unknown' });
    expect(wakes).toBe(1);
    expect(computer.sends).toBe(0);
    expect(computer.starts).toBe(0);
    expect(await savedStarts()).toEqual([]);
    expect(await authority.send(computer.wake)).toEqual({ status: 'unknown' });
  } finally { await computer.close(); }
}
it.each(['member', 'grant', 'expiry', 'routine.paused', 'computer', 'Stop', 'owner Stop',
  'owner Pause', 'owner Retire'])(
  'sends nothing after fourteen-second wake and %s', refusesAfterWake);

async function inert(enabled: boolean, replay: boolean) {
  const before = await nats.store.head();
  const wake = vi.fn(forbidden);
  const authority = enabled ? sender(enabled, replay)
    : createRoutineSender({}, nats.store, worker(), input, selection, 'sender-attempt');
  expect(await authority.send(wake)).toEqual({ status: 'unknown' });
  expect(wake).not.toHaveBeenCalled();
  expect(await nats.store.head()).toBe(before);
}
it.each([[false, false], [true, true]])('does not wake or send enabled=%s replay=%s', inert);

async function losesReply(stage: string) {
  const computer = await recordingComputer();
  const authority = sender();
  function currentAuthority() { return authority; }
  const append = nats.store.append.bind(nats.store);
  let lost = false;
  async function loseStart(...args: Parameters<typeof append>) {
    const result = await append(...args);
    const proposed = proposedEvent.parse(args[0].event);
    if (!lost && proposed.type === stage) {
      expect(result.status).toBe('appended');
      lost = true;
      forbidden();
    }
    return result;
  }
  async function wake() {
    const link = await computer.wake();
    if (stage === 'send') {
      const send = link.socket.send.bind(link.socket);
      function loseSend(bytes: Parameters<typeof send>[0]) {
        const text = z.string().parse(bytes);
        const frame = frameSchema.parse(JSON.parse(text));
        expect(frame['type']).toBe('turn');
        send(bytes);
        lost = true;
        forbidden();
      }
      vi.spyOn(link.socket, 'send').mockImplementationOnce(loseSend);
    }
    return link;
  }
  vi.spyOn(nats.store, 'append').mockImplementation(loseStart);
  try {
    await sendWithFixtureTime(currentAuthority, wake);
    function replyLost() {
      return lost;
    }
    await until(replyLost);
    if (stage === 'send') {
      function refused() {
        return computer.closedSessions === 1;
      }
      await until(refused);
      expect(computer.starts).toBe(0);
    }
    expect(await authority.send(computer.wake)).toEqual({ status: 'unknown' });
    await computer.restart();
    expect(await sender().send(computer.wake)).toEqual({ status: 'unknown' });
    expect(computer.starts).toBeLessThanOrEqual(1);
    expect(computer.sends).toBe(stage === 'routine.run_activation_admitted' ? 0 : 1);
    expect((await savedStarts()).length).toBeLessThanOrEqual(1);
    expect(actor.state.roots).toHaveLength(1);
  } finally { await computer.close(); }
}
it.each(['routine.run_activation_admitted', 'send', 'computer.turn_started'])(
  'never redelivers after losing %s reply', losesReply);


async function refusesChangedStart(field: string) {
  const authority = sender();
  const computer = await recordingComputer();
  const link = await computer.wake();
  const send = link.socket.send.bind(link.socket);
  function alter(bytes: Parameters<typeof send>[0]) {
    const text = z.string().parse(bytes);
    const frame = frameSchema.parse(JSON.parse(text));
    expect(frame['type']).toBe('turn');
    frame[field] = 'different';
    send(JSON.stringify(frame));
  }
  vi.spyOn(link.socket, 'send').mockImplementationOnce(alter);
  function closed() {
    return link.socket.readyState === link.socket.CLOSED || computer.closedSessions > 0;
  }
  const monotonicClock = holdFixtureClock();
  try {
    await authority.send(computer.wake);
    await until(closed);
    expect(await savedStarts()).toEqual([]);
    expect(computer.starts).toBe(0);
  } finally {
    monotonicClock.mockRestore();
    await computer.close();
  }
}
it.each(['messageId', 'id', 'rootId', 'senderAttemptId', 'threadId',
  'conversationId', 'assistantId', 'requesterId'])(
  'refuses changed %s through real report admission', refusesChangedStart);

async function changesAtStartAppend() {
  const authority = sender();
  const computer = await recordingComputer();
  const append = nats.store.append.bind(nats.store);
  let attempted = false;
  async function loseOwnership(...args: Parameters<typeof append>) {
    const proposed = proposedEvent.parse(args[0].event);
    if (proposed.type === 'computer.turn_started') {
      attempted = true;
      loseWorker();
    }
    return append(...args);
  }
  vi.spyOn(nats.store, 'append').mockImplementation(loseOwnership);
  function reachedAppend() {
    return attempted;
  }
  try {
    await authority.send(computer.wake);
    await until(reachedAppend);
    const link = await computer.wake();
    await link.settled();
    expect(await savedStarts()).toEqual([]);
    expect(computer.starts).toBe(0);
  } finally { await computer.close(); }
}
it('rechecks live authority inside the computer start append', changesAtStartAppend);


async function wrongComputerLink() {
  const computer = await recordingComputer('other-computer');
  try {
    expect(await sender().send(computer.wake)).toEqual({ status: 'unknown' });
    expect(computer.sends).toBe(0);
    expect(await savedStarts()).toEqual([]);
  } finally { await computer.close(); }
}
it('keeps routine instructions off a connection for another computer', wrongComputerLink);

type RoutineChange = { status: 'pending' | 'started' | 'applied' };

async function expectRefusedStart(computer: typeof preparedComputer, change: RoutineChange) {
  const wake = vi.fn(computer.wake);
  const result = await sendWithFixtureTime(sender, wake);
  expect(result).toEqual({ status: 'unknown' });
  expect(wake, 'The sender must reach the computer').toHaveBeenCalledTimes(1);
  // An early refusal can leave the prepared session open without sending a turn.
  expect(computer.sends, 'The sender must send one turn to the bridge').toBe(1);
  expect(change.status, 'The change must take effect at the computer start').toBe('applied');
  const link = await computer.wake();
  function completed() {
    return computer.starts > 0 || computer.closedSessions > 0 ||
      link.socket.readyState === link.socket.CLOSED;
  }
  await until(completed);
  expect(computer.starts).toBe(0);
  expect(link.socket.readyState).toBe(link.socket.OPEN);
}

async function refusesLateChangeWithDelay(kind: string, publicationClock?: ManualClock) {
  const computer = await recordingComputer();
  const append = nats.store.append.bind(nats.store);
  const change: RoutineChange = { status: 'pending' };
  async function changed(...args: Parameters<typeof append>) {
    const proposed = proposedEvent.parse(args[0].event);
    if (publicationClock && proposed.type === 'computer.turn_started') {
      publicationClock.advance(2100);
    }
    const result = await append(...args);
    if (change.status === 'pending' && proposed.type === 'computer.turn_started' &&
        result.status === 'appended') {
      change.status = 'started';
      if (kind === 'Stop') {
        const stopped = stoppedRoutineBudget(actor.state.roots[0]!.rootId);
        await nats.seed([stopped]);
      } else if (kind === 'budget ceiling') {
        await setRoutineBudgetToZero(actor);
      } else if (kind === 'payer') {
        const removed = { teamId: 'sales', memberId: 'alice', removedBy: 'admin' };
        const removal = record('late-payer', 'team-sales', 'team.member_removed', removed);
        await nats.seed([removal]);
      } else {
        await changes(kind);
      }
      change.status = 'applied';
    }
    return result;
  }
  vi.spyOn(nats.store, 'append').mockImplementation(changed);
  try {
    await expectRefusedStart(computer, change);
    expect(await savedStarts()).toHaveLength(1);
  } finally {
    await computer.close();
  }
}
async function refusesLateChange(kind: string) {
  await refusesLateChangeWithDelay(kind);
}
it.each(['Stop', 'budget ceiling', 'grant', 'payer', 'worker', 'routine.paused', 'member',
  'computer'])(
  'refuses late %s after saving the start and before releasing credentials', refusesLateChange);

async function refusesLatePayerAfterSlowPublication() {
  await checkSlowPayerPublication(refusesLateChangeWithDelay);
}
it('reaches the late payer refusal after a slow start publication',
  refusesLatePayerAfterSlowPublication);


async function acceptsOtherThread() {
  const computer = await recordingComputer();
  const append = nats.store.append.bind(nats.store);
  let injected = false;
  async function changed(...args: Parameters<typeof append>) {
    const proposed = proposedEvent.parse(args[0].event);
    if (!injected && proposed.type === 'computer.turn_started') {
      injected = true;
      const otherStart = { assistantId: 'sales-assistant', computerId: 'computer',
        conversationId: 'another-chat', turnId: 'another-turn', threadId: 'another-thread',
        requesterId: 'alice', task: 'chat_turn', executionMode: 'restricted' };
      const started = record('other-start', 'computer-sales-assistant',
        'computer.turn_started', otherStart);
      await nats.seed([started]);
    }
    return append(...args);
  }
  vi.spyOn(nats.store, 'append').mockImplementation(changed);
  try {
    await sendWithFixtureTime(sender, computer.wake);
    const link = await computer.wake();
    function completed() {
      return computer.starts > 0 || link.socket.readyState === link.socket.CLOSED;
    }
    await until(completed);
    expect(injected).toBe(true);
    expect(computer.starts).toBe(1);
    expect(await savedStarts()).toHaveLength(2);
  } finally {
    await computer.close();
  }
}
it('retries an unsaved start after another computer thread advances its stream', acceptsOtherThread);


async function refusesRelevantComputerChange(kind: string) {
  const computer = await recordingComputer();
  const append = nats.store.append.bind(nats.store);
  const change: RoutineChange = { status: 'pending' };
  async function changeBeforeAppend(...args: Parameters<typeof append>) {
    const proposed = proposedEvent.parse(args[0].event);
    if (change.status === 'pending' && proposed.type === 'computer.turn_started') {
      change.status = 'started';
      if (kind === 'replacement') {
        await changes('computer');
      } else {
        const competingStart = { assistantId: 'sales-assistant', computerId: 'computer',
          conversationId, turnId: 'competing-turn', threadId: selection.threadId,
          requesterId: 'alice', task: 'chat_turn', executionMode: 'restricted' };
        const competing = record('competing-start', 'computer-sales-assistant',
          'computer.turn_started', competingStart);
        await nats.seed([competing]);
      }
      change.status = 'applied';
    }
    return append(...args);
  }
  vi.spyOn(nats.store, 'append').mockImplementation(changeBeforeAppend);
  try {
    await expectRefusedStart(computer, change);
    const starts = await savedStarts();
    for (const start of starts) {
      expect(start.event.data).not.toMatchObject({ turnId });
    }
  } finally {
    await computer.close();
  }
}
it.each(['replacement', 'selected thread'])(
  'refuses %s activity while saving the computer start', refusesRelevantComputerChange);

async function keepsNativeSession() {
  const computer = preparedComputer;
  const link = await computer.wake();
  const second = await link.prepareRoutineThread(preparationIdentity('other-turn'));
  expect(second).toBe('native-thread-2');
  expect(selection.threadId).toBe('native-thread-1');
  const result = await sendWithFixtureTime(sender, computer.wake);
  expect(result).toEqual({ status: 'sent' });
  await until(computer.executed);
  expect(computer.nativeStarts).toBe(2);
  expect(computer.executedThreads).toEqual(['native-thread-1']);
  expect(actor.state.roots[0]).toMatchObject({ threadId: 'native-thread-1' });
  expect(await savedStarts()).toHaveLength(1);
}
it('retains the first native session when another start returns a distinct id', keepsNativeSession);

async function refusesSecondPreparation() {
  const link = await preparedComputer.wake();
  let refusal: unknown;
  function rememberRefusal(error: unknown) {
    refusal = error;
  }
  const preparation = link.prepareRoutineThread(preparationIdentity());
  const settled = preparation.catch(rememberRefusal);
  function promptlyRefused() {
    expect(refusal).toEqual(new Error('Routine thread unavailable'));
  }
  await vi.waitFor(promptlyRefused);
  await settled;
  expect(link.socket.readyState).toBe(link.socket.OPEN);
  expect(preparedComputer.nativeStarts).toBe(1);
  expect(preparedComputer.starts).toBe(0);
  function released() {
    return preparedComputer.closedSessions === 1;
  }
  await until(released);
}
it('refuses a second preparation for the same turn and closes its private session',
  refusesSecondPreparation);

async function refusesExpiredPreparation() {
  const clock = Date.now();
  function expired() { return clock + 61_000; }
  const dateClock = vi.spyOn(Date, 'now');
  dateClock.mockImplementation(expired);
  const link = await preparedComputer.wake();
  await sender().send(preparedComputer.wake);
  function finished() {
    return link.socket.readyState === link.socket.CLOSED || preparedComputer.closedSessions === 1;
  }
  await until(finished);
  expect(preparedComputer.starts).toBe(0);
  expect(preparedComputer.nativeStarts).toBe(1);
}
it('refuses delivery after the empty private session expires', refusesExpiredPreparation);


async function saveProhibition(
  kind: 'Stop' | 'Pause' | 'Retire' | 'Access' | 'Denied' | 'Expired' | 'Admin',
) {
  const request = { routineId: 'orders', changeId: 'orders:bridge-stop',
    expectedPosition: await nats.store.head('routine-orders'),
    expectedDefinitionRevision: 1, expectedScheduleRevision: 1, expectedControlRevision: 1 };
  if (kind === 'Denied' || kind === 'Expired') {
    const cause = await routineAsk(nats.store, kind);
    const { changeId: _change, ...expected } = request;
    return stopRoutineAfterApproval(nats.store, 'test',
      { ...expected, occurrenceId: 'occurrence', cause });
  }
  if (kind === 'Access') {
    const removed = event('removed-alice', 'member-alice', 'member.removed');
    await nats.seed([removed]);
    const { changeId: _change, ...expected } = request;
    const cause = { eventId: removed.id, position: await nats.store.head(removed.subject) };
    return pauseRoutineAfterRemoval(nats.store, 'test',
      { ...expected, occurrenceId: 'occurrence', cause });
  }
  if (kind === 'Admin') {
    await apply([joinedMember('admin')]);
    const receipt = await pauseRoutineAsAdmin(nats.store, binding, 'admin', request);
    const auth = memberAuthorisation(binding, nats.store);
    expect((await auth.conversation('admin', conversationId, 'read')).allowed).toBe(false);
    return receipt;
  }
  if (kind === 'Stop') {
    return requestRoutineStop(nats.store, binding, 'alice', { ...request, occurrenceId: 'occurrence' });
  }
  const command = kind === 'Pause' ? pauseRoutine : retireRoutine;
  return command(nats.store, binding, 'alice', request);
}
async function pollRoutine() {
  const link = await preparedComputer.wake();
  function connected() {
    return link;
  }
  function connectionId() {
    return 1;
  }
  const options = { silo: 'test', store: nats.store, db: undefined! };
  const logger = createLogger('routine-stop-test', { level: 'silent' });
  const processor = assistantProcessor(options, preparedComputer.tokens, new Set(), forbidden,
    connectionId, logger, connected);
  const sessions = [{ conversationId, assistantId: 'sales-assistant', createdBy: 'alice',
    mode: 'agent_session' as const, createdAt: new Date().toISOString(), assistantKind: 'team' as const }];
  await Promise.all(processor.pollRoutines(sessions));
}
async function runningProhibition(
  kind: 'Stop' | 'Pause' | 'Retire' | 'Access' | 'Denied' | 'Expired' | 'Admin',
) {
  await startRunning();
  await saveProhibition(kind);
  const observed = performance.now();
  await pollRoutine();
  function interrupted() {
    expect(preparedComputer.interruptedThreads).toEqual([selection.threadId]);
  }
  await vi.waitFor(interrupted);
  expect(performance.now() - observed).toBeLessThan(2000);
  await Promise.all([pollRoutine(), pollRoutine()]);
  interrupted();
  const link = await preparedComputer.wake();
  expect(link.socket.readyState).toBe(link.socket.OPEN);
  expect(preparedComputer.closedSessions).toBe(0);
  const rows = await history(nats.store, 'routine-orders', 'test');
  let state;
  for (const row of rows) state = foldRoutine(state, row.event);
  expect(state?.activeRun?.occurrenceId).toBe('occurrence');
  expect(state?.lastRun).toBeNull();
}
it.each(['Stop', 'Pause', 'Retire', 'Access', 'Denied', 'Expired', 'Admin'] as const)(
  'polls saved %s and interrupts only the accepted native routine turn once', runningProhibition);


async function startRunning() {
  expect(await sendWithFixtureTime(sender, preparedComputer.wake)).toEqual({ status: 'sent' });
  await until(preparedComputer.executed);
  return preparedComputer.wake();
}

async function savedCompanySuccess(responseBeforeDecision = false,
  failure?: 'unknown_response' | 'missing_settlement' | 'unmatched_permit') {
  const root = actor.state.roots[0]!;
  const routineRows = await history(nats.store, 'routine-orders', 'test');
  let state: RoutineState | undefined;
  for (const row of routineRows) state = foldRoutine(state, row.event);
  const run = state?.activeRun;
  if (!run) throw new Error('Fixture run missing');
  const requestId = '00000000-0000-4000-8000-000000000106';
  const permitId = 'company-permit';
  const call = { conversationId, turnId, callId: 'company-call',
    serverId: 'company-server', toolName: 'read' };
  const definition = run.definition;
  const release = { requestId, permitId, connectionId: definition.connectionId,
    profileId: definition.profileId, leaseId: 'lease', generation: 1,
    purpose: 'tool_call', userId: definition.ownerId, ownerId: definition.ownerId,
    ownerKind: 'company', assistantId: root.assistantId, computerId: root.computerId,
    computerGeneration: root.generation, conversationId, turnId,
    threadId: root.threadId, serverId: call.serverId, toolName: call.toolName,
    profileRevision: definition.profileRevision, selectionRevision: 1, policyRevision: 1,
    argumentsDigest: 'a'.repeat(64), scopeDigest: 'b'.repeat(64),
    accountDigest: 'c'.repeat(64), issuedAt: 1_800_000_000_000,
    expiresAt: 1_800_000_030_000, routineId: 'orders', occurrenceId: 'occurrence',
    companyAccountId: definition.companyAccountId, payingGroupId: root.payingGroupId,
    connectionRevision: definition.connectionRevision, schemaDigest: 'd'.repeat(64),
    toolRevision: 'e'.repeat(64), approvalId: 'f'.repeat(64), rootId: root.rootId,
    destinationDigest: '0'.repeat(64) };
  const decision = record('company-decision', `decision-${requestId}`, 'decision.recorded', {
    ...call, requestId, requesterId: root.requesterId, assistantId: root.assistantId,
    permitId: failure === 'unmatched_permit' ? 'other-permit' : permitId,
    route: 'mcp', outcome: 'allow', reason: 'approval_used',
    contextDigest: '1'.repeat(64), release });
  decision.source = 'models';
  decision.principal = { kind: 'system', id: 'models' };
  decision.correlation = { approval: release.approvalId };
  const response = record('company-response', `decision-${requestId}`,
    'tool.dispatch_recorded', { ...call, requestId, logicalRequestId: '2'.repeat(64),
      startedAt: new Date().toISOString(), durationMs: 3,
      outcome: failure === 'unknown_response' ? 'outcome_unknown' : 'responded',
      evidence: failure === 'unknown_response' ? 'transport_uncertain' : 'response_received' });
  response.source = 'models';
  response.principal = { kind: 'system', id: 'models' };
  const companyEvents = responseBeforeDecision ? [response, decision] : [decision, response];
  await nats.seed(companyEvents);
  const privateResult = record('company-private-result', `conversation-${conversationId}`,
    'agent.tool_call_finished', { ...call, status: 'completed' });
  privateResult.source = 'computer-bridge';
  privateResult.principal = { kind: 'agent', id: root.assistantId };
  await nats.seed([privateResult]);
  const resultReference = { eventId: privateResult.id,
    position: await nats.store.head(privateResult.subject) };
  const modelCall = { model: 'gpt-6-luna', priceTableId,
    computerId: root.computerId, generation: root.generation,
    requesterId: root.requesterId, assistantId: root.assistantId,
    conversationId, turnId, threadId: root.threadId,
    payingGroupId: root.payingGroupId, contextDigest: '1'.repeat(64) };
  const reservationId = await actor.beginCall(modelCall, undefined, undefined,
    root.rootId);
  const settlement = envelope('test', `effect-${reservationId}`, 'effect.resolved', {
    reservationId, permitId: reservationId, settledCents: 260, outcome: 'settled',
    resolvedBy: 'alice', evidence: [{ kind: 'provider_receipt', reference: 'receipt',
      digest: '0'.repeat(64), amountCents: 260 }] });
  settlement.principal = { kind: 'human', id: 'alice' };
  if (failure !== 'missing_settlement') await actor.settle(settlement);
  return { requestId, resultReference, reservationId, root };
}

async function completedNativeTurn() {
  preparedComputer.finish(selection.threadId);
  let closure: Awaited<ReturnType<typeof history>>[number] | undefined;
  async function savedClosure() {
    const rows = await history(nats.store, 'computer-sales-assistant', 'test');
    closure = rows.find(row => row.event.type === 'computer.turn_closed');
    expect(closure).toBeDefined();
  }
  await vi.waitFor(savedClosure);
  expect(closure!.event.data).toMatchObject({ conversationId, turnId,
    task: 'chat_turn', assistantId: 'sales-assistant', computerId: 'computer',
    requesterId: 'alice' });
  const terminalEvidence = { eventId: closure!.event.id, position: closure!.sequence };
  await actor.stopRoot(actor.state.roots[0]!.rootId, 'turn_ended',
    'computer-sales-assistant', terminalEvidence.position);
  return terminalEvidence;
}

async function checkedCompanyResultToFinish() {
  const before = await history(nats.store, 'routine-orders', 'test');
  expect(before.some(row => row.event.type === 'routine.run_send_release_authorised')).toBe(false);
  await startRunning();
  const released = await history(nats.store, 'routine-orders', 'test');
  expect(released.some(row => row.event.type === 'routine.run_send_release_authorised')).toBe(true);
  const proof = await savedCompanySuccess();
  const request = { routineId: 'orders', occurrenceId: 'occurrence',
    terminalEvidence: { eventId: 'missing', position: 1 },
    successEvidence: { requestId: proof.requestId,
      resultReference: proof.resultReference, reservationId: proof.reservationId } };
  await expect(finishRoutine(nats.store, 'test', request, { enabled: true }))
    .rejects.toThrow('Routine finish refused');
  request.terminalEvidence = await completedNativeTurn();
  const first = await finishRoutine(nats.store, 'test', request, { enabled: true });
  expect(await finishRoutine(nats.store, 'test', request, { enabled: true })).toEqual(first);
  const rows = await history(nats.store, 'routine-orders', 'test');
  const finished = rows.filter(row => row.event.type === 'routine.run_finished');
  expect(finished).toHaveLength(1);
  expect(finished[0]!.event.data).toMatchObject({ outcome: 'succeeded',
    resultReference: proof.resultReference, settledCents: 260, heldCents: 0 });
  const decisionPosition = await nats.store.head(`decision-${proof.requestId}`);
  const conversationPosition = await nats.store.head(`conversation-${conversationId}`);
  const completedRuns = new Map<string, NonNullable<RoutineState['activeRun']>>();
  let replayed: RoutineState | undefined;
  for (const row of rows) {
    replayed = foldRoutineHistory(replayed, row.event, completedRuns);
  }
  expect(replayed?.activeRun).toBeNull();
  expect(replayed?.lastRun).toMatchObject({ outcome: 'succeeded',
    resultReference: proof.resultReference, settledCents: 260 });
  expect(await nats.store.head(`decision-${proof.requestId}`)).toBe(decisionPosition);
  expect(await nats.store.head(`conversation-${conversationId}`)).toBe(conversationPosition);
  expect(preparedComputer.sends).toBe(1);
  expect(preparedComputer.starts).toBe(1);
  expect(actor.state.reservations).toHaveLength(1);
  const budgetRows = await history(nats.store, 'budget-test', 'test');
  expect(budgetRows.filter(row => row.event.type === 'budget.settled')).toHaveLength(1);
  const conversationRows = await history(nats.store, `conversation-${conversationId}`, 'test');
  expect(conversationRows.filter(row => row.event.type === 'agent.tool_call_finished'))
    .toHaveLength(1);
  await apply([joinedMember('bob')]);
  const auth = memberAuthorisation(binding, nats.store);
  expect((await auth.conversation('bob', conversationId, 'read')).allowed).toBe(false);
}
it('links one checked send to a private result and finished run only after native closure',
  checkedCompanyResultToFinish, 25_000);

async function responseBeforeCompanyDecision() {
  await startRunning();
  const proof = await savedCompanySuccess(true);
  const terminalEvidence = await completedNativeTurn();
  const request = { routineId: 'orders', occurrenceId: 'occurrence', terminalEvidence,
    successEvidence: { requestId: proof.requestId,
      resultReference: proof.resultReference, reservationId: proof.reservationId } };
  await expect(finishRoutine(nats.store, 'test', request, { enabled: true }))
    .rejects.toThrow('Routine finish refused');
  const rows = await history(nats.store, 'routine-orders', 'test');
  expect(rows.some(row => row.event.type === 'routine.run_finished')).toBe(false);
}
it('refuses a response saved before its company Allow decision',
  responseBeforeCompanyDecision, 25_000);

async function incompleteCompanyResult(failure: 'unknown_response' | 'missing_settlement' |
  'unmatched_permit') {
  await startRunning();
  const proof = await savedCompanySuccess(false, failure);
  const terminalEvidence = await completedNativeTurn();
  const request = { routineId: 'orders', occurrenceId: 'occurrence', terminalEvidence,
    successEvidence: { requestId: proof.requestId,
      resultReference: proof.resultReference, reservationId: proof.reservationId } };
  await expect(finishRoutine(nats.store, 'test', request, { enabled: true }))
    .rejects.toThrow('Routine finish refused');
  const rows = await history(nats.store, 'routine-orders', 'test');
  expect(rows.some(row => row.event.type === 'routine.run_finished')).toBe(false);
  expect(actor.state.reservations).toHaveLength(1);
}
it.each(['unknown_response', 'missing_settlement', 'unmatched_permit'] as const)(
  'holds a checked run when its company proof has %s', incompleteCompanyResult, 25_000);

async function ceilingChangeAtFinalRelease(scope: 'paying_group' | 'assistant') {
  const fixtureTime = performance.now();
  vi.spyOn(performance, 'now').mockImplementation(() => fixtureTime);
  const append = nats.store.append.bind(nats.store);
  let changed = false;
  async function saveLimitBeforeRelease(...args: Parameters<typeof append>) {
    const proposed = proposedEvent.parse(args[0].event);
    if (proposed.type === 'routine.run_send_release_authorised' && !changed) {
      changed = true;
      const scopeId = scope === 'paying_group' ? 'sales' : 'sales-assistant';
      await actor.configure({ scope, scopeId, ceilingCents: 0, setBy: 'admin' });
    }
    return append(...args);
  }
  vi.spyOn(nats.store, 'append').mockImplementation(saveLimitBeforeRelease);
  expect(await sender().send(preparedComputer.wake)).toEqual({ status: 'unknown' });
  expect(changed).toBe(true);
  expect(preparedComputer.sends).toBe(0);
  expect(preparedComputer.starts).toBe(0);
  const rows = await history(nats.store, 'routine-orders', 'test');
  expect(rows.some(row => row.event.type === 'routine.run_send_release_authorised')).toBe(false);
}
it.each(['paying_group', 'assistant'] as const)(
  'refuses a %s ceiling change at the final release before native start',
  ceilingChangeAtFinalRelease, 25_000);
function interruptedOnce() {
  expect(preparedComputer.interruptedThreads).toEqual([selection.threadId]);
}
async function retriesRoutineStop(failure: 'send' | 'cleanup') {
  const link = await startRunning();
  const cleared = Promise.withResolvers<Record<string, unknown>>();
  function received(raw: Buffer) {
    const frame = frameSchema.parse(JSON.parse(raw.toString()));
    if (frame['type'] === 'private_output_cleared') {
      cleared.resolve(frame);
    }
  }
  link.socket.on('message', received);
  await saveProhibition('Stop');
  if (failure === 'send') {
    vi.spyOn(link.socket, 'send').mockImplementationOnce(forbidden);
  } else {
    preparedComputer.faults.failRemoval = true;
  }
  await pollRoutine();
  await new Promise(setImmediate);
  if (failure === 'cleanup') {
    expect(await cleared.promise).toMatchObject({ conversationId, turnId,
      threadId: selection.threadId });
  }
  expect(preparedComputer.interruptedThreads).toEqual([]);
  await pollRoutine();
  await vi.waitFor(interruptedOnce);
  expect(link.socket.readyState).toBe(link.socket.OPEN);
}
it.each(['send', 'cleanup'] as const)('retries failed routine Stop %s without closing neighbours',
  retriesRoutineStop);

async function delayedNativeStart() {
  preparedComputer.faults.delayStart = true;
  await startRunning();
  await saveProhibition('Pause');
  await pollRoutine();
  expect(preparedComputer.interruptedThreads).toEqual([]);
  preparedComputer.releaseStart();
  await vi.waitFor(interruptedOnce);
  await pollRoutine();
  interruptedOnce();
  expect(preparedComputer.starts).toBe(1);
}
it('cancels a delayed native start reply without executing another turn', delayedNativeStart);

async function runningNeighbour(link: Awaited<ReturnType<typeof preparedComputer.wake>>) {
  await apply([joinedMember('bob')]);

  const encrypted = ({ utterance: 'Private routine instructions' });
  await nats.seed([
    record('neighbour-chat', 'conversation-neighbour-chat', 'conversation.created',
      { conversationId: 'neighbour-chat', assistantId: 'sales-assistant', createdBy: 'bob',
        payingGroupId: 'billing', mode: 'agent_session' }),
    record('neighbour', 'conversation-neighbour-chat', 'message.posted',
      { conversationId: 'neighbour-chat', authorId: 'bob', authorKind: 'human',
        contentType: 'text', ...encrypted }),
    record('neighbour-start', 'computer-sales-assistant', 'computer.turn_started',
      { conversationId: 'neighbour-chat', turnId: 'neighbour', requesterId: 'bob',
        payingGroupId: 'billing', assistantId: 'sales-assistant', computerId: 'computer',
        threadId: 'native-thread-2', task: 'chat_turn', executionMode: 'restricted' }),
  ]);
  const frame = { type: 'turn', id: 'neighbour', conversationId: 'neighbour-chat',
    requesterId: 'bob', assistantId: 'sales-assistant', executionMode: 'restricted',
    text: 'Private routine instructions', token: 'preparing', expiresAt: Date.now() + 60_000 };
  link.socket.send(JSON.stringify(frame));
  function running() {
    expect(preparedComputer.starts).toBe(2);
  }
  await vi.waitFor(running, { timeout: 5000 });
}

async function boundedPrivateCleanup() {
  const link = await startRunning();
  await runningNeighbour(link);
  preparedComputer.faults.stallInterrupt = true;
  await saveProhibition('Retire');
  const observed = performance.now();
  await pollRoutine();
  await vi.waitFor(interruptedOnce);
  expect(preparedComputer.closedThreads).toEqual([]);
  function closed() {
    expect(preparedComputer.closedThreads).toEqual([selection.threadId]);
  }
  await vi.waitFor(closed, { timeout: 12_000 });
  expect(performance.now() - observed).toBeGreaterThanOrEqual(10_000);
  expect(performance.now() - observed).toBeLessThan(12_000);
  expect(link.socket.readyState).toBe(link.socket.OPEN);
  expect(preparedComputer.starts).toBe(2);
  preparedComputer.finish('native-thread-2');
  await link.settled();
}
it('closes only the uncooperative private routine process after ten seconds',
  boundedPrivateCleanup, 20_000);

async function rejectsChangedTarget(change: 'generation' | 'thread' | 'requester' | 'payer') {
  const link = await startRunning();
  await saveProhibition('Stop');
  if (change === 'generation') {
    await changes('computer');
  } else {
    // Challenge the live connection binding; saved admission remains the authority.
    const root = actor.state.roots[0]!;
    const changed = { ...root, task: 'chat_turn' as const, executionMode: 'restricted' as const };
    if (change === 'thread') {
      changed.threadId = 'replacement-thread';
    }
    if (change === 'requester') {
      changed.requesterId = 'bob';
    }
    if (change === 'payer') {
      changed.payingGroupId = 'billing';
    }
    await link.routines.accept(changed);
  }
  await pollRoutine();
  expect(preparedComputer.interruptedThreads).toEqual([]);
  expect(preparedComputer.closedSessions).toBe(0);
  expect(link.socket.readyState).toBe(link.socket.OPEN);
}
it.each(['generation', 'thread', 'requester', 'payer'] as const)(
  'does not interrupt a replacement %s binding', rejectsChangedTarget);

async function disconnectedRoutineStop() {
  const link = await startRunning();
  await saveProhibition('Stop');
  link.socket.terminate();
  await once(link.socket, 'close');
  await pollRoutine();
  await preparedComputer.restart();
  await pollRoutine();
  expect(preparedComputer.starts).toBe(1);
  expect(preparedComputer.interruptedThreads).toEqual([]);
  expect(await sender().send(preparedComputer.wake)).toEqual({ status: 'unknown' });
}
it('lost connection and replay cannot resurrect the prohibited routine', disconnectedRoutineStop);


async function stoppedBeforeGrant() {
  const link = await preparedComputer.wake();
  const sending = vi.spyOn(link.socket, 'send');
  const send = sending.getMockImplementation()!;
  let held: string | undefined;
  function holdGrant(bytes: Parameters<typeof send>[0]) {
    if (typeof bytes === 'string' && bytes.includes('"type":"ack"') && bytes.includes('"token"')) {
      held = bytes;
      return;
    }
    send(bytes, {});
  }
  sending.mockImplementation(holdGrant);
  expect(await sendWithFixtureTime(sender, preparedComputer.wake)).toEqual({ status: 'sent' });
  function acknowledged() {
    expect(held).toBeDefined();
  }
  await vi.waitFor(acknowledged, { timeout: 5000 });
  await saveProhibition('Stop');
  await pollRoutine();
  function closed() {
    expect(preparedComputer.closedSessions).toBe(1);
  }
  await vi.waitFor(closed);
  send(held!, {});
  await pollRoutine();
  expect(preparedComputer.starts).toBe(0);
  expect(preparedComputer.interruptedThreads).toEqual([]);
  expect(link.socket.readyState).toBe(link.socket.OPEN);
}
it('Stop before the start grant prevents execution even when the old grant arrives', stoppedBeforeGrant);

async function wrongTerminal() {
  const link = await startRunning();
  await saveProhibition('Stop');
  await pollRoutine();
  await vi.waitFor(interruptedOnce);
  preparedComputer.finish(selection.threadId, 'unrelated-completed-turn');
  await new Promise(setImmediate);
  await link.settled();
  expect(preparedComputer.closedSessions).toBe(0);
  preparedComputer.finish(selection.threadId);
  function closed() {
    expect(preparedComputer.closedSessions).toBe(1);
  }
  await vi.waitFor(closed);
  await link.settled();
  await pollRoutine();
  interruptedOnce();
}
it('retains Stopping after an unrelated terminal report and ends only the exact native turn',
  wrongTerminal);

async function prohibitionBeforeAdmission() {
  const link = await preparedComputer.wake();
  const append = nats.store.append.bind(nats.store);
  async function prohibitAfterReport(...args: Parameters<typeof append>) {
    const result = await append(...args);
    if (proposedEvent.parse(args[0].event).type === 'agent.turn_started') {
      await saveProhibition('Stop');
    }
    return result;
  }
  vi.spyOn(nats.store, 'append').mockImplementation(prohibitAfterReport);
  expect(await sender().send(preparedComputer.wake)).toEqual({ status: 'unknown' });
  function closed() {
    expect(preparedComputer.closedSessions).toBe(1);
  }
  await vi.waitFor(closed, { timeout: 5000 });
  expect(preparedComputer.starts).toBe(0);
  expect(link.socket.readyState).toBe(link.socket.OPEN);
}
it('prohibition before start admission refuses only the routine and keeps the shared bridge',
  prohibitionBeforeAdmission);

async function completedRoutineClearsOutput(kind: 'Stop' | 'Access' | 'Denied' | 'Expired' | 'Admin') {
  const link = await startRunning();
  const send = WebSocket.prototype.send.bind(link.socket);
  let stops = 0;
  function holdAcknowledgements(data: Parameters<typeof send>[0]) {
    if (typeof data === 'string') {
      const frame = frameSchema.parse(JSON.parse(data));
      if (frame['type'] === 'ack') return;
      if (frame['type'] === 'stop') stops++;
    }
    send(data);
  }
  vi.spyOn(link.socket, 'send').mockImplementation(holdAcknowledgements);
  preparedComputer.channel.notification({ method: 'item/agentMessage/delta',
    params: { threadId: selection.threadId, itemId: 'reply', delta: 'routine-private-canary' } });
  await delay(100);
  await link.settled();
  await saveProhibition(kind);
  preparedComputer.finish(selection.threadId);
  function closed() {
    expect(preparedComputer.closedSessions).toBe(1);
  }
  await vi.waitFor(closed);
  await delay(100);
  await link.settled();
  await pollRoutine();
  await delay(100);
  let replayed = false;
  function inspect(raw: Buffer) {
    if (raw.toString().includes('routine-private-canary')) replayed = true;
  }
  link.socket.on('message', inspect);
  send(JSON.stringify({ type: 'resume', since: 0 }));
  await delay(100);
  await link.settled();
  await pollRoutine();
  expect(link.rejection).toBeUndefined();
  expect({ stops, privateTextReplayedAfterProhibition: replayed })
    .toEqual({ stops: 1, privateTextReplayedAfterProhibition: false });
  const reaction = routineLifecycle(actor, requireLifecycleLeader, { enabled: true });
  await reaction.poll();
  await expectInterruptedRoutine();
}
it.each(['Stop', 'Access', 'Denied', 'Expired', 'Admin'] as const)(
  'clears private routine output when completion precedes %s polling',
  completedRoutineClearsOutput);

async function routineRetriesUntilClearance() {
  const link = await startRunning();
  vi.spyOn(link.socket, 'send').mockRestore();
  // Bind the original method to the socket that sends each frame below.
  // eslint-disable-next-line @typescript-eslint/unbound-method
  const send = WebSocket.prototype.send;
  let heldReceipt: string | undefined;
  let deliverReceipt: WebSocket['send'] | undefined;
  let stops = 0;
  function holdReceipt(this: WebSocket, data: Parameters<typeof send>[0]) {
    if (typeof data === 'string') {
      const frame = frameSchema.parse(JSON.parse(data));
      if (frame['type'] === 'private_output_cleared') {
        heldReceipt = data;
        deliverReceipt = send.bind(this);
        return;
      }
      if (frame['type'] === 'stop') stops++;
    }
    send.call(this, data, {});
  }
  vi.spyOn(WebSocket.prototype, 'send').mockImplementation(holdReceipt);
  await saveProhibition('Stop');
  preparedComputer.finish(selection.threadId);
  await delay(100);
  await link.settled();
  await pollRoutine();
  await delay(100);
  expect(stops).toBe(1);
  expect(heldReceipt).toBeDefined();
  const wrongThread = { type: 'private_output_cleared', conversationId,
    turnId, threadId: 'replacement-thread' };
  deliverReceipt!(JSON.stringify(wrongThread), {});
  await delay(100);
  await pollRoutine();
  expect(stops).toBe(2);
  deliverReceipt!(heldReceipt!, {});
  await delay(100);
  await pollRoutine();
  expect(stops).toBe(2);
  expect(link.rejection).toBeUndefined();
}
it('retries completed routine clearance until the exact thread receipt arrives',
  routineRetriesUntilClearance);

async function failedProhibitionValidation(failure: 'slow' | 'error', kind: 'Pause' | 'Access' | 'Admin') {
  const link = await startRunning();
  await saveProhibition(kind);
  const read = nats.store.readStream.bind(nats.store);
  let observedAt: number | undefined;
  let validationDeadline: number | undefined;
  let validationStartedAt: number | undefined;
  let delayed = false;
  let validationFinished = false;
  async function* slowValidation(...args: Parameters<typeof read>) {
    if (args[0] === 'routine-orders' && args[1] === 1 && observedAt !== undefined && !delayed) {
      delayed = true;
      validationDeadline = args[2];
      validationStartedAt = performance.now();
      if (failure === 'error') {
        throw new Error('Evidence history unavailable');
      }
      await delay(2200);
      validationFinished = true;
    }
    for await (const row of read(...args)) {
      if (row.event.type === 'routine.paused' && observedAt === undefined) {
        observedAt = performance.now();
      }
      yield row;
    }
  }
  const reading = vi.spyOn(nats.store, 'readStream').mockImplementation(slowValidation);
  await pollRoutine();
  expect(delayed).toBe(true);
  expect(observedAt).toBeDefined();
  expect(validationDeadline).toBeDefined();
  expect(validationStartedAt).toBeDefined();
  expect(validationDeadline! - validationStartedAt!).toBeLessThanOrEqual(2000);
  expect(validationFinished).toBe(false);
  await vi.waitFor(interruptedOnce);
  expect(performance.now() - observedAt!).toBeLessThan(2000);
  if (failure === 'slow') {
    function finished() {
      expect(validationFinished).toBe(true);
    }
    await vi.waitFor(finished, { timeout: 2500 });
  }
  interruptedOnce();
  expect(link.socket.readyState).toBe(link.socket.OPEN);
  reading.mockRestore();
  await pollRoutine();
  await vi.waitFor(interruptedOnce);
}
it.each([['slow', 'Pause'], ['error', 'Pause'], ['slow', 'Access'], ['slow', 'Admin']] as const)(
  'interrupts the exact routine within two seconds despite %s %s prohibition evidence reads',
  failedProhibitionValidation);

async function finishWithNativeEvidence(kind: 'terminal' | 'timeout' | 'connection loss') {
  const link = await startRunning();
  await saveProhibition('Stop');
  const reaction = routineLifecycle(actor, requireLifecycleLeader, { enabled: true });
  await reaction.poll();
  await pollRoutine();
  await vi.waitFor(interruptedOnce);
  if (kind === 'terminal') {
    preparedComputer.finish(selection.threadId);
  } else if (kind === 'connection loss') {
    link.socket.terminate();
    await once(link.socket, 'close');
    await preparedComputer.restart();
  }
  let closure: Awaited<ReturnType<typeof history>>[number] | undefined;
  async function savedClosure() {
    const rows = await history(nats.store, 'computer-sales-assistant', 'test');
    function closesTurn(row: typeof rows[number]) {
      return row.event.type === 'computer.turn_closed';
    }
    closure = rows.find(closesTurn);
    expect(closure).toBeDefined();
  }
  await vi.waitFor(savedClosure, { timeout: 12_000, interval: 50 });
  await reaction.poll();
  const request = { ...input,
    terminalEvidence: { eventId: closure!.event.id, position: closure!.sequence } };
  function complete() {
    return finishRoutine(nats.store, 'test', request, { enabled: true });
  }
  if (kind === 'terminal') {
    expect(closure!.event.data).toMatchObject({ nativeTermination: 'turn_completed' });
    await expect(complete()).resolves.toMatchObject({ status: 'confirmed' });
  } else {
    // Keep process exit withheld after the private transport has closed.
    expect(preparedComputer.runningProcesses.has(selection.threadId)).toBe(true);
    expect(closure!.event.data).not.toHaveProperty('nativeTermination');
    await expect(complete()).rejects.toThrow(/^Routine finish refused$/u);
  }
  const rows = await history(nats.store, 'routine-orders', 'test');
  let state;
  for (const row of rows) state = foldRoutine(state, row.event);
  if (kind === 'terminal') {
    expect(state?.activeRun).toBeNull();
    expect(state?.lastRun?.outcome).toBe('interrupted');
  } else {
    expect(state?.activeRun?.occurrenceId).toBe('occurrence');
    expect(state?.lastRun).toBeNull();
  }
}
it.each(['terminal', 'timeout', 'connection loss'] as const)(
  'finishes only after saved native termination through the bridge: %s', finishWithNativeEvidence,
  25_000);

function delayedFixtureProjection() {
  function delayProjectionClock() {
    advanceFixtureTime(2100);
  }
  function delayProjection() {
    onProjection(delayProjectionClock);
  }
  function restoreProjection() {
    onProjection(projectionComplete);
  }
  beforeAll(delayProjection);
  afterAll(restoreProjection);

  async function preparesAfterProjection() {
    await admit();
    expect(await inspect()).toMatchObject({ status: 'unknown', executionAvailable: false });
    const rows = await history(nats.store, `conversation-${conversationId}`, 'test');
    const types: string[] = [];
    for (const row of rows) types.push(row.event.type);
    expect(types).toEqual(['conversation.created', 'message.posted']);
    expect(actor.state.roots).toHaveLength(1);
    expect(actor.state.roots[0]!.allowanceCents).toBe(1000);
    expect(actor.state.reservations).toEqual([]);
    expect(preparedComputer.nativeStarts).toBe(1);
    expect(preparedComputer.starts).toBe(0);
  }
  it('prepares the sender after fixture projection takes longer than a write deadline',
    preparesAfterProjection);
}
describe('delayed fixture projection', delayedFixtureProjection);

async function refusesAfterCredentialPreparation(kind: string) {
  const acknowledge = credentials.releaseTurnCredentials;
  const originalNow = performance.now.bind(performance);
  async function invalidate(...args: Parameters<typeof acknowledge>) {
    await acknowledge(...args);
    if (kind === 'ownership') {
      loseWorker();
    } else {
      function expired() {
        return originalNow() + 10_001;
      }
      vi.spyOn(performance, 'now').mockImplementation(expired);
    }
  }
  const handler = vi.spyOn(credentials, 'releaseTurnCredentials');
  handler.mockImplementationOnce(invalidate);
  expect(await sender().send(preparedComputer.wake)).toEqual({ status: 'unknown' });
  function closed() {
    return preparedComputer.closedSessions === 1;
  }
  await until(closed);
  const link = await preparedComputer.wake();
  await link.settled();
  expect(preparedComputer.starts).toBe(0);
}
it.each(['ownership', 'deadline'])(
  'checks %s after preparing credentials even without a cancellation notification',
  refusesAfterCredentialPreparation);

async function savedStopFinishes(kind: 'Stop' | 'Admin' | 'Denied') {
  const link = await startRunning();
  await runningNeighbour(link);
  const source = await saveProhibition(kind);
  const reference = { routineId: 'orders', eventId: source.eventId, position: source.position };
  await applyRoutineStop(nats.store, 'test', reference, actor, { enabled: true });
  await pollRoutine();
  await vi.waitFor(interruptedOnce);
  expect(actor.state.roots[0]!.stop).toMatchObject({ sourceEventId: source.eventId });
  const before = await history(nats.store, 'routine-orders', 'test');
  expect(before.at(-1)!.event.type).not.toBe('routine.run_finished');
  expect(preparedComputer.runningProcesses.has('native-thread-2')).toBe(true);
  preparedComputer.finish(selection.threadId);
  async function closed() {
    const rows = await history(nats.store, 'computer-sales-assistant', 'test');
    function terminal(row: typeof rows[number]) {
      return row.event.type === 'computer.turn_closed';
    }
    expect(rows.some(terminal)).toBe(true);
  }
  await vi.waitFor(closed);
  await link.settled();
  await applyRoutineStop(nats.store, 'test', reference, actor, { enabled: true });
  const rows = await history(nats.store, 'routine-orders', 'test');
  expect(rows.at(-1)!.event.data).toMatchObject({ occurrenceId: 'occurrence',
    outcome: 'interrupted' });
  expect(preparedComputer.runningProcesses.has('native-thread-2')).toBe(true);
  interruptedOnce();
}
it.each(['Stop', 'Admin', 'Denied'] as const)(
  'saved %s reaction finishes only its terminated turn and leaves its neighbour running',
  savedStopFinishes);

async function stopHeldAcknowledgement(kind: 'Stop' | 'Admin' | 'Denied') {
  const held = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const acknowledge = credentials.releaseTurnCredentials;
  async function hold(...args: Parameters<typeof acknowledge>) {
    await acknowledge(...args);
    held.resolve();
    await release.promise;
  }
  vi.spyOn(credentials, 'releaseTurnCredentials').mockImplementationOnce(hold);
  const link = await preparedComputer.wake();
  let grants = 0;
  const send = WebSocket.prototype.send.bind(link.socket);
  function recordFrame(bytes: Parameters<typeof send>[0]) {
    if (typeof bytes === 'string') {
      const frame = frameSchema.parse(JSON.parse(bytes));
      if (frame['type'] === 'ack' && frame['token'] !== undefined) grants++;
    }
    send(bytes);
  }
  vi.spyOn(link.socket, 'send').mockImplementation(recordFrame);
  const sending = sendWithFixtureTime(sender, preparedComputer.wake);
  let stopEventId: string | undefined;
  try {
    await held.promise;
    const saved = await saveProhibition(kind);
    stopEventId = saved.eventId;
    await pollRoutine();
  } finally {
    release.resolve();
  }
  expect(await sending).toEqual({ status: 'unknown' });
  await link.settled();
  expect(grants).toBe(0);
  expect(preparedComputer.starts).toBe(0);
  const rows = await history(nats.store, 'routine-orders', 'test');
  expect(rows.at(-1)!.event.id).toBe(stopEventId);
}
it.each(['Stop', 'Admin', 'Denied'] as const)(
  'saved %s cancels a held start acknowledgement before credentials escape',
  stopHeldAcknowledgement);

function requireLifecycleLeader() {
  if (!owned) throw new Error('Worker unavailable');
  return Promise.resolve();
}
async function restartedStopReaction(failure: 'budget.root_stopped' | 'routine.run_finished') {
  const link = await startRunning();
  const root = actor.state.roots[0]!;
  const call = { requesterId: 'alice', conversationId, turnId,
    assistantId: 'sales-assistant', payingGroupId: 'sales', ...selection,
    model: 'gpt-6.1-sol', priceTableId, contextDigest: '0'.repeat(64) };
  const hold = await actor.beginCall(call, undefined, undefined, root.rootId);
  await actor.uncertain(hold, 'settle_timeout');
  const source = await saveProhibition('Stop');
  const reference = { routineId: 'orders', eventId: source.eventId, position: source.position };
  const options = { silo: 'test', store: nats.store };
  const computer = { computerId: 'computer', assistantId: 'sales-assistant' };
  link.routines = routineBridge(options, computer, link.socket);
  const append = nats.store.append.bind(nats.store);
  let lost = false;
  async function loseFinish(...args: Parameters<typeof append>) {
    const result = await append(...args);
    if (proposedEvent.parse(args[0].event).type === failure && !lost) {
      lost = true;
      throw new Error('Lost reply');
    }
    return result;
  }
  vi.spyOn(nats.store, 'append').mockImplementation(loseFinish);
  const reaction = routineLifecycle(actor, requireLifecycleLeader, { enabled: true });
  await reaction.poll();
  await pollRoutine();
  await vi.waitFor(interruptedOnce);
  expect(rootTotals(actor.state, root.rootId).heldCents).toBe(0);
  preparedComputer.finish(selection.threadId);
  function closed() {
    expect(preparedComputer.closedSessions).toBe(1);
  }
  await vi.waitFor(closed);
  await link.settled();
  await reaction.poll();
  expect(lost).toBe(true);
  vi.restoreAllMocks();
  await preparedComputer.restart();
  restartBudgetActor();
  await actor.start();
  const recovered = routineLifecycle(actor, requireLifecycleLeader, { enabled: true });
  await recovered.poll();
  await applyRoutineStop(nats.store, 'test', reference, actor, { enabled: true });
  const before = await nats.store.head();
  await recovered.poll();
  const replay = routineLifecycle(actor, forbidden, { enabled: true, replay: true });
  await replay.poll();
  expect(await nats.store.head()).toBe(before);
  const rows = await history(nats.store, 'routine-orders', 'test');
  function isFinish(row: typeof rows[number]) {
    return row.event.type === 'routine.run_finished';
  }
  expect(rows.filter(isFinish)).toHaveLength(1);
  expect(actor.state.roots[0]!.stop).toMatchObject({ sourceEventId: source.eventId });
  expect(rootTotals(actor.state, root.rootId).heldCents).toBe(0);
  const budget = await history(nats.store, 'budget-test', 'test');
  function isStop(row: typeof budget[number]) {
    return row.event.type === 'budget.root_stopped';
  }
  expect(budget.filter(isStop)).toHaveLength(1);
  const resolution = record('late-cost', `effect-${hold}`, 'effect.resolved', {
    reservationId: hold, permitId: hold, settledCents: 1234, outcome: 'settled',
    resolvedBy: 'alice', evidence: [{ kind: 'provider_receipt', reference: 'receipt',
      digest: '0'.repeat(64), amountCents: 1234 }] });
  resolution.principal = { kind: 'human', id: 'alice' };
  await nats.seed([resolution]);
  await actor.settle(resolution);
  await recovered.poll();
  expect(rootTotals(actor.state, root.rootId).settledCents).toBe(1234);
  expect(actor.state.roots[0]!.stop).toMatchObject({ sourceEventId: source.eventId });
  await expect(actor.beginCall(call, undefined, undefined, root.rootId))
    .rejects.toMatchObject({ reason: 'routine_stop' });
  interruptedOnce();
}
it.each(['budget.root_stopped', 'routine.run_finished'] as const)(
  'recovers Stop and finish after reaction restart and a lost %s reply', restartedStopReaction);

async function expectInterruptedRoutine() {
  const rows = await history(nats.store, 'routine-orders', 'test');
  let state;
  let finishes = 0;
  for (const row of rows) {
    state = foldRoutine(state, row.event);
    if (row.event.type === 'routine.run_finished') {
      finishes++;
    }
  }
  expect(finishes).toBe(1);
  expect(state?.activeRun).toBeNull();
  expect(state?.lastRun).toMatchObject({ occurrenceId: 'occurrence', outcome: 'interrupted' });
  expect(state?.executionAvailable).toBe(false);
}

async function completedBeforeStopRecovery() {
  const link = await startRunning();
  const source = await saveProhibition('Stop');
  preparedComputer.finish(selection.threadId);
  function closed() {
    expect(preparedComputer.closedSessions).toBe(1);
  }
  await vi.waitFor(closed);
  await link.settled();
  expect(preparedComputer.interruptedThreads).toEqual([]);
  await preparedComputer.restart();
  restartBudgetActor();
  await actor.start();
  const reaction = routineLifecycle(actor, requireLifecycleLeader, { enabled: true });
  const append = nats.store.append.bind(nats.store);
  let lost = false;
  async function loseFinishReply(...args: Parameters<typeof append>) {
    const result = await append(...args);
    if (proposedEvent.parse(args[0].event).type === 'routine.run_finished' && !lost) {
      lost = true;
      throw new Error('Lost reply');
    }
    return result;
  }
  vi.spyOn(nats.store, 'append').mockImplementation(loseFinishReply);
  await reaction.poll();
  await reaction.poll();
  await expectInterruptedRoutine();
  expect(lost).toBe(true);
  vi.restoreAllMocks();
  await nats.stop();
  await nats.restart();
  restartBudgetActor();
  await actor.start();
  const recovered = routineLifecycle(actor, requireLifecycleLeader, { enabled: true });
  await recovered.poll();
  const reference = { routineId: 'orders', eventId: source.eventId, position: source.position };
  const before = await nats.store.head();
  await applyRoutineStop(nats.store, 'test', reference, actor, { enabled: true });
  await applyRoutineStop(nats.store, 'test', reference, actor, { enabled: true });
  expect(await nats.store.head()).toBe(before);
  await expectInterruptedRoutine();
  expect(actor.state.roots[0]!.stop).toMatchObject({ sourceEventId: source.eventId });
  const budget = await history(nats.store, 'budget-test', 'test');
  function isStop(row: typeof budget[number]) {
    return row.event.type === 'budget.root_stopped';
  }
  expect(budget.filter(isStop)).toHaveLength(1);
}
it('finishes a turn completed before Stop polling across restart, lost reply and retries',
  completedBeforeStopRecovery);
