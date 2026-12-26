/** @file Prepare the account, event streams and private Computer for one Routine delivery. */

import assert from 'node:assert/strict';
import { expect, vi } from 'vitest';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createHash, generateKeyPairSync, type ECKeyPairOptions } from 'node:crypto';
import { z } from 'zod';

import type { EventPayload } from '@opencrane/events-definitions/types';
import { id as threadIdSchema } from '@opencrane/events-fields';
import { tokenIssuer } from '@opencrane/auth/tokens';
import { createStore } from '@opencrane/authz/client';
import { grantStream, memberAuthorisation } from '@opencrane/authz/members';
import { until } from '@opencrane/authz/testing';
import { natsFixture, event } from '@opencrane/event-store/testing';
import { foldRoutine } from '@opencrane/events/routine-fold';
import { savedEventFields } from '@opencrane/events-envelope/testing';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { BudgetActor } from '@opencrane/models/budget-actor';
import { history } from '@opencrane/event-store/event-history';
import { openfga } from '@opencrane/authz/testing';
import { connectionOperationId } from '@opencrane/tools-credentials-oauth/refresh';
import { oauthConfigurationDigest } from '@opencrane/tools-credentials-oauth/configuration';
import { toolPolicyFromRows } from '@opencrane/tools-review/choices';
import { readCurrentCompanyProfile } from '@opencrane/tools-accounts/company/profile';
import {
  startOAuthConfigurationChange, finishOAuthConfigurationChange,
} from '@opencrane/tools-accounts/oauth/configuration';

import { joinedMember, routine } from '../../../../../libs/authz/main/test/routine-fixture.ts';
import { computerChannel } from '../../../../computer/test/support/bridge/channel.ts';
import { connectBridge } from '../../../src/chat/bridge.ts';
import {
  oauthSelectionFixture,
} from '../../../../../libs/models/main/test/support/oauth-selection.ts';
import * as routineSession from '../../../src/routines/preparation/routine-session.ts';
import { createRoutineComposition } from '../../../src/routines/delivery/routine-composition.ts';
import {
  ActorId, SharedEvent, SessionFrame, MessageField, BridgeCommand, GrantResource,
  SigningFormat,
} from '../../conversations/examples.ts';
import { RoutineRecord, RoutineExample } from '../examples.ts';
import { observeFrames } from '../bridge-frames.ts';

const readTool = 'read';
const companyAccount = 'company';
const oauthConfirmed = 'oauth_confirmed';
const chooseAccount = 'select';
const recoveredSecret = 'recovered';
const activeRoutine = 'active';
const teamResource = 'team';
const interruptTurn = 'turn/interrupt';
const choiceChange = 'choice';
const memberResource = 'member';
const assistantResource = 'assistant';
const accountSelected = 'connection.selected';
const computerIdentity = 'computer';
const installation = 'test';
const workerId = 'routine-worker';
const serverPrincipal = 'opencrane-server';
const ordersRoutine = 'orders';
const routineOccurrence = 'occurrence';
const billingTeam = 'billing';
const salesTeam = 'sales';
const providerModel = 'gpt-6.1-sol';
const companyServer = 'odoo';
const computerStream = 'computer-sales-assistant';

const credentialLifetimeMs = 120_000;
const activationWindowMs = 60_000;
const wakeDelayMs = 14_000;

/** Read and append the events for the current test only. */
export let nats: Awaited<ReturnType<typeof natsFixture>>;
let fga: Awaited<ReturnType<typeof openfga>>;

/** Check the member and assistant grants against this test’s access store. */
export let binding: Awaited<ReturnType<typeof createStore>>;

/** Use the current budget writer, including after an event store restart. */
export let actor: BudgetActor;
let directory: string;
let now: number;
let owned: boolean;

/** Inspect the isolated Computer and its recorded thread activity. */
export let preparedComputer: Awaited<ReturnType<typeof startComputer>>;

