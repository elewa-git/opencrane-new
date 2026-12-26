/** @file Prepare a scheduled run, the worker’s access and a local Computer bridge. */

import assert from 'node:assert/strict';
import { expect, onTestFailed, vi } from 'vitest';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { generateKeyPairSync, type ECKeyPairOptions } from 'node:crypto';
import { z } from 'zod';

import type { EventPayload } from '@opencrane/events-definitions/types';
import { tokenIssuer } from '@opencrane/auth/tokens';
import { createStore } from '@opencrane/authz/client';
import { grantStream, memberAuthorisation } from '@opencrane/authz/members';
import { until } from '@opencrane/authz/testing';
import { event } from '@opencrane/event-store/testing';
import { foldRoutine } from '@opencrane/events/routine-fold';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { BudgetActor } from '@opencrane/models/budget-actor';
import { history } from '@opencrane/event-store/event-history';
import { ProjectionRunner } from '@opencrane/projections/runner';
import { routines } from '@opencrane/projections/routines';
import { database } from '@opencrane/projections/testing';
import { createLogger } from '@opencrane/observability';
import type { Logger } from '@opencrane/observability/service-logger.types';
import { memorySink } from '@opencrane/observability/testing';
import { openfga } from '@opencrane/authz/testing';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { savedEventFields } from '@opencrane/events-envelope/testing';

import {
  reportDispatchFailure, traceRoutineAppends, type RoutineDispatchObservation,
} from '../../support/routines/delivery/routine-dispatch-observation.ts';
import { shortDuplicateWindowFixture } from '../../support/process/events/duplicate-window.ts';
import { joinedMember, routine } from '../../../../../libs/authz/main/test/routine-fixture.ts';
import { computerChannel } from '../../../../computer/test/support/bridge/channel.ts';
import { connectBridge } from '../../../src/chat/bridge.ts';
import * as routineSession from '../../../src/routines/preparation/routine-session.ts';
import { bindRoutineBudgetOwner } from '../../../src/routines/delivery/routine-delivery-owner.ts';
import {
  ActorId, SharedEvent, SessionFrame, BridgeCommand, GrantResource, SigningFormat,
} from '../../conversations/examples.ts';
import { RoutineRecord, RoutineExample } from '../examples.ts';
import { observeFrames } from '../bridge-frames.ts';

const initialStageName = 'setup';
const waitingForStart = 'not started';
const activeRoutine = 'active';
const teamResource = 'team';
const computerResumed = 'computer.resumed';
const assistantResource = 'assistant';
const memberResource = 'member';
const installation = 'test';
const computerStream = 'computer-sales-assistant';
const salesTeam = 'sales';
const computerIdentity = 'computer';

/** Read the events from this test’s disposable event store. */
export let nats: Awaited<ReturnType<typeof shortDuplicateWindowFixture>>;

/** Access the temporary PostgreSQL projection database. */
export let storage: Awaited<ReturnType<typeof database>>;

/** Rebuild the Routine projection before retrying work. */
export let runner: ProjectionRunner;

/** Connect a separate worker to the same temporary database. */
export let databaseUrl: string;

/** Record leadership failures while protecting private request fields. */
export let leadershipLogger: Logger;

/** Inspect only the entries emitted during this attempt. */
export let leadershipLogs: ReturnType<typeof memorySink>;

/** Record how far a worker progressed before a failure. */
export let dispatchObservation: RoutineDispatchObservation;

/** Signal shutdown while an asynchronous operation is waiting. */
export let stop: AbortController;
let fga: Awaited<ReturnType<typeof openfga>>;

/** Check access against the prepared grants. */
export let binding: Awaited<ReturnType<typeof createStore>>;

/** Inspect the budget writer associated with the current worker. */
export let actor: BudgetActor;
let budgetOwned: boolean;

/** Recheck spending authority immediately before delivery. */
export let budgetOwner: ReturnType<typeof bindRoutineBudgetOwner>;
let directory: string;
let now: number;

/** Use the wake service selected by this test. */
export let wake: typeof preparedComputer.wake;

/** Inspect frames and turn activity on the recorded Computer. */
export let preparedComputer: Awaited<ReturnType<typeof startComputer>>;

/** Identify the event a worker is about to append. */
export const proposedEvent = z.object({ type: z.string() });

/** Return the worker time set for this test. */
export function clock()
{
  return now;
}

/** Create an event attributed to its original command. */
export function record(id: string, subject: string, type: string, data: EventPayload): EventEnvelope
{
  return { ...event(id, subject, type), source: RoutineExample.Server, commandId: id, data };
}

/** Fail immediately on unexpected access to a private service. */
export function forbidden(): never
{
  throw new Error('private-service-canary');
}

