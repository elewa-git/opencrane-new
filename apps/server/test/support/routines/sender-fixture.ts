/** @file Start the sender's worker, budget actor, private Computer and real access checks. */

import { routineEvent as record } from '../routine-event.ts';
import { expect, vi } from 'vitest';
import { z } from 'zod';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { generateKeyPairSync } from 'node:crypto';
import { tokenIssuer } from '@opencrane/auth';
import { messageJsonSchema } from '@opencrane/protocol-json';
import { until } from '@opencrane/authz/testing';
import { bridgeChannel } from '../../../../computer/test/server.ts';
import { connectBridge } from '../../../src/chat/bridge.ts';
import {
  conversationId, input, messageId, selection, SenderIdentity, SenderTurn, turnId,
} from './sender-identity.ts';
import { createStore, grantStream, memberAuthorisation } from '@opencrane/authz';
import { natsFixture } from '@opencrane/event-store/testing';
import { foldRoutine } from '@opencrane/events/routine-fold';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { BudgetActor } from '@opencrane/models';
import { history } from '@opencrane/event-store/event-history';
import { openfga } from '../../../../../libs/authz/main/test/services.ts';
import { joinedMember, routine } from '../../../../../libs/authz/main/test/routine-fixture.ts';
import * as routineSession from '../../../src/routine-session.ts';
import { prepareRoutineComputer } from '../../../src/routine-computer.ts';

/** Simulate a fresh private Computer session for each preparation. */
const NativeCall = {
  Prepare: 'thread/start',
  Interrupt: 'turn/interrupt',
  Start: 'turn/start',
  Completed: 'turn/completed',
} as const;

/** Identify the exact native turn whose report can clear the running process. */
const recordedTurn = 'recorded-turn';

/** Use an explicit reason when the bridge closes without a rejection message. */
const closedWithoutReply = 'unavailable';

/** Match the signing key formats accepted by the test issuer. */
const privateKeyFormat = 'pkcs8';
const publicKeyFormat = 'spki';

/** Enable the saved routine before the sender prepares its private chat. */
const activeRoutine = 'active';

export let nats: Awaited<ReturnType<typeof natsFixture>>;

let fga: Awaited<ReturnType<typeof openfga>>;

export let binding: Awaited<ReturnType<typeof createStore>>;

export let actor: BudgetActor;

export let directory: string;

let now: number;

let owned: boolean;

export let preparedComputer: Awaited<ReturnType<typeof startComputer>>;

let advanceFixtureClock: ((milliseconds: number) => void) | undefined;

export const frameSchema = z.record(z.string(), messageJsonSchema);

/** Restart the budget actor against the same saved history. */
export function restartBudgetActor()
{
  actor = new BudgetActor(nats.store, 'test');
}

/** Advance the worker's view of expiry without sleeping. */
export function advanceWorkerTime(milliseconds: number)
{
  now += milliseconds;
}

/** Revoke the running worker's authority before it can send. */
export function loseWorker()
{
  owned = false;
}

/** Let the slow projection scenario advance time just after access becomes visible. */
export function onProjection(callback: () => void)
{
  afterProjection = callback;
}

function clock()
{
  return now;
}

function checkCurrent()
{
  return Promise.resolve(owned);
}

export function worker()
{
  return { silo: 'test', binding, workerId: 'routine-worker', checkCurrent, now: clock };
}

export function forbidden(): never
{
  throw new Error('private-service-canary');
}

export function advanceFixtureTime(milliseconds: number)
{
  advanceFixtureClock?.(milliseconds);
}

export async function apply(events: EventEnvelope[])
{
  await nats.seed(events);
  const auth = memberAuthorisation(binding, nats.store);
  const db = { query: forbidden };
  for (const saved of events) await auth.handler.handle(saved, db);
}

let afterProjection = projectionComplete;

export function projectionComplete()
{
}