/** Use the selected company profile and credential reader for this occurrence. */
export let company: Awaited<ReturnType<typeof prepareCompany>>;

/** Identify the one saved occurrence under test. */
export const input = { routineId: ordersRoutine, occurrenceId: routineOccurrence };

/** Address the private conversation created by this occurrence. */
export const conversationId = 'routine-session-occurrence';

/** Identify the first message of the prepared conversation. */
export const messageId = 'routine-input-occurrence';

/** Identify the turn the worker may send once. */
export const turnId = 'routine-turn-occurrence';
const rootHash = createHash('sha256');
rootHash.update(JSON.stringify([installation, conversationId, turnId]));

/** Identify the spending allowance bound to this occurrence. */
export const rootId = rootHash.digest('hex');

/** Read the event name before simulating a failure in the append. */
export const proposedEvent = z.object({ type: z.string() });

/** Return the time seen by the worker after any simulated wake delay. */
export function clock()
{
  return now;
}

/** Report whether the worker still owns the pending occurrence. */
export function checkCurrent()
{
  return Promise.resolve(owned);
}

/** Build the worker identity for the current access store. */
export function worker()
{
  return { silo: installation, binding, workerId, checkCurrent, now: clock };
}

/** Prepare a server event that can be replayed under its original command. */
export function record(id: string, subject: string, type: string, data: EventPayload): EventEnvelope
{
  return { ...event(id, subject, type), source: serverPrincipal, commandId: id, data };
}

/** Fail on unexpected access to a private service. */
export function forbidden(): never
{
  throw new Error('private-service-canary');
}

/** Save grants and apply them to the authorisation store. */
async function apply(events: EventEnvelope[])
{
  await nats.seed(events);
  const auth = memberAuthorisation(binding, nats.store);
  const db = { query: forbidden };
  for (const saved of events) {
    await auth.handler.handle(saved, db);
  }
}