/** Save events and apply their authorisation changes before dispatch. */
export async function apply(events: EventEnvelope[])
{
  await nats.seed(events);
  const auth = memberAuthorisation(binding, nats.store);
  const db = { query: forbidden };
  for (const saved of events) {
    await auth.handler.handle(saved, db);
  }
}

/** Keep the worker logs in memory for failure assertions. */
function fixtureLogger()
{
  leadershipLogs = memorySink();
  dispatchObservation = { phase: initialStageName, outcome: waitingForStart, leadership: leadershipLogs };
  const leadershipLogOptions = { level: 'error', destination: leadershipLogs.stream };
  leadershipLogger = createLogger('routine-handoff-leadership', leadershipLogOptions);
  const logOptions = { level: 'silent' };
  return createLogger('routine-handoff-test', logOptions);
}

const passLifetimeMs = 120_000;

/** Start disposable services and save an authorised Routine that is due to run. */
export async function setup()
{
  storage = await database('pg');
  const current = await storage.db.query<{ name: string }>('SELECT current_database() AS name');
  const address = new URL(process.env['PG_TEST_URL']!);
  address.pathname = `/${current.rows[0]!.name}`;
  databaseUrl = address.href;
  nats = await shortDuplicateWindowFixture();
  const logger = fixtureLogger();
  const reportFailure = reportDispatchFailure.bind(undefined, dispatchObservation);
  onTestFailed(reportFailure);
  runner = new ProjectionRunner(storage.db, nats.reader, logger);
  await runner.initialise(routines);
  stop = new AbortController();
  fga = await openfga();
  binding = await createStore(fga.apiUrl, installation);
  directory = await mkdtemp('/tmp/routine-composition-');

  now = Date.parse('2026-10-11T07:00:00Z');
  const created = routine(RoutineRecord.Created);
  const original = foldRoutine(undefined, created).definition!;
  const instructions = 'Private routine instructions';
  const definition = { ...original.definition, instructions };
  const active = { ...created, data: { ...original, definition, status: activeRoutine } };
  const events = [joinedMember(ActorId.Alice)];
  for (const group of [salesTeam, 'billing']) {
    const team = { teamId: group, name: group, createdBy: ActorId.Alice };
    const membership = { teamId: group, memberId: ActorId.Alice, addedBy: ActorId.Alice };
    const teamCreated = record(`created-${group}`, `team-${group}`, 'team.created', team);
    events.push(teamCreated);
    const memberAdded = record(`added-${group}`, `team-${group}`, 'team.member_added', membership);
    events.push(memberAdded);
  }
  const assistant = { assistantId: RoutineExample.AssistantId, kind: teamResource,
    ownerId: 'billing', payingGroupId: salesTeam };
  const assistantCreated = record(
    assistantResource, 'assistant-sales-assistant', SharedEvent.AssistantCreated, assistant
  );
  events.push(assistantCreated);
  events.push(active);
  for (const [granteeKind, granteeId] of [[memberResource, ActorId.Alice], [assistantResource, RoutineExample.AssistantId]]) {
    const grant = { resourceType: GrantResource.Model, resourceId: 'gpt-6.1-sol', granteeKind, granteeId,
      grantedBy: ActorId.Alice };
    const grantSubject = grantStream(GrantResource.Model, 'gpt-6.1-sol');
    const grantGiven = record(
      `grant-${granteeKind}`, grantSubject, SharedEvent.GrantGiven, grant
    );
    events.push(grantGiven);
  }
  await apply(events);
  const computer = { assistantId: RoutineExample.AssistantId, computerId: computerIdentity, generation: 1 };
  const ready = record(SessionFrame.Ready, computerStream, SharedEvent.ComputerReady, computer);
  const computerClaim = { ...computer, tokenId: 'token:fixture-computer' };
  const computerClaimed = record('claimed', computerStream,
    SharedEvent.ComputerClaimed, computerClaim);
  await nats.seed([computerClaimed, ready]);
  actor = new BudgetActor(nats.store, installation);
  await actor.start(10_000, 10_000, salesTeam);
  budgetOwned = true;
  function requireBudgetLeader()
  {
    if (!budgetOwned)
      return Promise.reject(new Error('Budget leader lost'));
    return Promise.resolve();
  }
  budgetOwner = bindRoutineBudgetOwner(actor, nats.store, installation, stop.signal,
    requireBudgetLeader);
  preparedComputer = await startComputer();
  wake = preparedComputer.wake;
  const prepareSession = routineSession.prepareRoutineSession;
  async function projectSession(...supplied: Parameters<typeof prepareSession>)
  {
    const result = await prepareSession(...supplied);
    const rows = await history(nats.store, `conversation-${result.conversationId}`, installation);
    const creation = rows[0]!.event;
    const auth = memberAuthorisation(binding, nats.store);
    const database = { query: forbidden };
    await auth.handler.handle(creation, database);
    async function applied()
    {
      return (await auth.checkApplied(creation.id)).allowed;
    }
    await until(applied);
    return result;
  }
  const sessionSpy = vi.spyOn(routineSession, 'prepareRoutineSession');
  sessionSpy.mockImplementation(projectSession);
  traceRoutineAppends(dispatchObservation, nats.store);
}

