import { afterEach, beforeEach, expect, it, vi } from 'vitest';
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
import { getEventDefinition } from '@opencrane/events/event-lookup';
import { savedEventFields } from '@opencrane/events-envelope/testing';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { BudgetActor } from '@opencrane/models/budget-actor';
import { rootTotals } from '@opencrane/models/root-budget';
import { priceTableId } from '@opencrane/models-pricing';
import { history } from '@opencrane/event-store/event-history';

import { openfga } from '../../../libs/authz/main/test/services.ts';
import { joinedMember, routine } from '../../../libs/authz/main/test/routine-fixture.ts';
import { computerChannel } from '../../computer/test/support/bridge/channel.ts';
import { connectBridge } from '../src/chat/bridge.ts';
import { holdFixtureClock } from '../../ops/test/support/routine-clock.ts';
import { expectRoutineInput } from './support/routines/delivery/routine-prose.ts';
import { oauthSelectionFixture } from '../../../libs/models/main/test/support/oauth-selection.ts';
import { connectionOperationId } from '@opencrane/models/oauth-refresh-fold';
import { oauthConfigurationDigest } from '@opencrane/models/oauth-configuration';
import { toolPolicyFromRows } from '../../../libs/models/main/src/tool-policy.ts';
import { foldCompanyConnection } from '../../../libs/models/main/src/company-bearer.ts';
import { foldConnectionSelection } from '../../../libs/models/main/src/connection-selection.ts';
import { companySelectionFacts } from '../../../libs/models/main/src/company-selection.ts';
import { readCurrentCompanyProfile } from '@opencrane/tools-accounts/company/profile';
import { startOAuthConfigurationChange, finishOAuthConfigurationChange }
  from '@opencrane/tools-accounts/oauth/configuration';
import * as routineSession from '../src/routines/preparation/routine-session.ts';
import { createRoutineComposition, createRoutineCompanyDelivery }
  from '../src/routines/delivery/routine-composition.ts';
import { bindRoutineBudgetOwner } from '../src/routines/delivery/routine-delivery-owner.ts';
import { routineCompanyPreflightFromCustody } from '../src/routine-company-preflight.ts';