/** Save an opted-in company account, tool selection and OAuth configuration. */
async function prepareCompany()
{
  const selected = await oauthSelectionFixture(nats, ActorId.Alice, companyServer, 'orders-bot');
  const serverRows = await history(nats.store, 'mcp-odoo', installation);
  const policy = toolPolicyFromRows(serverRows);

  /** Choose the tool for which the account grants access. */
  function isReadTool(tool: (typeof policy.tools)[number])
  {
    return tool.name === readTool;
  }
  const currentTool = policy.tools.find(isReadTool);
  assert.ok(currentTool);
  const destinationHash = createHash('sha256');
  destinationHash.update(JSON.stringify('https://example.test'));
  const tool = { name: currentTool.name, revision: currentTool.revision,
    schemaDigest: policy.catalogue!.schemaDigest,
    destinationDigest: destinationHash.digest('hex'),
    policyRevision: policy.policyRevision, costCents: 0 as const };
  const serverId = companyServer;
  const profileId = 'orders-bot';
  const optInSubject = `connection-company-${serverId}`;
  const optIn = record(connectionOperationId(installation, optInSubject, 'enable'),
    optInSubject, 'connection.company_opt_in_set', {
    serverId, connectionId: 'installed', registrationRevision: serverRows[0]!.sequence,
    enabled: true, changedBy: ActorId.Alice, expectedSequence: 0 });
  optIn.commandId = 'enable';
  optIn.principal = { kind: MessageField.Human, id: ActorId.Alice };
  await nats.seed([optIn]);
  const profileSubject = `connection-company:${serverId}:${profileId}`;
  const operationId = connectionOperationId(installation, profileSubject, 'save');
  const account = { issuer: selected.configuration.issuer, subject: 'verified-bot',
    scopes: ['openid', readTool], expiresAt: Date.now() + credentialLifetimeMs };
  const accountHash = createHash('sha256');
  accountHash.update(JSON.stringify(account));
  const activation = { connectionId: 'installed', ownerKind: companyAccount, purpose: companyAccount,
    generation: 1, uid: 'uid', resourceVersion: '1',
    endpointDigest: selected.configuration.endpointDigest, operationId,
    changedBy: ActorId.Alice, expectedSequence: 0, appendUntil: Date.now() + activationWindowMs,
    reason: oauthConfirmed, registrationRevision: serverRows[0]!.sequence,
    optInRevision: await nats.store.head(optInSubject), account,
    configurationDigest: oauthConfigurationDigest(selected.configuration) };
  const profile = record(operationId, profileSubject, 'connection.created', {
    siloId: installation, custodianId: ActorId.Alice, serverId, profile: profileId,
    secretRef: 'secret:synthetic', activation });
  profile.commandId = 'save';
  profile.principal = { kind: MessageField.Human, id: ActorId.Alice };
  await nats.seed([profile]);
  const profileRevision = await nats.store.head(profileSubject);
  const selectionSubject = `connection-selection-alice-${serverId}`;
  const selectionHash = createHash('sha256');
  selectionHash.update(JSON.stringify([installation, selectionSubject, choiceChange]));
  const choice = record(selectionHash.digest('hex'), selectionSubject, accountSelected, {
    action: chooseAccount, userId: ActorId.Alice, serverId, connectionId: 'installed', profileId,
    profileRevision, expectedSequence: 0, ownerKind: companyAccount, siloId: installation,
    generation: 1, accountDigest: accountHash.digest('hex') });
  choice.commandId = choiceChange;
  choice.principal = { kind: MessageField.Human, id: ActorId.Alice };
  await nats.seed([choice]);
  const change = await startOAuthConfigurationChange(nats.store, installation, serverId);
  await finishOAuthConfigurationChange(nats.store, installation, serverId, change,
    selected.loadConfiguration);
  type Recover = Parameters<typeof readCurrentCompanyProfile>[0]['recover'];
  const recover = vi.fn<Recover>();
  recover.mockResolvedValue({ status: recoveredSecret, identity: {
    reference: 'synthetic', uid: 'uid', resourceVersion: '1' } });
  return { tool, profileRevision, loadConfiguration: selected.loadConfiguration, recover };
}

/** Start the budget writer against the current event store. */
export async function startBudget()
{
  actor = new BudgetActor(nats.store, installation);
  await actor.start(10_000, 10_000, salesTeam);
}

/** Simulate another worker taking responsibility for this occurrence. */
export function releaseOwnership()
{
  owned = false;
}