export async function setup()
{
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
  const active = { ...created, data: { ...original, definition, status: activeRoutine } };
  const events = [joinedMember('alice')];
  for (const group of ['sales', 'billing']) {
    events.push(record(`created-${group}`, `team-${group}`, 'team.created',
      { teamId: group, name: group, createdBy: 'alice' }));
    events.push(record(`added-${group}`, `team-${group}`, 'team.member_added',
      { teamId: group, memberId: 'alice', addedBy: 'alice' }));
  }
  events.push(record('assistant', 'assistant-sales-assistant', 'assistant.created',
    { assistantId: 'sales-assistant', kind: SenderIdentity.TeamAssistant, ownerId: 'billing', payingGroupId: 'sales' }));
  events.push(active);
  for (const [granteeKind, granteeId] of [[SenderIdentity.Member, 'alice'], ['assistant', 'sales-assistant']]) {
    events.push(record(`grant-${granteeKind}`, grantStream(SenderIdentity.Model, 'gpt-6.1-sol'), 'grant.given',
      { resourceType: SenderIdentity.Model, resourceId: 'gpt-6.1-sol', granteeKind, granteeId,
        grantedBy: 'alice' }));
  }
  await apply(events);
  const due = { version: 1, routineId: 'orders', definitionRevision: 1,
    scheduleRevision: 1, controlRevision: 1, definition, occurrenceId: 'occurrence',
    conversationId, messageId, turnId, rootId: 'routine-root-occurrence', source: 'scheduled',
    slot: original.next!, firedAt: original.next!.at, startBy: '2026-10-11T07:01:00Z' };
  const claimed = record('due', 'routine-orders', 'routine.due', due);
  claimed.principal = { kind: SenderIdentity.System, id: 'opencrane-server' };
  await nats.seed([claimed]);
  const ready = record('ready', 'computer-sales-assistant', 'computer.ready',
    { assistantId: 'sales-assistant', computerId: SenderIdentity.Computer, generation: 1 });
  await nats.seed([record('claimed', 'computer-sales-assistant', 'computer.claimed',
    { assistantId: 'sales-assistant', computerId: SenderIdentity.Computer, generation: 1,
      tokenId: 'token:fixture-computer' }), ready]);
  restartBudgetActor();
  await actor.start(10_000, 10_000, 'sales');
  preparedComputer = await startComputer();
  const preparedSelection = await prepareSenderFixture();
  Object.assign(selection, preparedSelection);
}

async function projectPreparedSession()
{
  const preparations = expect(preparedComputer.nativeStarts);
  preparations.toBe(1);
  const rows = await history(nats.store, `conversation-${conversationId}`, 'test');
  const creation = rows[0]!.event;
  const auth = memberAuthorisation(binding, nats.store);
  await auth.handler.handle(creation, { query: forbidden });
  async function sessionReady()
  {
    const receipt = await auth.checkApplied(creation.id);
    const access = await auth.conversation('alice', conversationId, 'post');
    return receipt.allowed && access.allowed;
  }
  await until(sessionReady, 10_000);
  afterProjection();
}