let nats: Awaited<ReturnType<typeof natsFixture>>;
let fga: Awaited<ReturnType<typeof openfga>>;
let binding: Awaited<ReturnType<typeof createStore>>;
let actor: BudgetActor;
let directory: string;
let now: number;
let owned: boolean;
let preparedComputer: Awaited<ReturnType<typeof startComputer>>;
let company: Awaited<ReturnType<typeof prepareCompany>>;
const input = { routineId: 'orders', occurrenceId: 'occurrence' };
const conversationId = 'routine-session-occurrence';
const messageId = 'routine-input-occurrence';
const turnId = 'routine-turn-occurrence';
const rootHash = createHash('sha256');
rootHash.update(JSON.stringify(['test', conversationId, turnId]));
const rootId = rootHash.digest('hex');
const proposedEvent = z.object({ type: z.string() });
const frameSchema = z.record(z.string(), z.unknown());
function clock() {
  return now;
}
function checkCurrent() {
  return Promise.resolve(owned);
}
function worker() {
  return { silo: 'test', binding, workerId: 'routine-worker', checkCurrent, now: clock };
}
function record(id: string, subject: string, type: string, data: EventPayload): EventEnvelope {
  return { ...event(id, subject, type), source: 'opencrane-server', commandId: id, data };
}
function forbidden(): never {
  throw new Error('private-service-canary');
}
async function apply(events: EventEnvelope[]) {
  await nats.seed(events);
  const auth = memberAuthorisation(binding, nats.store);
  const db = { query: forbidden };
  for (const saved of events) {
    await auth.handler.handle(saved, db);
  }
}
async function prepareCompany() {
  const selected = await oauthSelectionFixture(nats, 'alice', 'odoo', 'orders-bot');
  const serverRows = await history(nats.store, 'mcp-odoo', 'test');
  const policy = toolPolicyFromRows(serverRows);
  function isReadTool(tool: (typeof policy.tools)[number]) {
    return tool.name === 'read';
  }
  const readTool = policy.tools.find(isReadTool)!;
  const destinationHash = createHash('sha256');
  destinationHash.update(JSON.stringify('https://example.test'));
  const tool = { name: readTool.name, revision: readTool.revision,
    schemaDigest: policy.catalogue!.schemaDigest,
    destinationDigest: destinationHash.digest('hex'),
    policyRevision: policy.policyRevision, costCents: 0 as const };
  const serverId = 'odoo';
  const profileId = 'orders-bot';
  const optInSubject = `connection-company-${serverId}`;
  const optIn = record(connectionOperationId('test', optInSubject, 'enable'),
    optInSubject, 'connection.company_opt_in_set', {
    serverId, connectionId: 'installed', registrationRevision: serverRows[0]!.sequence,
    enabled: true, changedBy: 'alice', expectedSequence: 0 });
  optIn.commandId = 'enable';
  optIn.principal = { kind: 'human', id: 'alice' };
  await nats.seed([optIn]);
  const profileSubject = `connection-company:${serverId}:${profileId}`;
  const operationId = connectionOperationId('test', profileSubject, 'save');
  const account = { issuer: selected.configuration.issuer, subject: 'verified-bot',
    scopes: ['openid', 'read'], expiresAt: Date.now() + 120_000 };
  const accountHash = createHash('sha256');
  accountHash.update(JSON.stringify(account));
  const activation = { connectionId: 'installed', ownerKind: 'company', purpose: 'company',
    generation: 1, uid: 'uid', resourceVersion: '1',
    endpointDigest: selected.configuration.endpointDigest, operationId,
    changedBy: 'alice', expectedSequence: 0, appendUntil: Date.now() + 60_000,
    reason: 'oauth_confirmed', registrationRevision: serverRows[0]!.sequence,
    optInRevision: await nats.store.head(optInSubject), account,
    configurationDigest: oauthConfigurationDigest(selected.configuration) };
  const profile = record(operationId, profileSubject, 'connection.created', {
    siloId: 'test', custodianId: 'alice', serverId, profile: profileId,
    secretRef: 'secret:synthetic', activation });
  profile.commandId = 'save';
  profile.principal = { kind: 'human', id: 'alice' };
  await nats.seed([profile]);
  const profileRevision = await nats.store.head(profileSubject);
  const selectionSubject = `connection-selection-alice-${serverId}`;
  const selectionHash = createHash('sha256');
  selectionHash.update(JSON.stringify(['test', selectionSubject, 'choice']));
  const choice = record(selectionHash.digest('hex'), selectionSubject, 'connection.selected', {
    action: 'select', userId: 'alice', serverId, connectionId: 'installed', profileId,
    profileRevision, expectedSequence: 0, ownerKind: 'company', siloId: 'test',
    generation: 1, accountDigest: accountHash.digest('hex') });
  choice.commandId = 'choice';
  choice.principal = { kind: 'human', id: 'alice' };
  await nats.seed([choice]);
  const change = await startOAuthConfigurationChange(nats.store, 'test', serverId);
  await finishOAuthConfigurationChange(nats.store, 'test', serverId, change,
    selected.loadConfiguration);
  const recover = vi.fn().mockResolvedValue({ status: 'recovered', identity: {
    reference: 'synthetic', uid: 'uid', resourceVersion: '1' } });
  return { tool, profileRevision, loadConfiguration: selected.loadConfiguration, recover };
}
async function setup() {
  nats = await natsFixture();
  fga = await openfga();
  binding = await createStore(fga.apiUrl, 'test');
  directory = await mkdtemp('/tmp/routine-composition-');

  now = Date.parse('2026-10-11T07:00:00Z');
  owned = true;
  company = await prepareCompany();
  const created = routine('routine.created');
  const original = foldRoutine(undefined, created).definition!;
  const instructions = 'Private routine instructions';
  const definition = { ...original.definition, instructions, connectionId: 'installed',
    profileRevision: company.profileRevision, connectionRevision: company.profileRevision,
    scopes: ['read'], tool: company.tool };
  const active = { ...created, data: { ...original, definition, status: 'active' } };
  const events = [joinedMember('alice')];
  for (const group of ['sales', 'billing']) {
    const team = { teamId: group, name: group, createdBy: 'alice' };
    const membership = { teamId: group, memberId: 'alice', addedBy: 'alice' };
    events.push(record(`created-${group}`, `team-${group}`, 'team.created', team));
    events.push(record(`added-${group}`, `team-${group}`, 'team.member_added', membership));
  }
  const assistant = { assistantId: 'sales-assistant', kind: 'team',
    ownerId: 'billing', payingGroupId: 'sales' };
  events.push(record('assistant', 'assistant-sales-assistant', 'assistant.created', assistant));
  events.push(active);
  for (const [granteeKind, granteeId] of [['member', 'alice'], ['assistant', 'sales-assistant']]) {
    const grant = { resourceType: 'model', resourceId: 'gpt-6.1-sol', granteeKind, granteeId,
      grantedBy: 'alice' };
    events.push(record(`grant-${granteeKind}`, grantStream('model', 'gpt-6.1-sol'),
      'grant.given', grant));
    const companyGrant = { ...grant, resourceType: 'mcp_server', resourceId: 'odoo' };
    events.push(record(`company-grant-${granteeKind}`, grantStream('mcp_server', 'odoo'),
      'grant.given', companyGrant));
  }
  await apply(events);
  const due = { version: 1, routineId: 'orders', definitionRevision: 1,
    scheduleRevision: 1, controlRevision: 1, definition, occurrenceId: 'occurrence',
    conversationId, messageId, turnId, rootId, source: 'scheduled',
    slot: original.next!, firedAt: original.next!.at, startBy: '2026-10-11T07:01:00Z' };
  const claimed = record('due', 'routine-orders', 'routine.due', due);
  claimed.principal = { kind: 'system', id: 'opencrane-server' };
  await nats.seed([claimed]);
  const computer = { assistantId: 'sales-assistant', computerId: 'computer', generation: 1 };
  const ready = record('ready', 'computer-sales-assistant', 'computer.ready', computer);
  const computerClaim = { ...computer, tokenId: 'token:fixture-computer' };
  const computerClaimed = record('claimed', 'computer-sales-assistant',
    'computer.claimed', computerClaim);
  await nats.seed([computerClaimed, ready]);
  actor = new BudgetActor(nats.store, 'test');
  await actor.start(10_000, 10_000, 'sales');
  preparedComputer = await startComputer();
  const prepareSession = routineSession.prepareRoutineSession;
  async function projectSession(...supplied: Parameters<typeof prepareSession>) {
    const result = await prepareSession(...supplied);
    const rows = await history(nats.store, `conversation-${conversationId}`, 'test');
    const creation = rows[0]!.event;
    const auth = memberAuthorisation(binding, nats.store);
    const database = { query: forbidden };
    await auth.handler.handle(creation, database);
    async function applied() {
      return (await auth.checkApplied(creation.id)).allowed;
    }
    await until(applied);
    return result;
  }
  const sessionSpy = vi.spyOn(routineSession, 'prepareRoutineSession');
  sessionSpy.mockImplementation(projectSession);
}
async function startComputer() {
  const executedThreads: string[] = [];
  const interruptedThreads: string[] = [];
  const frames: Record<string, unknown>[] = [];
  let nativeStarts = 0;
  let closedSessions = 0;
  function grant() {
    return Promise.resolve();
  }
  function credential() {
    return { value: 'fixture-bridge', expiresAt: Date.now() + 120_000 };
  }
  function privateSession() {
    const lifetime = Promise.withResolvers<void>();
    // The loader sends thread/start before it can use this private thread.
    let threadId: string;
    function close() {
      closedSessions++;
      lifetime.resolve();
    }
    function rpc(method: string, params: Record<string, z.core.util.JSONType>) {
      if (method === 'thread/start') {
        nativeStarts++;
        threadId = `native-${nativeStarts}`;
        expect(params).not.toHaveProperty('threadId');
      }
      if (method === 'turn/start') {
        expect(params['threadId']).toBe(threadId);
        expect(JSON.stringify(params)).toContain('Private routine instructions');
        executedThreads.push(String(threadId));
      }
      if (method === 'turn/interrupt') {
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
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' } };
  const pair = generateKeyPairSync('ec', keyOptions);
  const fileOptions = { mode: 0o600 };
  await writeFile(`${directory}/signing.pem`, pair.privateKey, fileOptions);
  const tokenOptions = { privateKeyPath: `${directory}/signing.pem`,
    issuer: 'https://routine.test/' };
  const tokens = await tokenIssuer(tokenOptions);
  const connection = { computerId: 'computer', assistantId: 'sales-assistant',
    bearer: 'fixture-bridge', url: `ws://127.0.0.1:${address.port}/bridge` };
  const options = { silo: 'test', store: nats.store, binding };
  const link = await connectBridge(options, connection, tokens);
  const send = link.socket.send.bind(link.socket);
  function track(bytes: Parameters<typeof send>[0]) {
    if (typeof bytes === 'string') {
      frames.push(frameSchema.parse(JSON.parse(bytes)));
    }
    send(bytes);
  }
  const sendSpy = vi.spyOn(link.socket, 'send');
  sendSpy.mockImplementation(track);
  function wake(assistantId: string) {
    expect(assistantId).toBe('sales-assistant');
    const ready = { link, generation: 1 };
    return Promise.resolve(ready);
  }
  async function close() {
    link.socket.terminate();
    await channel.close();
    await link.settled();
    server.close();
  }
  function executed() {
    return executedThreads.length === 1;
  }
  return { link, wake, close, executed, executedThreads, interruptedThreads, frames, send: track,
    get nativeStarts() {
      return nativeStarts;
    },
    get closedSessions() {
      return closedSessions;
    } };
}
async function cleanup() {
  vi.restoreAllMocks();
  await preparedComputer?.close();
  await fga?.close();
  await nats?.close();
  if (directory) {
    const options = { recursive: true, force: true };
    await rm(directory, options);
  }
}
beforeEach(setup);
afterEach(cleanup);

type Options = Parameters<typeof createRoutineComposition>[0];
function syntheticConfirmCredentialUse(_authorisedVersion: string) {
  return Promise.resolve('1');
}
function syntheticCompanyPreflight(run: Parameters<NonNullable<Options['companyPreflight']>>[0],
  computerGeneration: number) {
  function confirmCurrent() {
    return Promise.resolve();
  }
  function confirmCredentialUse(_authorisedVersion: string) {
    return Promise.resolve('1');
  }
  const company = { occurrenceId: run.occurrenceId, rootId: run.rootId,
    computerGeneration, configurationDigest: 'a'.repeat(64),
    custodyRecordVersion: '1', confirmCurrent, confirmCredentialUse };
  return Promise.resolve(company);
}
function compose(options: Options = { enabled: true }) {
  const companyPreflight = options.companyPreflight ?? syntheticCompanyPreflight;
  const checked = { ...options, companyPreflight };
  const attempt = { input, senderAttemptId: 'sender-attempt' };
  return createRoutineComposition(checked, nats.store, worker(), attempt, actor);
}
async function saved(type: string, subject: string) {
  const rows = await history(nats.store, subject, 'test');
  function matches(row: typeof rows[number]) {
    return row.event.type === type;
  }
  return rows.filter(matches);
}
async function wrongCompanyPreflightIdentity(
  field: 'occurrenceId' | 'rootId' | 'computerGeneration') {
  async function companyPreflight(
    run: Parameters<NonNullable<Options['companyPreflight']>>[0],
    computerGeneration: number) {
    const company = await syntheticCompanyPreflight(run, computerGeneration);
    if (field === 'occurrenceId') company.occurrenceId = 'another-occurrence';
    if (field === 'rootId') company.rootId = 'another-root';
    if (field === 'computerGeneration') company.computerGeneration += 1;
    return company;
  }
  const composition = compose({ enabled: true, companyPreflight });
  expect(await composition.send(preparedComputer.wake)).toEqual({ status: 'unknown' });
  expect(await saved('budget.root_allowance_set', 'budget-test')).toEqual([]);
  expect(preparedComputer.executedThreads).toEqual([]);
}
it.each(['occurrenceId', 'rootId', 'computerGeneration'] as const)(
  'refuses a company preflight with another %s before reserving money',
  wrongCompanyPreflightIdentity);
async function assertCounts(threadId = 'native-1') {
  expect(await saved('conversation.created', `conversation-${conversationId}`)).toHaveLength(1);
  expect(await saved('message.posted', `conversation-${conversationId}`)).toHaveLength(1);
  expect(await saved('budget.root_allowance_set', 'budget-test')).toHaveLength(1);
  expect(await saved('routine.run_activation_admitted', 'routine-orders')).toHaveLength(1);
  const sendAuthorisations = await saved('routine.run_send_authorised', 'routine-orders');
  expect(sendAuthorisations).toHaveLength(1);
  expect(await saved('routine.run_send_release_authorised', 'routine-orders')).toHaveLength(1);
  expect(sendAuthorisations[0]!.event.data).toMatchObject({
    configurationDigest: 'a'.repeat(64),
    custodyRecordVersion: '1',
  });
  const root = actor.state.roots[0]!;
  expect(root).toMatchObject({ payingGroupId: 'sales', allowanceCents: 1000, threadId });
  expect(rootTotals(actor.state, root.rootId)).toEqual({
    settledCents: 0, heldCents: 0, availableCents: 1000 });
  const rows = await history(nats.store, `conversation-${conversationId}`, 'test');
  expectRoutineInput(rows);
}
async function reachesPreparedThread() {
  const invocation = compose();
  async function wake(assistantId: string) {
    advanceWake();
    holdFixtureClock();
    return preparedComputer.wake(assistantId);
  }
  const results = await Promise.all([
    invocation.send(wake), invocation.send(wake),
  ]);
  expect(results).toContainEqual({ status: 'sent' });
  await until(preparedComputer.executed);
  expect(preparedComputer.executedThreads).toEqual(['native-1']);
  await assertCounts();
  const root = actor.state.roots[0]!;
  const call = { requesterId: 'alice', conversationId, turnId,
    assistantId: 'sales-assistant', payingGroupId: 'sales', threadId: 'native-1',
    computerId: 'computer', generation: 1, model: 'gpt-6.1-sol', priceTableId,
    contextDigest: '0'.repeat(64) };
  const hold = await actor.beginCall(call, undefined, undefined, root.rootId);
  await actor.uncertain(hold, 'settle_timeout');
  const before = await nats.store.head();
  await nats.stop();
  await nats.restart();
  expect(await compose().send(preparedComputer.wake)).toEqual({ status: 'unknown' });
  expect(await nats.store.head()).toBe(before);
  expect(preparedComputer.nativeStarts).toBe(1);
  expect(rootTotals(actor.state, root.rootId)).toEqual({
    settledCents: 0, heldCents: 0, availableCents: 1000 });
}
it('sends one checked due to its native thread, despite duplicate invocation and restart',
  reachesPreparedThread);

async function productionCompanyDelivery() {
  holdFixtureClock();
  const signal = new AbortController();
  function requireLeader() {
    return Promise.resolve();
  }
  const owner = bindRoutineBudgetOwner(actor, nats.store, 'test', signal.signal, requireLeader);
  const identity = { silo: 'test', binding, workerId: 'routine-worker', now: clock };
  const companyOptions = { loadConfiguration: company.loadConfiguration,
    custody: { recover: company.recover } };
  const due = { status: 'confirmed' as const, executionAvailable: false as const,
    routineId: 'orders', occurrenceId: 'occurrence', turnId };
  const leadership = { signal: signal.signal, checkCurrent };
  const budget = { actor, owner };
  const disabled = createRoutineCompanyDelivery(companyOptions, nats.store, identity,
    budget, preparedComputer.wake);
  expect(await disabled(due, leadership)).toEqual({ status: 'unknown' });
  const replay = createRoutineCompanyDelivery({ ...companyOptions, enabled: true, replay: true },
    nats.store, identity, budget, preparedComputer.wake);
  expect(await replay(due, leadership)).toEqual({ status: 'unknown' });
  expect(preparedComputer.frames).toEqual([]);
  expect(company.recover).not.toHaveBeenCalled();
  const prepared = await routineSession.loadRoutinePreparation(nats.store, worker(), input);
  const profileRows = await history(nats.store, 'connection-company:odoo:orders-bot', 'test');
  expect(foldCompanyConnection(profileRows).status).toBe('verified');
  const choiceRows = await history(nats.store, 'connection-selection-alice-odoo', 'test');
  const choice = foldConnectionSelection(choiceRows).selected!;
  expect(choice).not.toBeNull();
  const readProfile = readCurrentCompanyProfile(companyOptions.custody);
  await expect(companySelectionFacts(nats.store, 'test', choice,
    company.loadConfiguration, readProfile)).resolves.toMatchObject({ available: true });
  const preflight = routineCompanyPreflightFromCustody(nats.store, binding, 'test',
    company.loadConfiguration, companyOptions.custody);
  await expect(preflight(prepared.run, 1)).resolves.toMatchObject({
    occurrenceId: 'occurrence', rootId });
  const enabled = createRoutineCompanyDelivery({ ...companyOptions, enabled: true },
    nats.store, identity, budget, preparedComputer.wake);
  expect(await enabled(due, leadership)).toEqual({ status: 'sent' });
  await until(preparedComputer.executed);
  expect(await enabled(due, leadership)).toEqual({ status: 'unknown' });
  expect(preparedComputer.executedThreads).toEqual(['native-1']);
  expect(company.recover).toHaveBeenCalled();
  function isTurn(frame: Record<string, unknown>) {
    return frame['type'] === 'turn';
  }
  const turns = preparedComputer.frames.filter(isTurn);
  expect(turns).toHaveLength(1);
  expect(turns[0]).toMatchObject({ requesterId: 'alice', rootId,
    conversationId, messageId, id: turnId, assistantId: 'sales-assistant',
    executionMode: 'restricted' });
  const authorisations = await saved('routine.run_send_authorised', 'routine-orders');
  expect(authorisations).toHaveLength(1);
  expect(authorisations[0]!.event.data).toMatchObject({ custodyRecordVersion: '1' });
  signal.abort();
}
it('binds the saved company profile to one enabled automatic native delivery',
  productionCompanyDelivery);

type LateCompanyChange = 'choice' | 'member' | 'team' | 'assistant' | 'grant' |
  'profile' | 'oauth' | 'schema' | 'destination' | 'tariff' | 'allowance' |
  'root' | 'stop' | 'block' | 'ask' |
  'credential_uid' | 'credential_version' | 'lease';

async function recordLateCompanyChange(kind: LateCompanyChange) {
  if (kind === 'lease') {
    owned = false;
    return;
  }
  if (kind === 'credential_uid' || kind === 'credential_version') {
    const identity = { reference: 'synthetic', uid: 'uid', resourceVersion: '1' };
    if (kind === 'credential_uid') identity.uid = 'other-uid';
    if (kind === 'credential_version') identity.resourceVersion = '2';
    company.recover.mockResolvedValue({ status: 'recovered', identity });
    return;
  }
  let subject: string;
  let type: string;
  let data: EventPayload;
  let commandId = `late-${kind}`;
  let eventId = commandId;
  if (kind === 'choice') {
    subject = 'connection-selection-alice-odoo';
    type = 'connection.selected';
    data = { action: 'clear', userId: 'alice', serverId: 'odoo',
      connectionId: 'installed', expectedSequence: 1 };
    commandId = 'clear';
    eventId = connectionOperationId('test', subject, commandId);
  } else if (kind === 'member') {
    subject = 'member-alice';
    type = 'member.removed';
    data = { memberId: 'alice', removedBy: 'admin' };
  } else if (kind === 'team') {
    subject = 'team-sales';
    type = 'team.member_removed';
    data = { teamId: 'sales', memberId: 'alice', removedBy: 'admin' };
  } else if (kind === 'assistant') {
    subject = 'assistant-sales-assistant';
    type = 'assistant.settings_changed';
    data = { assistantId: 'sales-assistant', changedBy: 'alice',
      changedFields: ['active'], active: false };
  } else if (kind === 'grant') {
    subject = grantStream('mcp_server', 'odoo');
    type = 'grant.revoked';
    data = { resourceType: 'mcp_server', resourceId: 'odoo',
      granteeKind: 'member', granteeId: 'alice', revokedBy: 'admin' };
  } else if (kind === 'block' || kind === 'ask') {
    subject = 'mcp-odoo';
    type = 'mcp.tool_mode_set';
    data = { serverId: 'odoo', connectionId: 'installed', toolName: 'read',
      toolRevision: company.tool.revision, mode: kind, setBy: 'admin' };
  } else if (kind === 'profile') {
    subject = 'connection-company:odoo:orders-bot';
    type = 'connection.refreshed';
    const rows = await history(nats.store, subject, 'test');
    const saved = foldCompanyConnection(rows).data!;
    commandId = 'rotate';
    eventId = connectionOperationId('test', subject, commandId);
    const activation = { ...saved.activation,
      reason: 'bearer_rotation', generation: 2, uid: 'rotated-uid', resourceVersion: '2',
      operationId: eventId, expectedSequence: rows.at(-1)!.sequence };
    Reflect.deleteProperty(activation, 'account');
    Reflect.deleteProperty(activation, 'configurationDigest');
    data = { ...saved, secretRef: 'secret:rotated', activation };
  } else if (kind === 'oauth') {
    subject = 'mcp-odoo';
    type = 'mcp.oauth_configuration_recorded';
    data = { serverId: 'odoo', changeId: '00000000-0000-4000-8000-000000000001',
      status: 'changing' };
  } else if (kind === 'schema') {
    subject = 'mcp-odoo';
    type = 'mcp.tools_changed';
    data = { serverId: 'odoo', previousSchemaDigest: company.tool.schemaDigest,
      newSchemaDigest: 'f'.repeat(64) };
  } else if (kind === 'destination') {
    subject = 'mcp-odoo';
    type = 'mcp.server_registered';
    data = { serverId: 'odoo', kind: 'remote', locator: 'https://other.test/mcp',
      registeredBy: 'admin' };
  } else if (kind === 'tariff') {
    subject = 'mcp-odoo';
    type = 'mcp.server_discovered';
    const rows = await history(nats.store, subject, 'test');
    function isDiscovery(row: typeof rows[number]) {
      return row.event.type === type;
    }
    const previous = rows.find(isDiscovery)!;
    const payload = savedEventFields.parse(previous.event.data);
    const toolList = z.array(savedEventFields);
    const reported = toolList.parse(payload['tools']);
    /** Change only the price so the send check sees a different tariff. */
    function raiseReadPrice(tool: (typeof reported)[number])
    {
      if (tool['name'] === 'read')
        return { ...tool, costCents: 1 };
      return tool;
    }
    const tools = reported.map(raiseReadPrice);
    data = { ...payload, tools };
  } else if (kind === 'allowance') {
    subject = 'budget-test';
    type = 'budget.root_allowance_set';
    const rows = await history(nats.store, subject, 'test');
    function isAllowance(row: typeof rows[number]) {
      return row.event.type === type;
    }
    const previous = rows.find(isAllowance)!;
    const payload = savedEventFields.parse(previous.event.data);
    data = { ...payload, allowanceCents: 999 };
  } else if (kind === 'root') {
    subject = 'budget-test';
    type = 'budget.root_stopped';
    data = { rootId: actor.state.roots[0]!.rootId, reason: 'ceiling_stop',
      stopId: 'late-root-stop' };
  } else {
    subject = 'routine-orders';
    type = 'routine.run_stop_requested';
    const example = getEventDefinition(type)!.example;
    const payload = savedEventFields.parse(example);
    data = { ...payload, routineId: 'orders', occurrenceId: 'occurrence',
      rootId, conversationId, messageId, turnId };
  }
  const changed = record(eventId, subject, type, data);
  changed.commandId = commandId;
  if (kind === 'choice' || kind === 'profile' || kind === 'stop' || kind === 'assistant') {
    changed.principal = { kind: 'human', id: 'alice' };
  }
  await nats.seed([changed]);
}

async function refusesCompanyChange(kind: LateCompanyChange, afterAuthorisation: boolean) {
  holdFixtureClock();
  const signal = new AbortController();
  function requireLeader() {
    return Promise.resolve();
  }
  const owner = bindRoutineBudgetOwner(actor, nats.store, 'test', signal.signal, requireLeader);
  const identity = { silo: 'test', binding, workerId: 'routine-worker', now: clock };
  const options = { enabled: true, loadConfiguration: company.loadConfiguration,
    custody: { recover: company.recover } };
  const due = { status: 'confirmed' as const, executionAvailable: false as const,
    routineId: 'orders', occurrenceId: 'occurrence', turnId };
  const leadership = { signal: signal.signal, checkCurrent };
  const append = nats.store.append.bind(nats.store);
  let changed = false;
  async function changeAtAuthorisation(...supplied: Parameters<typeof append>) {
    const proposed = proposedEvent.parse(supplied[0].event);
    if (proposed.type === 'routine.run_send_authorised' && !changed && !afterAuthorisation) {
      changed = true;
      await recordLateCompanyChange(kind);
    }
    const result = await append(...supplied);
    if (proposed.type === 'routine.run_send_authorised' && !changed &&
        afterAuthorisation && result.status === 'appended') {
      changed = true;
      await recordLateCompanyChange(kind);
    }
    return result;
  }
  vi.spyOn(nats.store, 'append').mockImplementation(changeAtAuthorisation);
  const budget = { actor, owner };
  const deliver = createRoutineCompanyDelivery(options, nats.store, identity,
    budget, preparedComputer.wake);
  expect(await deliver(due, leadership)).toEqual({ status: 'unknown' });
  expect(changed).toBe(true);
  const authorisations = await saved('routine.run_send_authorised', 'routine-orders');
  expect(authorisations).toHaveLength(afterAuthorisation ? 1 : 0);
  function isTurn(frame: Record<string, unknown>) {
    return frame['type'] === 'turn';
  }
  expect(preparedComputer.frames.filter(isTurn)).toEqual([]);
  expect(preparedComputer.executedThreads).toEqual([]);
  signal.abort();
}
function refusesLateCompanyChange(kind: LateCompanyChange) {
  return refusesCompanyChange(kind, false);
}
function refusesAfterCompanyAuthorisation(kind: LateCompanyChange) {
  return refusesCompanyChange(kind, true);
}
it.each<LateCompanyChange>(['choice', 'member', 'team', 'assistant', 'grant',
  'profile', 'oauth', 'schema', 'destination', 'tariff', 'allowance', 'root', 'stop',
  'credential_uid', 'credential_version', 'lease'])(
  'refuses a late %s change before authorising company delivery',
  refusesLateCompanyChange);
it.each<LateCompanyChange>(['choice', 'member', 'team', 'assistant', 'grant',
  'profile', 'oauth', 'schema', 'destination', 'tariff', 'allowance', 'root', 'stop',
  'credential_uid', 'credential_version', 'lease'])(
  'refuses a late %s change before releasing company delivery',
  refusesAfterCompanyAuthorisation);

async function refusesChangedCredentialBeforeUse() {
  holdFixtureClock();
  const signal = new AbortController();
  function requireLeader() {
    return Promise.resolve();
  }
  const owner = bindRoutineBudgetOwner(actor, nats.store, 'test', signal.signal, requireLeader);
  const identity = { silo: 'test', binding, workerId: 'routine-worker', now: clock };
  const options = { enabled: true, loadConfiguration: company.loadConfiguration,
    custody: { recover: company.recover } };
  const due = { status: 'confirmed' as const, executionAvailable: false as const,
    routineId: 'orders', occurrenceId: 'occurrence', turnId };
  const leadership = { signal: signal.signal, checkCurrent };
  const append = nats.store.append.bind(nats.store);
  let changed = false;
  async function changeAfterAuthorisation(...supplied: Parameters<typeof append>) {
    const result = await append(...supplied);
    const proposed = proposedEvent.parse(supplied[0].event);
    if (proposed.type === 'routine.run_send_authorised' && result.status === 'appended') {
      company.recover.mockResolvedValue({ status: 'recovered', identity: {
        reference: 'synthetic', uid: 'uid', resourceVersion: '2' } });
      changed = true;
    }
    return result;
  }
  vi.spyOn(nats.store, 'append').mockImplementation(changeAfterAuthorisation);
  const budget = { actor, owner };
  const deliver = createRoutineCompanyDelivery(options, nats.store, identity,
    budget, preparedComputer.wake);
  expect(await deliver(due, leadership)).toEqual({ status: 'unknown' });
  expect(changed).toBe(true);
  expect(await saved('routine.run_send_authorised', 'routine-orders')).toHaveLength(1);
  const stops = await saved('routine.run_stop_requested', 'routine-orders');
  expect(stops).toHaveLength(1);
  expect(stops[0]!.event.data).toMatchObject({ reason: 'credential_changed' });
  function isTurn(frame: Record<string, unknown>) {
    return frame['type'] === 'turn';
  }
  expect(preparedComputer.frames.filter(isTurn)).toEqual([]);
  expect(preparedComputer.executedThreads).toEqual([]);
  signal.abort();
}
it('records changed custody after authorisation and before native release',
  refusesChangedCredentialBeforeUse);

async function changedCompanyDuringPreparation(kind: 'profile' | 'opt-in') {
  let current = true;
  let confirmed = 0;
  const prepare = preparedComputer.link.prepareRoutineThread;
  async function changeAfterNativeStart(...args: Parameters<typeof prepare>) {
    const threadId = await prepare(...args);
    current = false;
    return threadId;
  }
  const prepareSpy = vi.spyOn(preparedComputer.link, 'prepareRoutineThread');
  prepareSpy.mockImplementation(changeAfterNativeStart);
  function companyPreflight(run: Parameters<NonNullable<Options['companyPreflight']>>[0],
    computerGeneration: number) {
    function confirmCurrent() {
      confirmed += 1;
      if (!current) return Promise.reject(new Error(`${kind} changed`));
      return Promise.resolve();
    }
    const company = { occurrenceId: run.occurrenceId, rootId: run.rootId,
      computerGeneration, configurationDigest: 'a'.repeat(64), custodyRecordVersion: '1',
      confirmCurrent, confirmCredentialUse: syntheticConfirmCredentialUse };
    return Promise.resolve(company);
  }
  const composition = compose({ enabled: true, companyPreflight });
  expect(await composition.send(preparedComputer.wake)).toEqual({ status: 'unknown' });
  expect(preparedComputer.nativeStarts).toBe(1);
  expect(confirmed).toBeGreaterThan(0);
  expect(await saved('budget.root_allowance_set', 'budget-test')).toEqual([]);
  expect(actor.state.roots).toEqual([]);
  expect(preparedComputer.executedThreads).toEqual([]);
}
it.each(['profile', 'opt-in'] as const)(
  'refuses %s change during native preparation before allowance',
  changedCompanyDuringPreparation);

async function refusesCompanyChangeAfterAllowance(kind: 'profile' | 'opt-in') {
  let current = true;
  let confirmed = 0;
  let rejectedCurrentChecks = 0;
  let changedAfterAllowance = false;
  function matchesRoutineRoot(root: typeof actor.state.roots[number]) {
    return root.conversationId === conversationId && root.turnId === turnId;
  }
  function allowanceIsAllocated() {
    return actor.state.roots.some(matchesRoutineRoot);
  }
  function companyPreflight(run: Parameters<NonNullable<Options['companyPreflight']>>[0],
    computerGeneration: number) {
    function confirmCurrent() {
      confirmed += 1;
      if (!current) {
        rejectedCurrentChecks += 1;
        return Promise.reject(new Error(`${kind} changed`));
      }
      if (allowanceIsAllocated()) {
        current = false;
        changedAfterAllowance = true;
      }
      return Promise.resolve();
    }
    const company = { occurrenceId: run.occurrenceId, rootId: run.rootId,
      computerGeneration, configurationDigest: 'a'.repeat(64), custodyRecordVersion: '1',
      confirmCurrent, confirmCredentialUse: syntheticConfirmCredentialUse };
    return Promise.resolve(company);
  }
  const composition = compose({ enabled: true, companyPreflight });
  expect(await composition.send(preparedComputer.wake)).toEqual({ status: 'unknown' });
  expect(await saved('budget.root_allowance_set', 'budget-test')).toHaveLength(1);
  expect(changedAfterAllowance).toBe(true);
  expect(current).toBe(false);
  expect(confirmed).toBeGreaterThan(0);
  expect(rejectedCurrentChecks).toBeGreaterThan(0);
  expect(preparedComputer.executedThreads).toEqual([]);
}
it.each(['profile', 'opt-in'] as const)(
  'refuses %s change after allowance and before sending',
  refusesCompanyChangeAfterAllowance);

async function refusesToolPolicyChangeDuringAdmission() {
  const serverSubject = 'mcp-company-routine';
  const initial = record('initial-policy', serverSubject, 'mcp.tool_mode_set', {
    serverId: 'company-routine', connectionId: 'installed', toolName: 'read',
    toolRevision: 'a'.repeat(64), mode: 'allow', setBy: 'admin',
  });
  await nats.seed([initial]);
  const initialPosition = await nats.store.head(serverSubject);
  const append = nats.store.append.bind(nats.store);
  let changedDuringAdmission = false;
  async function changePolicyAfterAdmission(...supplied: Parameters<typeof append>) {
    const result = await append(...supplied);
    const proposed = proposedEvent.parse(supplied[0].event);
    if (proposed.type === 'routine.run_activation_admitted' &&
        result.status === 'appended') {
      const blocked = record('blocked-policy', serverSubject, 'mcp.tool_mode_set', {
        serverId: 'company-routine', connectionId: 'installed', toolName: 'read',
        toolRevision: 'a'.repeat(64), mode: 'block', setBy: 'admin',
      });
      await nats.seed([blocked]);
      changedDuringAdmission = true;
    }
    return result;
  }
  const appendSpy = vi.spyOn(nats.store, 'append');
  appendSpy.mockImplementation(changePolicyAfterAdmission);
  function companyPreflight(run: Parameters<NonNullable<Options['companyPreflight']>>[0],
    computerGeneration: number) {
    async function confirmCurrent() {
      const position = await nats.store.head(serverSubject);
      if (position !== initialPosition) throw new Error('Tool policy changed');
    }
    return Promise.resolve({ occurrenceId: run.occurrenceId, rootId: run.rootId,
      computerGeneration, configurationDigest: 'a'.repeat(64), custodyRecordVersion: '1',
      confirmCurrent, confirmCredentialUse: syntheticConfirmCredentialUse });
  }
  const composition = compose({ enabled: true, companyPreflight });
  expect(await composition.send(preparedComputer.wake)).toEqual({ status: 'unknown' });
  expect(changedDuringAdmission).toBe(true);
  function isTurn(frame: Record<string, unknown>) {
    return frame['type'] === 'turn';
  }
  expect(preparedComputer.frames.filter(isTurn)).toEqual([]);
  expect(preparedComputer.executedThreads).toEqual([]);
}
it('refuses a tool policy blocked while activation admission is saved',
  refusesToolPolicyChangeDuringAdmission);

async function refusesCompanyChangeInsideSendAuthorisation() {
  const append = nats.store.append.bind(nats.store);
  let authorisingSend = false;
  let changed = false;
  async function trackSendAuthorisation(...supplied: Parameters<typeof append>) {
    const proposed = proposedEvent.parse(supplied[0].event);
    if (proposed.type === 'routine.run_send_authorised') authorisingSend = true;
    try {
      return await append(...supplied);
    } finally {
      authorisingSend = false;
    }
  }
  const spy = vi.spyOn(nats.store, 'append');
  spy.mockImplementation(trackSendAuthorisation);
  function companyPreflight(run: Parameters<NonNullable<Options['companyPreflight']>>[0],
    computerGeneration: number) {
    async function confirmCurrent() {
      if (!authorisingSend || changed) return;
      const blocked = record('send-policy-blocked', 'mcp-send-policy', 'mcp.tool_mode_set', {
        serverId: 'send-policy', connectionId: 'installed', toolName: 'read',
        toolRevision: 'a'.repeat(64), mode: 'block', setBy: 'admin',
      });
      await nats.seed([blocked]);
      changed = true;
    }
    return Promise.resolve({ occurrenceId: run.occurrenceId, rootId: run.rootId,
      computerGeneration, configurationDigest: 'a'.repeat(64), custodyRecordVersion: '1',
      confirmCurrent, confirmCredentialUse: syntheticConfirmCredentialUse });
  }
  try {
    const composition = compose({ enabled: true, companyPreflight });
    expect(await composition.send(preparedComputer.wake)).toEqual({ status: 'unknown' });
    expect(changed).toBe(true);
    expect(await saved('routine.run_send_authorised', 'routine-orders')).toEqual([]);
    function isTurn(frame: Record<string, unknown>) {
      return frame['type'] === 'turn';
    }
    expect(preparedComputer.frames.filter(isTurn)).toEqual([]);
  } finally {
    spy.mockRestore();
  }
}
it('refuses a company change inside the conditional send authorisation',
  refusesCompanyChangeInsideSendAuthorisation);

async function refusesUnfinishedOAuthEditInsideSendAuthorisation() {
  const append = nats.store.append.bind(nats.store);
  let authorisingSend = false;
  let editStarted = false;
  async function trackSendAuthorisation(...supplied: Parameters<typeof append>) {
    const proposed = proposedEvent.parse(supplied[0].event);
    if (proposed.type === 'routine.run_send_authorised') authorisingSend = true;
    try {
      return await append(...supplied);
    } finally {
      authorisingSend = false;
    }
  }
  const spy = vi.spyOn(nats.store, 'append');
  spy.mockImplementation(trackSendAuthorisation);
  function companyPreflight(run: Parameters<NonNullable<Options['companyPreflight']>>[0],
    computerGeneration: number) {
    async function confirmCurrent() {
      if (!authorisingSend || editStarted) return;
      const changing = record('oauth-edit-started', 'mcp-company-routine',
        'mcp.oauth_configuration_recorded', { serverId: 'company-routine',
          changeId: '00000000-0000-4000-8000-000000000001', status: 'changing' });
      await nats.seed([changing]);
      editStarted = true;
    }
    return Promise.resolve({ occurrenceId: run.occurrenceId, rootId: run.rootId,
      computerGeneration, configurationDigest: 'a'.repeat(64), custodyRecordVersion: '1',
      confirmCurrent, confirmCredentialUse: syntheticConfirmCredentialUse });
  }
  try {
    const composition = compose({ enabled: true, companyPreflight });
    expect(await composition.send(preparedComputer.wake)).toEqual({ status: 'unknown' });
    expect(editStarted).toBe(true);
    expect(await saved('routine.run_send_authorised', 'routine-orders')).toEqual([]);
    function isTurn(frame: Record<string, unknown>) {
      return frame['type'] === 'turn';
    }
    expect(preparedComputer.frames.filter(isTurn)).toEqual([]);
    const changes = await saved('mcp.oauth_configuration_recorded', 'mcp-company-routine');
    expect(changes).toHaveLength(1);
    expect(changes[0]!.event.data).toMatchObject({ status: 'changing' });
  } finally {
    spy.mockRestore();
  }
}
it('refuses an unfinished OAuth edit during the guarded send authorisation',
  refusesUnfinishedOAuthEditInsideSendAuthorisation);

async function refusesCredentialChangeAfterFinalRead(
  kind: 'deleted' | 'changed' | 'deleted-and-access-lost' | 'access-lost') {
  let resourceVersion: string | undefined = '1';
  let changedAfterRead = false;
  let toolCalls = 0;
  function companyPreflight(run: Parameters<NonNullable<Options['companyPreflight']>>[0],
    computerGeneration: number) {
    function confirmCurrent() {
      // Keep the final authorisation read at the old version in this schedule.
      return Promise.resolve();
    }
    function confirmCredentialUse(authorisedVersion: string) {
      if (resourceVersion !== authorisedVersion) throw new Error('Credential changed');
      toolCalls += 1;
      return Promise.resolve(authorisedVersion);
    }
    return Promise.resolve({ occurrenceId: run.occurrenceId, rootId: run.rootId,
      computerGeneration, configurationDigest: 'a'.repeat(64),
      custodyRecordVersion: '1', confirmCurrent, confirmCredentialUse });
  }
  const append = nats.store.append.bind(nats.store);
  async function changeBetweenReadAndPublication(...supplied: Parameters<typeof append>) {
    const command = supplied[0];
    const proposed = proposedEvent.parse(command.event);
    if (proposed.type !== 'routine.run_send_authorised' || !command.checkAccess) {
      return append(...supplied);
    }
    const checkAccess = command.checkAccess;
    async function checkThenChange() {
      await checkAccess();
      if (kind !== 'access-lost') {
        resourceVersion = kind === 'changed' ? '2' : undefined;
      }
      if (kind === 'deleted-and-access-lost' || kind === 'access-lost') {
        owned = false;
      }
      changedAfterRead = true;
    }
    return append({ ...command, checkAccess: checkThenChange });
  }
  const spy = vi.spyOn(nats.store, 'append');
  spy.mockImplementation(changeBetweenReadAndPublication);
  try {
    const composition = compose({ enabled: true, companyPreflight });
    expect(await composition.send(preparedComputer.wake)).toEqual({ status: 'unknown' });
    expect(changedAfterRead).toBe(true);
    expect(await saved('routine.run_send_authorised', 'routine-orders')).toHaveLength(1);
    const stops = await saved('routine.run_stop_requested', 'routine-orders');
    if (kind === 'access-lost') {
      expect(stops).toEqual([]);
      expect(toolCalls).toBe(1);
    } else {
      expect(stops).toHaveLength(1);
      expect(stops[0]!.event.data).toMatchObject({ reason: 'credential_changed' });
      expect(toolCalls).toBe(0);
    }
    function isTurn(frame: Record<string, unknown>) {
      return frame['type'] === 'turn';
    }
    expect(preparedComputer.frames.filter(isTurn)).toEqual([]);
  } finally {
    spy.mockRestore();
  }
}
it.each(['deleted', 'changed', 'deleted-and-access-lost', 'access-lost'] as const)(
  'refuses a credential %s after the final read and before publication',
  refusesCredentialChangeAfterFinalRead);

async function refusesChangeDuringFinalCustodyRead(
  kind: 'stop' | 'grant' | 'block' | 'ask' | 'deadline') {
  holdFixtureClock();
  const waiting = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<void>();
  const grantSubject = grantStream('mcp_server', 'odoo');
  const grantPosition = await nats.store.head(grantSubject);
  const toolPosition = await nats.store.head('mcp-odoo');
  function companyPreflight(run: Parameters<NonNullable<Options['companyPreflight']>>[0],
    computerGeneration: number) {
    async function confirmCurrent() {
      const currentGrant = await nats.store.head(grantSubject);
      const currentTool = await nats.store.head('mcp-odoo');
      if (currentGrant !== grantPosition || currentTool !== toolPosition) {
        throw new Error('Company access changed');
      }
    }
    async function confirmCredentialUse(authorisedVersion: string) {
      expect(authorisedVersion).toBe('1');
      waiting.resolve();
      await resume.promise;
      return authorisedVersion;
    }
    return Promise.resolve({ occurrenceId: run.occurrenceId, rootId: run.rootId,
      computerGeneration, configurationDigest: 'a'.repeat(64),
      custodyRecordVersion: '1', confirmCurrent, confirmCredentialUse });
  }
  const options = { enabled: true, companyPreflight };
  const sending = compose(options).send(preparedComputer.wake);
  try {
    await waiting.promise;
    if (kind === 'deadline') {
      const expired = performance.now() + 10_000;
      function pastDeadline() {
        return expired;
      }
      vi.spyOn(performance, 'now').mockImplementation(pastDeadline);
    } else {
      await recordLateCompanyChange(kind);
    }
  } finally {
    resume.resolve();
  }
  expect(await sending).toEqual({ status: 'unknown' });
  expect(await saved('routine.run_send_authorised', 'routine-orders')).toHaveLength(1);
  expect(await saved('routine.run_send_release_authorised', 'routine-orders')).toEqual([]);
  function isTurn(frame: Record<string, unknown>) {
    return frame['type'] === 'turn';
  }
  expect(preparedComputer.frames.filter(isTurn)).toEqual([]);
}
it.each(['stop', 'grant', 'block', 'ask', 'deadline'] as const)(
  'refuses %s during the final custody read',
  refusesChangeDuringFinalCustodyRead);

async function refusesChangeDuringCustodyRecovery(kind: 'stop' | 'grant' | 'block') {
  holdFixtureClock();
  const waiting = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<void>();
  let readingFinalCredential = false;
  async function holdRecovery() {
    if (readingFinalCredential) {
      waiting.resolve();
      await resume.promise;
    }
    return { status: 'recovered' as const, identity: {
      reference: 'synthetic', uid: 'uid', resourceVersion: '1' } };
  }
  company.recover.mockImplementation(holdRecovery);
  const custody = { recover: company.recover };
  const nativePreflight = routineCompanyPreflightFromCustody(nats.store, binding, 'test',
    company.loadConfiguration, custody);
  async function companyPreflight(run: Parameters<NonNullable<Options['companyPreflight']>>[0],
    computerGeneration: number) {
    const checked = await nativePreflight(run, computerGeneration);
    async function confirmCurrent() {
      await checked.confirmCurrent();
    }
    async function confirmCredentialUse(authorisedVersion: string) {
      readingFinalCredential = true;
      return checked.confirmCredentialUse(authorisedVersion);
    }
    return { ...checked, confirmCurrent, confirmCredentialUse };
  }
  const options = { enabled: true, companyPreflight };
  const sending = compose(options).send(preparedComputer.wake);
  try {
    await waiting.promise;
    await recordLateCompanyChange(kind);
  } finally {
    resume.resolve();
  }
  expect(await sending).toEqual({ status: 'unknown' });
  expect(await saved('routine.run_send_authorised', 'routine-orders')).toHaveLength(1);
  expect(await saved('routine.run_send_release_authorised', 'routine-orders')).toEqual([]);
  function isTurn(frame: Record<string, unknown>) {
    return frame['type'] === 'turn';
  }
  expect(preparedComputer.frames.filter(isTurn)).toEqual([]);
}
it.each(['stop', 'grant', 'block'] as const)(
  'refuses saved %s while credential recovery is pending',
  refusesChangeDuringCustodyRecovery);

async function refusesChangeBeforeReleaseAppend(kind: 'stop' | 'grant' | 'block') {
  holdFixtureClock();
  const append = nats.store.append.bind(nats.store);
  let changed = false;
  let releaseConflict = false;
  async function changeBeforeRelease(...supplied: Parameters<typeof append>) {
    const command = supplied[0];
    const proposed = proposedEvent.parse(command.event);
    if (proposed.type !== 'routine.run_send_release_authorised' || !command.checkAccess) {
      return append(...supplied);
    }
    const originalCheck = command.checkAccess;
    async function changeAfterAccessCheck() {
      await originalCheck();
      changed = true;
      await recordLateCompanyChange(kind);
    }
    const result = await append({ ...command, checkAccess: changeAfterAccessCheck });
    releaseConflict = result.status === 'conflict';
    return result;
  }
  vi.spyOn(nats.store, 'append').mockImplementation(changeBeforeRelease);
  expect(await compose().send(preparedComputer.wake)).toEqual({ status: 'unknown' });
  expect(changed).toBe(true);
  expect(releaseConflict).toBe(true);
  expect(await saved('routine.run_send_release_authorised', 'routine-orders')).toEqual([]);
  function isTurn(frame: Record<string, unknown>) {
    return frame['type'] === 'turn';
  }
  expect(preparedComputer.frames.filter(isTurn)).toEqual([]);
}
it.each(['stop', 'grant', 'block'] as const)(
  'conflicts with saved %s before the release append and sends no turn',
  refusesChangeBeforeReleaseAppend);

async function stopsAfterReleaseAppend() {
  holdFixtureClock();
  expect(await compose().send(preparedComputer.wake)).toEqual({ status: 'sent' });
  await until(preparedComputer.executed);
  const release = await saved('routine.run_send_release_authorised', 'routine-orders');
  expect(release).toHaveLength(1);
  await recordLateCompanyChange('stop');
  const stop = await saved('routine.run_stop_requested', 'routine-orders');
  expect(stop).toHaveLength(1);
  expect(stop[0]!.sequence).toBeGreaterThan(release[0]!.sequence);
  await preparedComputer.link.routines.poll(conversationId);
  function hasStopFrame() {
    function isStop(frame: Record<string, unknown>) {
      return frame['type'] === 'stop' && frame['turnId'] === turnId;
    }
    expect(preparedComputer.frames.some(isStop)).toBe(true);
  }
  await vi.waitFor(hasStopFrame, { timeout: 2000 });
  function interruptedNativeTurn() {
    expect(preparedComputer.interruptedThreads).toEqual(['native-1']);
  }
  await vi.waitFor(interruptedNativeTurn, { timeout: 2000 });
}
it('stops and records a running turn when Stop follows the release append',
  stopsAfterReleaseAppend);

async function refusesLateReleaseAppendReply() {
  const clockSpy = holdFixtureClock();
  const fixedStart = performance.now();
  let elapsed = 0;
  function delayedClock() {
    return fixedStart + elapsed;
  }
  clockSpy.mockImplementation(delayedClock);
  const append = nats.store.append.bind(nats.store);
  let releaseReplyDelayed = false;
  async function delayReleaseReply(...supplied: Parameters<typeof append>) {
    const result = await append(...supplied);
    const proposed = proposedEvent.parse(supplied[0].event);
    if (proposed.type === 'routine.run_send_release_authorised') {
      elapsed += 2001;
      releaseReplyDelayed = true;
    }
    return result;
  }
  vi.spyOn(nats.store, 'append').mockImplementation(delayReleaseReply);
  expect(await compose().send(preparedComputer.wake)).toEqual({ status: 'unknown' });
  expect(releaseReplyDelayed).toBe(true);
  expect(await saved('routine.run_send_release_authorised', 'routine-orders')).toHaveLength(1);
  function isTurn(frame: Record<string, unknown>) {
    return frame['type'] === 'turn';
  }
  expect(preparedComputer.frames.filter(isTurn)).toEqual([]);
}
it('does not send when the release append reply arrives after the access deadline',
  refusesLateReleaseAppendReply);

async function inert(options: { enabled?: boolean; replay?: boolean }) {
  const before = await nats.store.head();
  const wake = vi.fn(forbidden);
  expect(await compose(options).send(wake)).toEqual({ status: 'unknown' });
  expect(wake).not.toHaveBeenCalled();
  expect(await nats.store.head()).toBe(before);
  expect(actor.state.roots).toEqual([]);
  expect(preparedComputer.frames).toEqual([]);
}
it.each([{}, { enabled: false }, { enabled: true, replay: true }])(
  'keeps default-disabled and replay inert: %j', inert);

const stages = ['conversation.created', 'message.posted', 'budget.root_allowance_set',
  'routine.run_activation_admitted', 'computer.turn_started'];
async function sendWithHeldFixtureClock() {
  // Keep fixture scheduling delays from spending the access period before the fault.
  const clockSpy = holdFixtureClock();
  try {
    return await compose().send(preparedComputer.wake);
  } finally {
    clockSpy.mockRestore();
  }
}
async function savedStageFault(stage: string, after: boolean) {
  const append = nats.store.append.bind(nats.store);
  let injected = false;
  async function failStage(...supplied: Parameters<typeof append>) {
    const proposed = proposedEvent.parse(supplied[0].event);
    const fail = !injected && proposed.type === stage;
    if (fail) {
      injected = true;
    }
    if (fail && !after) {
      forbidden();
    }
    const result = await append(...supplied);
    if (fail) {
      forbidden();
    }
    return result;
  }
  const fault = vi.spyOn(nats.store, 'append');
  fault.mockImplementation(failStage);
  await sendWithHeldFixtureClock();
  function reachedFault() {
    return injected;
  }
  await until(reachedFault);
  await preparedComputer.link.settled();
  fault.mockRestore();
  await nats.stop();
  await nats.restart();
  actor = new BudgetActor(nats.store, 'test');
  await actor.start(10_000, 10_000, 'sales');
  const before = await nats.store.head();
  const beforeAllocation = stage === 'conversation.created' || stage === 'message.posted'
    || (stage === 'budget.root_allowance_set' && !after);
  if (beforeAllocation) {
    expect(preparedComputer.executedThreads).toEqual([]);
    expect(await saved('routine.run_activation_admitted', 'routine-orders')).toEqual([]);
    expect(await sendWithHeldFixtureClock()).toEqual({ status: 'sent' });
    await until(preparedComputer.executed);
    expect(preparedComputer.executedThreads).toEqual(['native-2']);
    expect(preparedComputer.nativeStarts).toBe(2);
    await assertCounts('native-2');
    const recoveredPosition = await nats.store.head();
    expect(await sendWithHeldFixtureClock()).toEqual({ status: 'unknown' });
    expect(await nats.store.head()).toBe(recoveredPosition);
    expect(preparedComputer.executedThreads).toEqual(['native-2']);
    expect(preparedComputer.nativeStarts).toBe(2);
  } else {
    expect(await sendWithHeldFixtureClock()).toEqual({ status: 'unknown' });
    expect(await nats.store.head()).toBe(before);
    expect(preparedComputer.executedThreads).toEqual([]);
  }
  expect(actor.state.roots.length).toBeLessThanOrEqual(1);
  expect(actor.state.reservations).toEqual([]);
  for (const type of stages) {
    let subject = `conversation-${conversationId}`;
    if (type === 'budget.root_allowance_set') {
      subject = 'budget-test';
    }
    if (type === 'routine.run_activation_admitted') {
      subject = 'routine-orders';
    }
    if (type === 'computer.turn_started') {
      subject = 'computer-sales-assistant';
    }
    expect((await saved(type, subject)).length).toBeLessThanOrEqual(1);
  }
}
for (const stage of stages) {
  const checkStageFault = savedStageFault.bind(undefined, stage);
  it.each([false, true])(`recovers only before allocation after ${stage} fault, saved=%s`,
    checkStageFault);
}

async function change(kind: string) {
  if (kind === 'worker') {
    owned = false;
  } else if (kind === 'pause') {
    await nats.seed([routine('routine.paused')]);
  } else {
    const removal = { memberId: 'alice', removedBy: 'admin' };
    const removed = record('removed', 'member-alice', 'member.removed', removal);
    await nats.seed([removed]);
  }
}
function advanceWake() {
  const monotonic = performance.now.bind(performance);
  function afterWake() {
    return monotonic() + 14_000;
  }
  now += 14_000;
  const clockSpy = vi.spyOn(performance, 'now');
  clockSpy.mockImplementation(afterWake);
}
async function refusesChangedAccess(kind: string, late: boolean) {
  if (late) holdFixtureClock();
  const append = nats.store.append.bind(nats.store);
  let injected = false;
  async function afterStart(...supplied: Parameters<typeof append>) {
    const result = await append(...supplied);
    const proposed = proposedEvent.parse(supplied[0].event);
    if (proposed.type === 'computer.turn_started' && !injected) {
      injected = true;
      await change(kind);
    }
    return result;
  }
  async function wake(assistantId: string) {
    if (!late) {
      advanceWake();
      await change(kind);
    }
    return preparedComputer.wake(assistantId);
  }
  if (late) {
    const appendSpy = vi.spyOn(nats.store, 'append');
    appendSpy.mockImplementation(afterStart);
  }
  await compose().send(wake);
  if (late) {
    function refused() {
      return preparedComputer.closedSessions > 0;
    }
    await until(refused);
    expect(injected).toBe(true);
  }
  expect(preparedComputer.executedThreads).toEqual([]);
  function executable(frame: Record<string, unknown>) {
    return frame['type'] === 'ack' && typeof frame['token'] === 'string';
  }
  expect(preparedComputer.frames.filter(executable)).toEqual([]);
  expect(preparedComputer.link.socket.readyState).toBe(preparedComputer.link.socket.OPEN);
}
for (const kind of ['member', 'pause', 'worker']) {
  const checkChangedAccess = refusesChangedAccess.bind(undefined, kind);
  it.each([false, true])(`refuses ${kind} loss during wake or after saved start, late=%s`,
    checkChangedAccess);
}

async function lostSendReply() {
  const socket = preparedComputer.link.socket;
  const send = preparedComputer.send;
  function loseReply(bytes: Parameters<typeof send>[0]) {
    send(bytes);
    if (typeof bytes === 'string' && frameSchema.parse(JSON.parse(bytes))['type'] === 'turn') {
      forbidden();
    }
  }
  const sendSpy = vi.spyOn(socket, 'send');
  sendSpy.mockImplementation(loseReply);
  expect(await sendWithHeldFixtureClock()).toEqual({ status: 'unknown' });
  function refused() {
    return preparedComputer.closedSessions === 1;
  }
  await until(refused);
  await preparedComputer.link.settled();
  expect(await compose().send(preparedComputer.wake)).toEqual({ status: 'unknown' });
  await assertCounts();
  expect(preparedComputer.executedThreads).toEqual([]);
}
it('never repeats a send whose transport reply was lost', lostSendReply);

async function refusesPreparation(kind: string) {
  const link = preparedComputer.link;
  if (kind === 'missing') {
    const prepareSpy = vi.spyOn(link, 'prepareRoutineThread');
    const error = new Error('private-native-canary');
    prepareSpy.mockRejectedValue(error);
  } else if (kind === 'thread') {
    const prepare = link.prepareRoutineThread;
    async function wrongThread(...supplied: Parameters<typeof prepare>) {
      await prepare(...supplied);
      return 'not-the-native-thread';
    }
    const prepareSpy = vi.spyOn(link, 'prepareRoutineThread');
    prepareSpy.mockImplementation(wrongThread);
  }
  async function wake(assistantId: string) {
    const ready = await preparedComputer.wake(assistantId);
    if (kind === 'computer') {
      return { ...ready, link: { ...link, computerId: 'wrong-computer' } };
    }
    return ready;
  }
  await compose().send(wake);
  if (kind === 'thread') {
    function refused() {
      return preparedComputer.closedSessions > 0;
    }
    await until(refused);
  }
  expect(preparedComputer.executedThreads).toEqual([]);
  expect(link.socket.readyState).toBe(link.socket.OPEN);
}
it.each(['missing', 'computer', 'thread'])('refuses %s preparation without closing the bridge',
  refusesPreparation);

async function anotherThread() {
  holdFixtureClock();
  const append = nats.store.append.bind(nats.store);
  let injected = false;
  async function startOther(...supplied: Parameters<typeof append>) {
    const proposed = proposedEvent.parse(supplied[0].event);
    if (proposed.type === 'computer.turn_started' && !injected) {
      injected = true;
      const other = { assistantId: 'sales-assistant', computerId: 'computer',
        conversationId: 'other', turnId: 'other-turn', threadId: 'other-thread',
        requesterId: 'alice', task: 'chat_turn', executionMode: 'restricted' };
      await nats.seed([record('other-start', 'computer-sales-assistant',
        'computer.turn_started', other)]);
    }
    return append(...supplied);
  }
  const appendSpy = vi.spyOn(nats.store, 'append');
  appendSpy.mockImplementation(startOther);
  expect(await compose().send(preparedComputer.wake)).toEqual({ status: 'sent' });
  await until(preparedComputer.executed);
  expect(injected).toBe(true);
  await assertCounts();
}
it('allows another thread to start during the checked computer append', anotherThread);

async function refusesBeforeWake() {
  owned = false;
  const options = { enabled: true };
  await inert(options);
}
it('checks worker ownership before allowing wake', refusesBeforeWake);