/** Prepare a due Routine with a company account and a funded Computer. */
export async function setup()
{
  nats = await natsFixture();
  fga = await openfga();
  binding = await createStore(fga.apiUrl, installation);
  directory = await mkdtemp('/tmp/routine-composition-');

  now = Date.parse('2026-10-11T07:00:00Z');
  owned = true;
  company = await prepareCompany();
  const created = routine(RoutineRecord.Created);
  const original = foldRoutine(undefined, created).definition!;
  const instructions = 'Private routine instructions';
  const definition = { ...original.definition, instructions, connectionId: 'installed',
    profileRevision: company.profileRevision, connectionRevision: company.profileRevision,
    scopes: [readTool], tool: company.tool };
  const active = { ...created, data: { ...original, definition, status: activeRoutine } };
  const events = [joinedMember(ActorId.Alice)];
  for (const group of [salesTeam, billingTeam]) {
    const team = { teamId: group, name: group, createdBy: ActorId.Alice };
    const membership = { teamId: group, memberId: ActorId.Alice, addedBy: ActorId.Alice };
    events.push(record(`created-${group}`, `team-${group}`, 'team.created', team));
    events.push(record(`added-${group}`, `team-${group}`, 'team.member_added', membership));
  }
  const assistant = { assistantId: RoutineExample.AssistantId, kind: teamResource,
    ownerId: billingTeam, payingGroupId: salesTeam };
  events.push(record(assistantResource, 'assistant-sales-assistant', SharedEvent.AssistantCreated, assistant));
  events.push(active);
  for (const [granteeKind, granteeId] of [[memberResource, ActorId.Alice], [assistantResource, RoutineExample.AssistantId]]) {
    const grant = { resourceType: GrantResource.Model, resourceId: providerModel, granteeKind, granteeId,
      grantedBy: ActorId.Alice };
    events.push(record(`grant-${granteeKind}`, grantStream(GrantResource.Model, providerModel),
      SharedEvent.GrantGiven, grant));
    const companyGrant = { ...grant, resourceType: GrantResource.ToolServer, resourceId: companyServer };
    events.push(record(`company-grant-${granteeKind}`, grantStream(GrantResource.ToolServer, companyServer),
      SharedEvent.GrantGiven, companyGrant));
  }
  await apply(events);
  const due = { version: 1, routineId: ordersRoutine, definitionRevision: 1,
    scheduleRevision: 1, controlRevision: 1, definition, occurrenceId: routineOccurrence,
    conversationId, messageId, turnId, rootId, source: 'scheduled',
    slot: original.next!, firedAt: original.next!.at, startBy: '2026-10-11T07:01:00Z' };
  const claimed = record('due', RoutineExample.RoutineStream, RoutineRecord.Due, due);
  claimed.principal = { kind: MessageField.System, id: serverPrincipal };
  await nats.seed([claimed]);
  const computer = { assistantId: RoutineExample.AssistantId, computerId: computerIdentity, generation: 1 };
  const ready = record(SessionFrame.Ready, computerStream, SharedEvent.ComputerReady, computer);
  const computerClaim = { ...computer, tokenId: 'token:fixture-computer' };
  const computerClaimed = record('claimed', computerStream,
    SharedEvent.ComputerClaimed, computerClaim);
  await nats.seed([computerClaimed, ready]);
  await startBudget();
  preparedComputer = await startComputer();
  const prepareSession = routineSession.prepareRoutineSession;

  /** Apply the new conversation to authorisation before returning its session. */
  async function projectSession(...supplied: Parameters<typeof prepareSession>)
  {
    const result = await prepareSession(...supplied);
    const rows = await history(nats.store, `conversation-${conversationId}`, installation);
    const creation = rows[0]!.event;
    const auth = memberAuthorisation(binding, nats.store);
    const database = { query: forbidden };
    await auth.handler.handle(creation, database);

    /** Wait until the new grant can be checked. */
    async function applied()
    {
      return (await auth.checkApplied(creation.id)).allowed;
    }
    await until(applied);
    return result;
  }
  const sessionSpy = vi.spyOn(routineSession, 'prepareRoutineSession');
  sessionSpy.mockImplementation(projectSession);
}