async function prepareSenderFixture()
{
  const fixtureStartedAt = performance.now();
  let elapsedFixtureTime = 0;
  function advanceClock(milliseconds: number)
  {
    elapsedFixtureTime += milliseconds;
  }
  const monotonicClock = vi.spyOn(performance, 'now');
  function fixtureTime()
  {
    return fixtureStartedAt + elapsedFixtureTime;
  }
  monotonicClock.mockImplementation(fixtureTime);
  advanceFixtureClock = advanceClock;
  const prepareSession = routineSession.prepareRoutineSession;
  let stage = 'preparation';
  type SessionArguments = Parameters<typeof prepareSession>;
  type SenderSession = [store: SessionArguments[0], worker: SessionArguments[1], run: typeof input];
  async function projectSession(...args: SenderSession)
  {
    stage = 'session';
    const result = await prepareSession(...args);
    stage = 'projection';
    // Run the real command first. Apply test permissions outside its two-second write check.
    await projectPreparedSession();
    stage = 'preparation';
    return result;
  }
  type SessionService = { prepareRoutineSession: typeof projectSession };
  const projection = vi.spyOn<SessionService, 'prepareRoutineSession'>(
    routineSession, 'prepareRoutineSession',
  );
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

export async function cleanup()
{
  vi.restoreAllMocks();
  await preparedComputer?.close();
  await fga?.close();
  await nats?.close();
  if (directory)
    await rm(directory, { recursive: true, force: true });
}

export async function recordingComputer(computerId: string = SenderIdentity.Computer)
{
  if (computerId === SenderIdentity.Computer)
    return preparedComputer;
  return startComputer(computerId);
}

async function startComputer(computerId: string = SenderIdentity.Computer)
{
  const server = createServer();
  let starts = 0;
  let sends = 0;
  let nativeStarts = 0;
  const faults = { failRemoval: false, delayStart: false, stallInterrupt: false };
  const startReply = Promise.withResolvers<void>();
  const interruptReply = Promise.withResolvers<void>();
  function grant(_thread: string, _conversation: string, token: string)
  {
    if (!token && faults.failRemoval) {
      faults.failRemoval = false;
      return Promise.reject(new Error('private-cleanup-canary'));
    }
    return Promise.resolve();
  }
  function credential()
  {
    return { value: 'fixture-bridge', expiresAt: Date.now() + 120_000 };
  }
  const executedThreads: string[] = [];
  const runningProcesses = new Set<string>();
  const interruptedThreads: string[] = [];
  const closedThreads: string[] = [];
  let closedSessions = 0;
  function privateSession()
  {
    const lifetime = Promise.withResolvers<void>();
    // The loader sends thread/start before it can use this private thread.
    let threadId: string;
    let closed = false;
    function close()
    {
      if (!closed) {
        closedSessions++;
        if (threadId) {
          closedThreads.push(threadId);
        }
      }
      closed = true;
      lifetime.resolve();
    }
    type PrivateCall = Record<string, z.core.util.JSONType> & { threadId?: string };
    async function rpc(method: string, params: PrivateCall)
    {
      if (method === NativeCall.Prepare) {
        const request = expect(params);
        request.not.toHaveProperty('threadId');
        const contents = expect(JSON.stringify(params));
        contents.not.toContain('Private routine instructions');
        nativeStarts++;
        threadId = `native-thread-${nativeStarts}`;
      }
      if (method === NativeCall.Interrupt) {
        interruptedThreads.push(String(params['threadId']));
        if (faults.stallInterrupt) {
          await interruptReply.promise;
        }
      }
      if (method === NativeCall.Start) {
        const sessionClosed = expect(closed);
        sessionClosed.toBe(false);
        const selectedThread = expect(params.threadId);
        selectedThread.toBe(threadId);
        const contents = expect(JSON.stringify(params));
        contents.toContain('Private routine instructions');
        executedThreads.push(String(threadId));
        runningProcesses.add(String(threadId));
        starts++;
        if (faults.delayStart) {
          await startReply.promise;
        }
      }
      return Promise.resolve({ thread: { id: threadId, ephemeral: true, path: null },
        turn: { id: recordedTurn } });
    }
    const session = { rpc, close, closed: lifetime.promise };
    return Promise.resolve(session);
  }
  const driver = { rpc: forbidden, grant, credential, privateSession, journal: `${directory}/journal` };
  let channel = bridgeChannel(server, driver);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string')
    throw new Error('Fixture unavailable');
  const pair = generateKeyPairSync('ec', { namedCurve: 'P-256',
    privateKeyEncoding: { type: privateKeyFormat, format: 'pem' },
    publicKeyEncoding: { type: publicKeyFormat, format: 'pem' } });
  await writeFile(`${directory}/signing.pem`, pair.privateKey, { mode: 0o600 });
  const tokens = await tokenIssuer({ privateKeyPath: `${directory}/signing.pem`,
    issuer: 'https://routine.test/' });
  const connection = { computerId, assistantId: 'sales-assistant',
    bearer: 'fixture-bridge', url: `ws://127.0.0.1:${address.port}/bridge` };
  const options = { silo: 'test', store: nats.store, binding };
  let link = await connectBridge(options, connection, tokens);
  function trackFrames()
  {
    const send = link.socket.send.bind(link.socket);
    function tracked(bytes: string | Buffer | Uint8Array)
    {
      if (typeof bytes === 'string') {
        const frame = frameSchema.parse(JSON.parse(bytes));
        if (frame['type'] === SenderTurn.Frame)
          sends++;
      }
      send(bytes);
    }
    type FrameWriter = { send: typeof tracked };
    const outbound = vi.spyOn<FrameWriter, 'send'>(link.socket, 'send');
    outbound.mockImplementation(tracked);
  }
  trackFrames();
  function wake()
  {
    return Promise.resolve(link);
  }
  async function restart()
  {
    link.socket.terminate();
    await link.settled();
    await channel.close();
    channel = bridgeChannel(server, driver);
    link = await connectBridge(options, connection, tokens);
    trackFrames();
  }
  function finish(threadId: string, nativeTurnId: string = recordedTurn)
  {
    if (nativeTurnId === recordedTurn)
      runningProcesses.delete(threadId);
    channel.notification({ method: NativeCall.Completed, params: {
      threadId, turn: { id: nativeTurnId, status: SenderTurn.Completed } } });
  }
  let closed = false;
  async function close()
  {
    if (closed)
      return;
    closed = true;
    startReply.resolve();
    interruptReply.resolve();
    link.socket.terminate();
    await channel.close();
    await link.settled();
    server.close();
  }
  function executed()
  {
    if (link.socket.readyState === link.socket.CLOSED) {
      throw new Error(`Recording bridge closed: ${link.rejection ?? closedWithoutReply}`);
    }
    return starts === 1;
  }
  return {
    wake,
    restart,
    close,
    executed,
    get starts()
    {
      return starts;
    },
    get sends()
    {
      return sends;
    },
    get nativeStarts()
    {
      return nativeStarts;
    },
    get closedSessions()
    {
      return closedSessions;
    },
    executedThreads,
    interruptedThreads,
    closedThreads,
    tokens,
    faults,
    runningProcesses,
    releaseStart: startReply.resolve,
    finish,
    get channel()
    {
      return channel;
    }
  };
}

export function requireLifecycleLeader()
{
  if (!owned)
    throw new Error('Worker unavailable');
  return Promise.resolve();
}