/** Capture the private thread, authenticated bridge and journal. */
async function startComputer()
{
  const executedThreads: string[] = [];
  const frames: z.infer<typeof savedEventFields>[] = [];
  let nativeStarts = 0;
  function grant()
  {
    return Promise.resolve();
  }
  function credential()
  {
    return { value: 'fixture-bridge', expiresAt: Date.now() + passLifetimeMs };
  }
  function privateSession()
  {
    const lifetime = Promise.withResolvers<void>();
    // The loader sends thread/start before it can use this private thread.
    let threadId: string;
    function close()
    {
      lifetime.resolve();
    }
    function rpc(method: string, params: Record<string, z.core.util.JSONType>)
    {
      if (method === BridgeCommand.ThreadStart) {
        nativeStarts++;
        threadId = `native-${nativeStarts}`;
        const paramsCheck = expect(params);
        paramsCheck.not.toHaveProperty('threadId');
      }
      if (method === BridgeCommand.TurnStart) {
        assert.equal(params['threadId'], threadId);
        const stringifyCheck = expect(JSON.stringify(params));
        stringifyCheck.toContain('Private routine instructions');
        executedThreads.push(String(threadId));
      }
      const response = { thread: { id: threadId, ephemeral: true, path: null },
        turn: { id: 'native-turn' } };
      return Promise.resolve(response);
    }
    const session = { rpc, close, closed: lifetime.promise };
    return Promise.resolve(session);
  }
  const driver = { rpc: forbidden, grant, credential, privateSession, journal: `${directory}/journal` };
  const { server, channel, listen } = computerChannel(driver);
  const address = await listen();
  const keyOptions: ECKeyPairOptions<'pem', 'pem'> = { namedCurve: 'P-256',
    privateKeyEncoding: { type: SigningFormat.Private, format: 'pem' },
    publicKeyEncoding: { type: SigningFormat.Public, format: 'pem' } };
  const pair = generateKeyPairSync('ec', keyOptions);
  const fileOptions = { mode: 0o600 };
  await writeFile(`${directory}/signing.pem`, pair.privateKey, fileOptions);
  const tokenOptions = { privateKeyPath: `${directory}/signing.pem`,
    issuer: 'https://routine.test/' };
  const tokens = await tokenIssuer(tokenOptions);
  const connection = { computerId: computerIdentity, assistantId: RoutineExample.AssistantId,
    generation: 1, bearer: 'fixture-bridge', url: `ws://127.0.0.1:${address.port}/bridge` };
  const options = { silo: installation, store: nats.store, binding };
  const link = await connectBridge(options, connection, tokens);
  const send = link.socket.send.bind(link.socket);
  function track(bytes: string | Buffer | Uint8Array)
  {
    if (typeof bytes === 'string') {
      frames.push(savedEventFields.parse(JSON.parse(bytes)));
    }
    send(bytes);
  }
  observeFrames(link.socket, track);

  /** Use the wake service selected by this test. */
  function wake(assistantId: string)
  {
    assert.equal(assistantId, RoutineExample.AssistantId);
    const ready = { link, generation: 1 };
    return Promise.resolve(ready);
  }
  async function close()
  {
    link.socket.terminate();
    await channel.close();
    await link.settled();
    server.close();
  }
  function executed()
  {
    return executedThreads.length === 1;
  }
  return { link, wake, close, executed, executedThreads, frames, send: track, tokens,
    get nativeStarts()
    {
      return nativeStarts;
    } };
}

/** Close the services and remove the temporary journal after each case. */
export async function cleanup()
{
  vi.useRealTimers();
  vi.restoreAllMocks();
  await preparedComputer?.close();
  await fga?.close();
  await nats?.close();
  await storage?.close();
  if (directory) {
    const options = { recursive: true, force: true };
    await rm(directory, options);
  }
}

/** Replace the wake service for the current dispatch. */
export function useWake(service: typeof preparedComputer.wake)
{
  wake = service;
}

/** Simulate a worker that no longer owns the budget writer. */
export function loseBudgetOwnership()
{
  budgetOwned = false;
}

/** Move the worker clock without changing the system clock. */
export function setTime(timestamp: number)
{
  now = timestamp;
}

/** Identify a resume recorded for the suspended Computer. */
export function isResume(row: StoredEvent)
{
  return row.event.type === computerResumed;
}