/** Record the private sessions and frames used by a disposable Computer. */
async function startComputer()
{
  const executedThreads: string[] = [];
  const interruptedThreads: string[] = [];
  const frames: z.infer<typeof savedEventFields>[] = [];
  let nativeStarts = 0;
  let closedSessions = 0;

  /** Provide the bridge with an in-memory turn grant. */
  function grant()
  {
    return Promise.resolve();
  }

  /** Issue a test credential long enough for a single delivery attempt. */
  function credential()
  {
    return { value: 'fixture-bridge', expiresAt: Date.now() + credentialLifetimeMs };
  }

  /** Keep each delivery attempt on its own ephemeral thread. */
  function privateSession()
  {
    const lifetime = Promise.withResolvers<void>();
    // The loader sends thread/start before it can use this private thread.
    let threadId: string;

    /** Release resources held by the private session or Computer connection. */
    function close()
    {
      closedSessions++;
      lifetime.resolve();
    }

    /** Track execution and interruption separately from native thread setup. */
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
      if (method === interruptTurn) {
        const interruptedThread = threadIdSchema.parse(params['threadId']);
        interruptedThreads.push(interruptedThread);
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
    bearer: 'fixture-bridge', url: `ws://127.0.0.1:${address.port}/bridge` };
  const options = { silo: installation, store: nats.store, binding };
  const link = await connectBridge(options, connection, tokens);
  const send = link.socket.send.bind(link.socket);

  /** Keep a checked copy of each frame sent to the Computer. */
  function track(bytes: string | Buffer | Uint8Array)
  {
    if (typeof bytes === 'string') {
      frames.push(savedEventFields.parse(JSON.parse(bytes)));
    }
    send(bytes);
  }
  observeFrames(link.socket, track);

  /** Return the bridge connected to the requested assistant. */
  function wake(assistantId: string)
  {
    assert.equal(assistantId, RoutineExample.AssistantId);
    const ready = { link, generation: 1 };
    return Promise.resolve(ready);
  }

  /** Release resources held by the private session or Computer connection. */
  async function close()
  {
    link.socket.terminate();
    await channel.close();
    await link.settled();
    server.close();
  }

  /** Report when a private thread has started its turn. */
  function executed()
  {
    return executedThreads.length === 1;
  }
  return { link, wake, close, executed, executedThreads, interruptedThreads, frames, send: track,
    get nativeStarts()
    {
      return nativeStarts;
    },
    get closedSessions()
    {
      return closedSessions;
    } };
}

/** Close all disposable services and remove the Computer journal. */
export async function cleanup()
{
  vi.restoreAllMocks();
  await preparedComputer?.close();
  await fga?.close();
  await nats?.close();
  if (directory) {
    const options = { recursive: true, force: true };
    await rm(directory, options);
  }
}

/** Advance both clocks by the simulated Computer wake time. */
export function advanceWake()
{
  const monotonic = performance.now.bind(performance);

  /** Offset the monotonic clock by the same delay as the worker clock. */
  function afterWake()
  {
    return monotonic() + wakeDelayMs;
  }
  now += wakeDelayMs;
  const clockSpy = vi.spyOn(performance, 'now');
  clockSpy.mockImplementation(afterWake);
}

type Options = Parameters<typeof createRoutineComposition>[0];

/** Confirm the unchanged test credential version. */
export function syntheticConfirmCredentialUse(_authorisedVersion: string)
{
  return Promise.resolve('1');
}

/** Approve the saved occurrence without changing its credential. */
export function syntheticCompanyPreflight(run: Parameters<NonNullable<Options['companyPreflight']>>[0],
  computerGeneration: number)
{

  /** Keep the test account available unless a case replaces the reader. */
  function confirmCurrent()
  {
    return Promise.resolve();
  }

  /** Return the version approved during preparation. */
  function confirmCredentialUse(_authorisedVersion: string)
  {
    return Promise.resolve('1');
  }
  const company = { occurrenceId: run.occurrenceId, rootId: run.rootId,
    computerGeneration, configurationDigest: 'a'.repeat(64),
    custodyRecordVersion: '1', confirmCurrent, confirmCredentialUse };
  return Promise.resolve(company);
}

/** Create one sender attempt for the prepared Routine and current budget. */
export function compose(options: Options = { enabled: true })
{
  const companyPreflight = options.companyPreflight ?? syntheticCompanyPreflight;
  const checked = { ...options, companyPreflight };
  const attempt = { input, senderAttemptId: 'sender-attempt' };
  return createRoutineComposition(checked, nats.store, worker(), attempt, actor);
}

/** Read matching events from the selected stream. */
export async function saved(type: string, subject: string)
{
  const rows = await history(nats.store, subject, installation);

  /** Select only the requested event name. */
  function matches(row: typeof rows[number])
  {
    return row.event.type === type;
  }
  return rows.filter(matches);
}

/** Send once using the current worker, account and Computer. */
export function sendPrepared(wake: Parameters<ReturnType<typeof compose>['send']>[0], options?: Options)
{
  const composition = compose(options);
  return composition.send(wake);
}
