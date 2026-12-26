import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import type { EventPayload } from '@opencrane/events-definitions/types';
import { encodeSession } from '@opencrane/auth/session';
import { createStore, deleteStoreById, type Binding } from '@opencrane/authz/client';
import { memberAuthorisation } from '@opencrane/authz/members';
import * as authorisation from '@opencrane/authz/members';
import { databases, openfga } from '@opencrane/authz/testing';
import { appendEvent, event, natsFixture } from '@opencrane/event-store/testing';
import type { AppendCommand, AppendResult } from '@opencrane/event-store/contract';
import { parseEventByType } from '@opencrane/events/parse';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { applyProvider, providers } from '@opencrane/projections/providers';
import { pgDb } from '@opencrane/projections/postgres';
import { routines } from '@opencrane/projections/routines';
import { ProjectionRunner } from '@opencrane/projections/runner';
import { rebuildProviderProjection } from '@opencrane/projections/provider-rebuild';
import { createLogger } from '@opencrane/observability';
import { providerDefaultHandler } from '@opencrane/models/provider-bindings';
import { providerHistory, providerSecretRef } from '@opencrane/models/providers';
import { buildServer } from '../src/server.ts';
import { chatDefaultCommand, chatModel, chatVerification } from './support/conversations/chat-default.ts';
import { testAuthConfig } from '@opencrane/auth/testing/fixtures';

const configOptions = { expectedOrgId: 'org-acme' };
const config = testAuthConfig(configOptions);
const loggerOptions = { level: 'silent' as const };
let nats: Awaited<ReturnType<typeof natsFixture>>;
let fga: Awaited<ReturnType<typeof openfga>>;
let dbs: Awaited<ReturnType<typeof databases>>;
let binding: Awaited<ReturnType<typeof createStore>>;
let auth: ReturnType<typeof memberAuthorisation>;
let app: ReturnType<typeof buildServer>;
let counter = 0;

async function services() {
  fga = await openfga();
  dbs = await databases();
}
beforeAll(services, 120_000);
async function closeServices() {
  await dbs?.close();
  await fga?.close();
}
afterAll(closeServices);

export interface FixtureAppendOptions {
  subject: string;
  type: string;
  data: EventPayload;
  commandId?: string | undefined;
  apply?: boolean;
}

async function appendAndAuthorise(
  { subject, type, data, commandId = `guard-${++counter}`, apply = true }: FixtureAppendOptions,
) {
  const { event: record } = await appendEvent(nats.store, {
    id: commandId, subject, type, commandId, silo: 'acme', data,
    principal: { kind: 'human' as const, id: 'owner' },
  });
  if (apply && auth.handler.eventTypes.includes(type)) {
    await auth.handler.handle(record, pgDb(dbs.queue));
  }
  return record;
}
async function connection(providerId: string, enabled = ['gpt-6.1-sol'],
  provider = 'openai', createCommand?: string) {
  const common = { providerId, changedBy: 'owner' };
  const creation = { ...common, revision: 1, provider, name: providerId };
  const created = await appendAndAuthorise({
    subject: `provider-${providerId}`, type: 'provider.created', data: creation,
    commandId: createCommand,
  });
  const keyCommand = `key-${++counter}`;
  const key = { ...common, revision: 2,
    secretRef: providerSecretRef('acme', providerId, keyCommand) };
  await appendAndAuthorise({
    subject: `provider-${providerId}`, type: 'provider.key_saved', data: key,
    commandId: keyCommand,
  });
  const verification = { ...common, revision: 2, kind: 'reachability',
    attemptId: 'check', outcome: 'pass' };
  await appendAndAuthorise({
    subject: `provider-${providerId}`, type: 'provider.verification_recorded', data: verification,
  });
  const selection = { ...common, revision: 3, models: enabled };
  const trigger = await appendAndAuthorise({
    subject: `provider-${providerId}`, type: 'provider.models_selected', data: selection,
  });
  return { created, trigger };
}
async function initialise() {
  nats = await natsFixture();
  binding = await createStore(fga.apiUrl, 'acme');
  auth = memberAuthorisation(binding);
  for (const memberId of ['owner', 'admin']) {
    const role = memberId === 'owner' ? 'owner' : 'admin';
    const membership = { memberId, role, email: `${memberId}@example.test`,
      displayName: memberId, invitationId: 'invite' };
    await appendAndAuthorise({
      subject: `member-${memberId}`, type: 'member.joined', data: membership,
    });
  }
  for (const assistantId of ['one', 'two']) {
    const creation = { assistantId, ownerId: 'owner', kind: 'personal' };
    await appendAndAuthorise({
      subject: `assistant-${assistantId}`, type: 'assistant.created', data: creation,
    });
  }
  function memberId(_silo: string, _issuer: string, sub: string) {
    return Promise.resolve(sub);
  }
  const options = { silo: 'acme', binding, store: nats.store, db: pgDb(dbs.queue),
    feed: { memberId } };
  const serverOptions = { providers: options };
  app = buildServer(config, serverOptions);
  const runner = new ProjectionRunner(pgDb(dbs.queue), nats.reader,
    createLogger('binding-guards-setup', loggerOptions));
  await runner.initialise(providers);
  await runner.initialise(routines);
}
beforeEach(initialise, 30_000);
async function closeFixture() {
  vi.restoreAllMocks();
  await app?.close();
  await deleteStoreById(fga.apiUrl, binding.storeId);
  await nats?.close();
}
afterEach(closeFixture);
function request(method: 'GET' | 'POST', providerId: string, payload?: unknown,
  sub = 'owner', suffix = 'bindings') {
  const session = { sub, orgId: 'org-acme', roles: ['owner'], authTime: 1, exp: 2000000000 };
  const headers = { origin: 'https://app.example.test', 'content-type': 'application/json',
    cookie: `${config.cookieName}=${encodeSession(config, session)}` };
  let url = `/api/org/providers/${providerId}/${suffix}`;
  if (suffix === 'configuration') {
    url = '/api/org/providers';
  }
  const options = { method, url, headers,
    ...(payload === undefined ? {} : { payload: JSON.stringify(payload) }) };
  return app.inject(options);
}
async function input(overrides: Record<string, unknown> = {}) {
  return { commandId: `select-${++counter}`,
    expectedProviderSequence: await nats.store.head('provider-*'), expectedRevision: 3,
    kind: 'assistant', dependantId: 'one', task: 'chat_turn', expectedBindingSequence: 0,
    action: 'select', model: 'gpt-6.1-sol', ...overrides };
}
async function storedBindings(providerId: string) {
  const rows = [];
  for await (const row of nats.store.readStream(`provider-${providerId}`)) {
    if (row.event.type === 'provider.model_binding_set') {
      rows.push(row);
    }
  }
  return rows;
}
async function refused(providerId: string, command: unknown, code = 403, actor = 'owner') {
  const before = await nats.store.head();
  const response = await request('POST', providerId, command, actor);
  expect(response.statusCode).toBe(code);
  expect(await nats.store.head()).toBe(before);
  return response;
}

async function concurrentRetries(changed: boolean) {
  await connection('primary');
  const first = await input();
  const second = { ...first, dependantId: changed ? 'two' : 'one' };
  const appendOriginal = nats.store.append.bind(nats.store);
  let arrivals = 0;
  const barrier = Promise.withResolvers<void>();
  async function waitForBoth(command: AppendCommand) {
    arrivals++;
    if (arrivals === 2) {
      barrier.resolve();
    }
    await barrier.promise;
    return appendOriginal(command);
  }
  const spy = vi.spyOn(nats.store, 'append');
  spy.mockImplementation(waitForBoth);
  const pending = [request('POST', 'primary', first), request('POST', 'primary', second)];
  const responses = await Promise.all(pending);
  spy.mockRestore();
  function status(response: (typeof responses)[number]) {
    return response.statusCode;
  }
  const statuses = responses.map(status);
  statuses.sort();
  expect(statuses).toEqual(changed ? [200, 409] : [200, 200]);
  const saved = await storedBindings('primary');
  expect(saved).toHaveLength(1);
  const row = saved[0]!;
  for (const response of responses) {
    if (response.statusCode === 200) {
      const receipt = { changeId: row.event.id, sequence: row.sequence };
      expect(response.json()).toMatchObject(receipt);
    }
  }
  if (!changed) {
    expect(responses[0]?.json()).toEqual(responses[1]?.json());
  }
}
async function identicalRetries() {
  await concurrentRetries(false);
}
async function changedRetries() {
  await concurrentRetries(true);
}
it('returns the saved event for concurrent identical retries behind an append barrier', identicalRetries);
it('refuses changed dependants using the same command id behind an append barrier', changedRetries);
async function mixedOperations(configurationFirst: boolean) {
  await connection('primary');
  const bindingCommand = await input();
  const configurationCommand = { action: 'models', providerId: 'primary',
    commandId: bindingCommand.commandId, expectedRevision: 3, models: ['gpt-6-luna'] };
  const appendOriginal = nats.store.append.bind(nats.store);
  const bothReady = Promise.withResolvers<void>();
  const firstSaved = Promise.withResolvers<void>();
  let arrivals = 0;
  async function saveInOrder(command: AppendCommand) {
    arrivals++;
    if (arrivals === 2) {
      bothReady.resolve();
    }
    await bothReady.promise;
    const parsed = parseEventByType(command.event);
    if (!parsed.success) {
      throw new Error('Invalid test append');
    }
    const isConfiguration = parsed.event.type === 'provider.models_selected';
    if (isConfiguration !== configurationFirst) {
      await firstSaved.promise;
      return appendOriginal(command);
    }
    const result = await appendOriginal(command);
    firstSaved.resolve();
    return result;
  }
  const spy = vi.spyOn(nats.store, 'append');
  spy.mockImplementation(saveInOrder);
  const pending = [request('POST', 'primary', bindingCommand),
    request('POST', 'primary', configurationCommand, 'owner', 'configuration')];
  const responses = await Promise.all(pending);
  spy.mockRestore();
  const expectedStatuses = configurationFirst ? [409, 200] : [200, 409];
  expect(arrivals).toBe(2);
  expect(responses[0]!.statusCode).toBe(expectedStatuses[0]);
  expect(responses[1]!.statusCode).toBe(expectedStatuses[1]);
  const current = await providerHistory(nats.store, 'acme', 'primary');
  function matchesCommand(row: (typeof current.rows)[number]) {
    return row.event.commandId === bindingCommand.commandId;
  }
  const saved = current.rows.filter(matchesCommand);
  expect(saved).toHaveLength(1);
  const row = saved[0]!;
  const receipt = { changeId: row.event.id, sequence: row.sequence,
    operation: row.event.type };
  const successfulResponse = configurationFirst ? responses[1]! : responses[0]!;
  expect(successfulResponse.json()).toMatchObject(receipt);
  const suffix = `changes/${bindingCommand.commandId}`;
  const status = await request('GET', 'primary', undefined, 'owner', suffix);
  expect(status.statusCode).toBe(200);
  expect(status.json()).toMatchObject(receipt);
  if (configurationFirst) {
    expect(current.state).toMatchObject({ revision: 4, enabledModels: ['gpt-6-luna'] });
    expect(await storedBindings('primary')).toHaveLength(0);
  } else {
    expect(current.state).toMatchObject({ revision: 3, enabledModels: ['gpt-6.1-sol'] });
    expect(await storedBindings('primary')).toHaveLength(1);
  }
  expect((await request('POST', 'primary', bindingCommand)).statusCode)
    .toBe(expectedStatuses[0]);
  expect((await request('POST', 'primary', configurationCommand, 'owner', 'configuration'))
    .statusCode).toBe(expectedStatuses[1]);
  expect(await nats.store.head('provider-primary')).toBe(row.sequence);
}
it.each([false, true])('recovers the real saved operation when configuration saves first: %s',
  mixedOperations);

async function actorReuse() {
  await connection('primary');
  const command = await input();
  const saved = await request('POST', 'primary', command);
  expect(saved.statusCode).toBe(200);
  const before = await nats.store.head();
  const overrides = { commandId: command.commandId,
    expectedBindingSequence: saved.json<{ sequence: number }>().sequence };
  const reused = await input(overrides);
  expect((await request('POST', 'primary', reused, 'admin')).statusCode).toBe(409);
  expect(await nats.store.head()).toBe(before);
  const status = await request('GET', 'primary', undefined, 'admin', `changes/${command.commandId}`);
  expect(status.statusCode).toBe(200);
  expect(status.json()).toMatchObject(saved.json());
}
it('refuses another administrator reusing a saved command id', actorReuse);
async function internalIdentity() {
  const { trigger } = await connection('primary', undefined, undefined, 'initial-default');
  const handler = providerDefaultHandler(nats.store, binding);
  await handler.handle(trigger, pgDb(dbs.queue));
  const saved = await storedBindings('primary');
  expect(saved).toHaveLength(1);
  const reservedId = saved[0]!.event.commandId;
  const overrides = { commandId: reservedId };
  const command = await input(overrides);
  await refused('primary', command, 400);
  const before = await nats.store.head();
  await handler.handle(trigger, pgDb(dbs.queue));
  expect(await nats.store.head()).toBe(before);
}
it('records an automatic default after a human used initial-default and reserves its id', internalIdentity);
async function explicitInitialDefault() {
  await connection('first', ['gpt-6-luna']);
  const { trigger } = await connection('second');
  await providerDefaultHandler(nats.store, binding).handle(trigger, pgDb(dbs.queue));
  expect(await storedBindings('first')).toHaveLength(0);
  expect(await storedBindings('second')).toHaveLength(0);
  await answerChatModel('second');
  const overrides = { kind: 'silo_default', dependantId: 'acme' };
  const command = await input(overrides);
  expect((await request('POST', 'second', command)).statusCode).toBe(200);
  const before = await nats.store.head();
  await providerDefaultHandler(nats.store, binding).handle(trigger, pgDb(dbs.queue));
  expect(await nats.store.head()).toBe(before);
}
it('allows an explicit initial default on a later verified provider with the enabled chat model',
  explicitInitialDefault);

async function answerChatModel(providerId: string) {
  const verification = chatVerification(providerId);
  return appendAndAuthorise(verification);
}

function defaultCommand(overrides: Record<string, unknown> = {}) {
  return chatDefaultCommand(nats.store, `chat-default-${++counter}`, overrides);
}

async function refusesUnansweredDefault(action: string) {
  await connection('ready-except-answer');
  const identity = { kind: 'silo_default', dependantId: 'acme', task: 'chat_turn' };
  const selection = { action, ...identity };
  const overrides = action === 'select' ? selection : undefined;
  const command = await defaultCommand(overrides);
  const refusal = await refused('ready-except-answer', command);
  expect(refusal.json()).toMatchObject({ reason: 'connection_not_ready' });
  await answerChatModel('ready-except-answer');
  const ready = await defaultCommand(overrides);
  const saved = await request('POST', 'ready-except-answer', ready);
  expect(saved.statusCode).toBe(200);
}
it.each(['select', 'select_chat_default'])('requires a model answer for a human %s',
  refusesUnansweredDefault);

async function ignoresSourceForLocalChoice() {
  await connection('primary');
  await answerChatModel('primary');
  const firstInput = { expectedSourceRevision: 45 };
  const first = await defaultCommand(firstInput);
  const firstResponse = await request('POST', 'primary', first);
  expect(firstResponse.statusCode).toBe(200);
  const firstReceipt = firstResponse.json<{ sequence: number }>();
  const nextInput = { ...firstInput, expectedBindingSequence: firstReceipt.sequence };
  const next = await defaultCommand(nextInput);
  const nextResponse = await request('POST', 'primary', next);
  expect(nextResponse.statusCode).toBe(200);
  const retry = await request('POST', 'primary', first);
  expect(retry.statusCode).toBe(200);
  expect(retry.json()).toEqual(firstReceipt);
  const saved = await storedBindings('primary');
  expect(saved).toHaveLength(2);
  for (const row of saved) {
    expect(row.event.data).not.toHaveProperty('sourceRevision');
  }
}
it('omits an irrelevant source revision from first and same-connection choices',
  ignoresSourceForLocalChoice);

async function createsFirstChatDefault(actor: string) {
  await connection('first', []);
  const { trigger } = await connection('second');
  await answerChatModel('second');
  const handler = providerDefaultHandler(nats.store, binding);
  await handler.handle(trigger, pgDb(dbs.queue));
  expect(await storedBindings('first')).toHaveLength(0);
  expect(await storedBindings('second')).toHaveLength(0);

  const command = await defaultCommand();
  const saved = await request('POST', 'second', command, actor);
  expect(saved.statusCode).toBe(200);
  const repeated = await request('POST', 'second', command, actor);
  expect(repeated.statusCode).toBe(200);
  const receipt = saved.json<{ sequence: number }>();
  expect(repeated.json()).toEqual(receipt);
  const bindingSequence = receipt.sequence;
  const read = await request('GET', 'first', undefined, actor);
  const chatDefault = { position: bindingSequence, sourceRevision: 3 };
  const dependencies = { rows: [], chatDefault };
  expect(read.json()).toMatchObject(dependencies);
  const models = { providerId: 'first', revision: 4, changedBy: 'owner', models: [chatModel] };
  const enableFirst = { subject: 'provider-first', type: 'provider.models_selected', data: models };
  const enabled = await appendAndAuthorise(enableFirst);
  const position = await nats.store.head();
  await handler.handle(enabled, pgDb(dbs.queue));
  await handler.handle(trigger, pgDb(dbs.queue));
  expect(await storedBindings('first')).toHaveLength(0);
  expect(await nats.store.head()).toBe(position);
  const savedBindings = await storedBindings('second');
  expect(savedBindings).toHaveLength(1);
  expect(savedBindings[0]?.event.data).toMatchObject({ providerId: 'second',
    kind: 'silo_default', dependantId: 'acme', changedBy: actor, previousBindingSequence: 0 });
}
it.each(['owner', 'admin'])('lets the %s choose the second connection as the first chat default',
  createsFirstChatDefault);

async function refusesDisabledChatModel() {
  await connection('primary', ['gpt-6-luna']);
  await answerChatModel('primary');
  const command = await defaultCommand();
  const response = await refused('primary', command);
  expect(response.json()).toMatchObject({ reason: 'model_not_enabled' });
}
it('refuses an answered chat model when another model is enabled', refusesDisabledChatModel);

async function competingFirstChoices() {
  for (const providerId of ['first', 'second']) {
    await connection(providerId);
    await answerChatModel(providerId);
  }
  const first = await defaultCommand();
  const second = await defaultCommand();
  const appendOriginal = nats.store.append.bind(nats.store);
  const bothReady = Promise.withResolvers<void>();
  let arrivals = 0;
  async function waitForBoth(command: AppendCommand) {
    arrivals++;
    if (arrivals === 2) {
      bothReady.resolve();
    }
    await bothReady.promise;
    return appendOriginal(command);
  }
  const spy = vi.spyOn(nats.store, 'append');
  spy.mockImplementation(waitForBoth);
  const requests = [request('POST', 'first', first), request('POST', 'second', second)];
  const responses = await Promise.all(requests);
  spy.mockRestore();
  const statuses = responses.map(statusCode);
  statuses.sort();
  expect(statuses).toEqual([200, 409]);
  const firstHistory = await storedBindings('first');
  const secondHistory = await storedBindings('second');
  expect([...firstHistory, ...secondHistory]).toHaveLength(1);
}
function statusCode(response: Awaited<ReturnType<typeof request>>) {
  return response.statusCode;
}
it('saves just one default when two ready connections compete for the first choice',
  competingFirstChoices);

async function movesAutomaticChatDefault() {
  const { trigger } = await connection('first');
  const handler = providerDefaultHandler(nats.store, binding);
  await handler.handle(trigger, pgDb(dbs.queue));
  const bindings = await storedBindings('first');
  const first = bindings[0];
  if (!first) {
    throw new Error('Expected the seeded default');
  }
  await connection('second');
  await answerChatModel('second');

  const source = { expectedSourceRevision: 3 };
  const stale = await defaultCommand(source);
  await refused('second', stale, 409);
  const overrides = { expectedBindingSequence: first.sequence, ...source };
  const command = await defaultCommand(overrides);
  const wrongRevision = { ...command, expectedSourceRevision: 2 };
  await refused('second', wrongRevision, 409);
  const saved = await request('POST', 'second', command);
  expect(saved.statusCode).toBe(200);
  const receipt = saved.json<{ sequence: number }>();
  const position = receipt.sequence;
  const read = await request('GET', 'second');
  const row = { kind: 'silo_default', providerId: 'second',
    previousBindingSequence: first.sequence, sourceRevision: 3 };
  const dependencies = { chatDefault: { position }, rows: [row] };
  expect(read.json()).toMatchObject(dependencies);
}
it('moves an already seeded default only with the current binding and source revision',
  movesAutomaticChatDefault);

function objectId(type: string, ...ids: string[]) {
  const identity = JSON.stringify(['acme', ...ids]);
  const bytes = Buffer.from(identity);
  const encoded = bytes.toString('base64url');
  return `${type}:${encoded}`;
}
async function changeTuple(operation: 'deletes' | 'writes', user: string,
  relation: string, object: string) {
  const tuple = { user, relation, object };
  const body = { [operation]: { tuple_keys: [tuple] } };
  const options = { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body) };
  const response = await fetch(`${binding.apiUrl}/stores/${binding.storeId}/write`, options);
  expect(response.status).toBe(200);
}

function removeTuple(user: string, relation: string, object: string) {
  return changeTuple('deletes', user, relation, object);
}
async function removeManage(providerId: string) {
  const silo = objectId('silo');
  await removeTuple(silo, 'silo', objectId('provider', providerId));
  expect((await auth.provider('owner', providerId, 'manage')).allowed).toBe(false);
  expect((await auth.check('owner', 'admin')).allowed).toBe(true);
}
async function sourceGuard(receipt: boolean) {
  const source = await connection('source');
  await connection('target');
  const saved = await request('POST', 'source', await input());
  expect(saved.statusCode).toBe(200);
  if (receipt) {
    const silo = objectId('silo');
    await removeTuple(silo, 'applied', objectId('projection_event', source.created.id));
    expect(await auth.applied(source.created.id)).toBe(false);
    expect((await auth.provider('owner', 'source', 'manage')).allowed).toBe(true);
  } else {
    await removeManage('source');
    expect(await auth.applied(source.created.id)).toBe(true);
  }
  expect((await auth.provider('owner', 'target', 'manage')).allowed).toBe(true);
  const overrides = { expectedSourceRevision: 3,
    expectedBindingSequence: saved.json<{ sequence: number }>().sequence };
  const move = await input(overrides);
  await refused('target', move);
}
async function sourceManage() {
  await sourceGuard(false);
}
async function sourceReceipt() {
  await sourceGuard(true);
}
it('checks source management separately from target management on a move', sourceManage);
it('checks the source creation receipt even when source management allows a move', sourceReceipt);
async function targetManage() {
  const target = await connection('target');
  await removeManage('target');
  expect(await auth.applied(target.created.id)).toBe(true);
  await refused('target', await input());
}
it('checks target management even when its creation receipt is applied', targetManage);

async function defaultPermissionFault(fault: string) {
  const source = await connection('source');
  const target = await connection('target');
  await answerChatModel('source');
  await answerChatModel('target');
  const initial = await defaultCommand();
  const saved = await request('POST', 'source', initial);
  expect(saved.statusCode).toBe(200);
  const receipt = saved.json<{ sequence: number }>();
  const subjects = fault.startsWith('source') ? source : target;
  const providerId = fault.startsWith('source') ? 'source' : 'target';
  if (fault.endsWith('manage')) {
    await removeManage(providerId);
    expect(await auth.applied(subjects.created.id)).toBe(true);
  } else {
    const silo = objectId('silo');
    const creation = objectId('projection_event', subjects.created.id);
    await removeTuple(silo, 'applied', creation);
    expect(await auth.applied(subjects.created.id)).toBe(false);
    const access = await auth.provider('owner', providerId, 'manage');
    expect(access.allowed).toBe(true);
  }
  const positions = { expectedSourceRevision: 3, expectedBindingSequence: receipt.sequence };
  const move = await defaultCommand(positions);
  const response = await refused('target', move);
  expect(response.json()).toMatchObject({ reason: 'permission_denied' });
}
it.each(['source manage', 'source receipt', 'target manage', 'target receipt'])(
  'refuses a chat default move with only the %s missing', defaultPermissionFault);

async function ownerRoleChange(next: 'member' | 'admin') {
  const role = { memberId: 'owner', previousRole: 'owner', newRole: next, changedBy: 'admin' };
  const change = { subject: 'member-owner', type: 'member.role_changed', data: role, apply: false };
  const recorded = await appendAndAuthorise(change);
  const manage = await auth.provider('owner', 'primary', 'manage');
  expect(manage.allowed).toBe(true);
  return recorded;
}

async function refusesLostAdminRole() {
  await connection('primary');
  await answerChatModel('primary');
  const recorded = await ownerRoleChange('member');
  const silo = objectId('silo');
  const receipt = objectId('projection_event', recorded.id);
  // Keep the other access checks satisfied to isolate the role recorded in the event log.
  await changeTuple('writes', silo, 'applied', receipt);
  expect(await auth.applied(recorded.id)).toBe(true);
  const command = await defaultCommand();
  const refusal = await refused('primary', command);
  expect(refusal.json()).toMatchObject({ reason: 'permission_denied' });
}
it('refuses the chat default after role loss while IAM still grants provider management',
  refusesLostAdminRole);

async function refusesAuthorityStillApplying() {
  await connection('primary');
  await answerChatModel('primary');
  await ownerRoleChange('admin');
  const command = await defaultCommand();
  const refusal = await refused('primary', command, 425);
  expect(refusal.json()).toEqual({ status: 'access_applying' });
}
it('refuses a chat default before saving when membership is still applying',
  refusesAuthorityStillApplying);

async function refusesDefaultPosition(field: string) {
  await connection('primary');
  await answerChatModel('primary');
  const command = await defaultCommand();
  const stale = { ...command, [field]: 2 };
  await refused('primary', stale, 409);
  const saved = await request('POST', 'primary', command);
  expect(saved.statusCode).toBe(200);
}
it.each(['expectedProviderSequence', 'expectedRevision'])(
  'refuses the chat default with only %s stale', refusesDefaultPosition);

async function refusesIdentityField(field: string, value: string) {
  await connection('primary');
  await answerChatModel('primary');
  const command = await defaultCommand();
  const supplied = { ...command, [field]: value };
  await refused('primary', supplied, 400);
  const saved = await request('POST', 'primary', command);
  expect(saved.statusCode).toBe(200);
}
const suppliedIdentities = [['silo', 'acme'], ['dependantId', 'acme'], ['task', 'chat_turn']];
it.each(suppliedIdentities)('refuses an explicit %s in a chat default command', refusesIdentityField);

async function refusesFailedCurrentReachability() {
  await connection('primary');
  await answerChatModel('primary');
  const latest = chatVerification('primary', { kind: 'reachability', outcome: 'fail' });
  await appendAndAuthorise(latest);
  const command = await defaultCommand();
  const refusal = await refused('primary', command);
  expect(refusal.json()).toMatchObject({ reason: 'connection_not_ready' });
}
it('refuses a chat default after a reachability failure even with an earlier reachability pass',
  refusesFailedCurrentReachability);

async function refusesLatestModelResult(outcome: 'fail' | 'pending') {
  await connection('primary');
  await answerChatModel('primary');
  const latest = chatVerification('primary', { outcome });
  await appendAndAuthorise(latest);
  const command = await defaultCommand();
  const refusal = await refused('primary', command);
  expect(refusal.json()).toMatchObject({ reason: 'connection_not_ready' });
}
it.each(['fail', 'pending'] as const)('refuses a newer %s model test even after a passing answer',
  refusesLatestModelResult);

async function refusesRetiredDefault() {
  await connection('primary');
  await answerChatModel('primary');
  const expectedProviderSequence = await nats.store.head('provider-*');
  const data = { providerId: 'primary', revision: 3, changedBy: 'owner',
    expectedProviderSequence, choices: [] };
  const retirement = { subject: 'provider-primary', type: 'provider.retired', data };
  await appendAndAuthorise(retirement);
  const command = await defaultCommand();
  const refusal = await refused('primary', command);
  expect(refusal.json()).toMatchObject({ reason: 'connection_not_ready' });
}
it('refuses a retired chat connection with earlier passing checks', refusesRetiredDefault);

async function refusesInvalidDefaultKey() {
  await connection('primary');
  const commandId = 'foreign-key';
  const data = { providerId: 'primary', changedBy: 'owner', revision: 4,
    secretRef: providerSecretRef('foreign', 'primary', commandId) };
  const key = { subject: 'provider-primary', type: 'provider.key_saved', data, commandId };
  await appendAndAuthorise(key);
  const reachability = chatVerification('primary', { revision: 4, kind: 'reachability' });
  await appendAndAuthorise(reachability);
  const answer = chatVerification('primary', { revision: 4 });
  await appendAndAuthorise(answer);
  const command = await defaultCommand({ expectedRevision: 4 });
  const refusal = await refused('primary', command);
  expect(refusal.json()).toMatchObject({ reason: 'connection_not_ready' });
}
it('refuses a tested chat default using a key reference from another silo',
  refusesInvalidDefaultKey);

async function refusesUnsupportedDefaultModel(model: string) {
  await connection('primary', [model]);
  const answer = chatVerification('primary', { model });
  await appendAndAuthorise(answer);
  const command = await defaultCommand({ model });
  const refusal = await refused('primary', command);
  expect(refusal.json()).toMatchObject({ reason: 'model_not_enabled' });
}
it.each(['made-up', 'gpt-5-nano'])('refuses enabled but unsupported chat model %s',
  refusesUnsupportedDefaultModel);

async function refusesUnsupportedDefaultProvider() {
  await connection('primary', [chatModel], 'anthropic');
  await answerChatModel('primary');
  const command = await defaultCommand();
  const refusal = await refused('primary', command);
  expect(refusal.json()).toMatchObject({ reason: 'connection_not_ready' });
}
it('refuses a tested provider kind that cannot serve member chats',
  refusesUnsupportedDefaultProvider);

async function refusesChangedDefaultRetry(field: string) {
  await connection('primary', [chatModel, 'gpt-6-luna']);
  await answerChatModel('primary');
  const command = await defaultCommand();
  const saved = await request('POST', 'primary', command);
  expect(saved.statusCode).toBe(200);
  if (field === 'actor') {
    await refused('primary', command, 409, 'admin');
  } else {
    const changed = { ...command, model: 'gpt-6-luna' };
    await refused('primary', changed, 409);
  }
  const repeated = await request('POST', 'primary', command);
  expect(repeated.statusCode).toBe(200);
  expect(repeated.json()).toEqual(saved.json());
}
it.each(['actor', 'model'])('refuses a chat default retry with only the %s changed',
  refusesChangedDefaultRetry);

async function wrongKey(commandMismatch: boolean) {
  await connection('primary');
  const commandId = 'replacement-key';
  let referenceCommand = commandId;
  let silo = 'foreign';
  if (commandMismatch) {
    referenceCommand = 'older-key';
    silo = 'acme';
  }
  const common = { providerId: 'primary', changedBy: 'owner', revision: 4 };
  const key = { ...common, secretRef: providerSecretRef(silo, 'primary', referenceCommand) };
  await appendAndAuthorise({
    subject: 'provider-primary', type: 'provider.key_saved', data: key, commandId,
  });
  const verification = { ...common, kind: 'reachability', attemptId: 'new-check', outcome: 'pass' };
  await appendAndAuthorise({
    subject: 'provider-primary', type: 'provider.verification_recorded', data: verification,
  });
  const overrides = { expectedRevision: 4 };
  await refused('primary', await input(overrides));
}
async function foreignKey() {
  await wrongKey(false);
}
async function oldKeyCommand() {
  await wrongKey(true);
}
it('refuses a key reference belonging to another silo with current verification', foreignKey);
it('refuses a key reference that disagrees with the last key command', oldKeyCommand);
async function unsupportedModel(model: string) {
  await connection('primary', [model]);
  const overrides = { model };
  await refused('primary', await input(overrides));
}
it.each(['made-up', 'gpt-5-nano'])('refuses enabled unknown or retired registry model %s',
  unsupportedModel);
async function providerKind() {
  await connection('primary', undefined, 'anthropic');
  await refused('primary', await input());
}
it('refuses an unsupported provider kind with an enabled registry model', providerKind);
async function wrongPauseProvider() {
  await connection('source');
  await connection('target');
  const saved = await request('POST', 'source', await input());
  expect(saved.statusCode).toBe(200);
  const overrides = { action: 'pause', model: undefined, expectedSourceRevision: 3,
    expectedBindingSequence: saved.json<{ sequence: number }>().sequence };
  const command = await input(overrides);
  await refused('target', command, 409);
}
it('refuses a pause naming a different provider even with both revisions correct', wrongPauseProvider);

async function finalAuthority(expired: boolean, retry = false, chooseDefault = false) {
  await connection('primary');
  await answerChatModel('primary');
  const command = chooseDefault ? await defaultCommand() : await input();
  if (retry) {
    expect((await request('POST', 'primary', command)).statusCode).toBe(200);
  }
  const appendSpy = vi.spyOn(nats.store, 'append');
  const clock = vi.spyOn(performance, 'now');
  clock.mockReturnValue(100);
  const original = authorisation.memberAuthorisation;
  function interruptAfterManage(currentBinding: Binding) {
    const permissions = original(currentBinding);
    async function provider(memberId: string, providerId: string, relation: 'read' | 'manage') {
      const result = await permissions.provider(memberId, providerId, relation);
      if (expired) {
        clock.mockReturnValue(2200);
      } else {
        const removal = { memberId: 'owner', removedBy: 'admin' };
        await appendAndAuthorise({
          subject: 'member-owner', type: 'member.removed', data: removal, apply: false,
        });
      }
      return result;
    }
    return { ...permissions, provider };
  }
  const authoritySpy = vi.spyOn(authorisation, 'memberAuthorisation');
  authoritySpy.mockImplementation(interruptAfterManage);
  const before = await nats.store.head('provider-*');
  const response = await request('POST', 'primary', command);
  expect(response.statusCode).toBe(503);
  expect(await nats.store.head('provider-*')).toBe(before);
  expect(await storedBindings('primary')).toHaveLength(retry ? 1 : 0);
  function bindingAppend(call: [AppendCommand]) {
    const parsed = parseEventByType(call[0].event);
    return parsed.success && parsed.event.type === 'provider.model_binding_set';
  }
  const attemptedBindings = appendSpy.mock.calls.filter(bindingAppend);
  expect(attemptedBindings).toHaveLength(0);
}
async function finalExpiry() {
  await finalAuthority(true);
}
async function finalRevocation() {
  await finalAuthority(false);
}
it('rechecks authority expiry after provider permission and before append', finalExpiry);
it('rechecks authority after revocation following provider permission', finalRevocation);
async function retryAuthority(expired: boolean) {
  await finalAuthority(expired, true);
}
it.each([false, true])('rechecks authority on an identical retry when expired: %s', retryAuthority);

async function rechecksDefaultAuthority(expired: boolean, retry: boolean) {
  await finalAuthority(expired, retry, true);
}
const authorityCases = [[true, false], [false, false], [true, true], [false, true]] as const;
it.each(authorityCases)('rechecks chat default authority (expired: %s, retry: %s)',
  rechecksDefaultAuthority);

async function failedAppend(status: 'unavailable' | 'rejected') {
  await connection('primary');
  const command = await input();
  const before = await nats.store.head();
  const result: AppendResult = status === 'unavailable'
    ? { status: 'unavailable', cause: new Error('Test append unavailable') }
    : { status: 'rejected', reason: 'invalid_event' };
  const spy = vi.spyOn(nats.store, 'append');
  spy.mockResolvedValue(result);
  expect((await request('POST', 'primary', command)).statusCode).toBe(503);
  expect(await nats.store.head()).toBe(before);
  expect(await storedBindings('primary')).toHaveLength(0);
}
it.each(['unavailable', 'rejected'] as const)('refuses a binding append that is %s', failedAppend);

type SavedFault = 'missing' | 'silo' | 'subject' | 'command id' |
  'principal kind' | 'principal id' | 'event type';
function changeSavedEnvelope(record: EventEnvelope, fault: SavedFault): EventEnvelope {
  switch (fault) {
    case 'silo':
      return { ...record, silo: 'foreign' };
    case 'subject':
      return { ...record, subject: 'provider-foreign' };
    case 'command id':
      return { ...record, commandId: 'foreign' };
    case 'principal kind':
      return { ...record, principal: { kind: 'agent', id: 'owner' } };
    case 'principal id':
      return { ...record, principal: { kind: 'human', id: 'admin' } };
    case 'event type':
      return { ...record, type: 'provider.models_selected' };
    case 'missing':
      return record;
  }
}
async function savedEnvelope(fault: SavedFault) {
  await connection('primary');
  const command = await input();
  const readOriginal = nats.store.readStream.bind(nats.store);
  async function* incorrectSavedEvent(subject: string, from?: number, deadline?: number) {
    for await (const row of readOriginal(subject, from, deadline)) {
      if (subject === 'provider-primary' && from === row.sequence &&
        row.event.type === 'provider.model_binding_set') {
        if (fault !== 'missing') {
          const changed = { ...row, event: changeSavedEnvelope(row.event, fault) };
          yield changed;
        }
        return;
      }
      yield row;
    }
  }
  const spy = vi.spyOn(nats.store, 'readStream');
  spy.mockImplementation(incorrectSavedEvent);
  const response = await request('POST', 'primary', command);
  expect(response.statusCode).toBe(fault === 'missing' ? 503 : 409);
  spy.mockRestore();
  expect(await storedBindings('primary')).toHaveLength(1);
  const status = await request('GET', 'primary', undefined, 'owner', `changes/${command.commandId}`);
  expect(status.statusCode).toBe(200);
}
it.each(['missing', 'silo', 'subject', 'command id', 'principal kind', 'principal id',
  'event type'] as const)('refuses a binding receipt with an incorrect saved %s', savedEnvelope);

async function historyOrder() {
  await connection('primary');
  const command = await input();
  const readOriginal = nats.store.readStream.bind(nats.store);
  const headOriginal = nats.store.head.bind(nats.store);
  const clock = vi.spyOn(performance, 'now');
  clock.mockReturnValue(100);
  let authorityStarted = false;
  async function head(subject?: string, deadline?: number) {
    if (subject === undefined) {
      authorityStarted = true;
    }
    return headOriginal(subject, deadline);
  }
  async function* slowHistory(subject: string, from?: number, deadline?: number) {
    if (subject === 'provider-*' || subject === 'assistant-one') {
      expect(authorityStarted).toBe(false);
      clock.mockReturnValue(performance.now() + 2500);
    }
    yield* readOriginal(subject, from, deadline);
  }
  const headSpy = vi.spyOn(nats.store, 'head');
  headSpy.mockImplementation(head);
  const readSpy = vi.spyOn(nats.store, 'readStream');
  readSpy.mockImplementation(slowHistory);
  expect((await request('POST', 'primary', command)).statusCode).toBe(200);
}
it('finishes slow provider and assistant histories before starting the access deadline', historyOrder);

async function reactionSilo() {
  const { trigger } = await connection('primary');
  const foreign = { ...trigger, silo: 'foreign' };
  const before = await nats.store.head();
  await expect(providerDefaultHandler(nats.store, binding).handle(foreign, pgDb(dbs.queue)))
    .rejects.toThrow();
  expect(await nats.store.head()).toBe(before);
}
it('refuses a default reaction triggered by another silo', reactionSilo);
async function delayedSelectionHistory() {
  const { trigger } = await connection('primary');
  const originalRead = nats.store.readStream.bind(nats.store);
  async function* withoutSelectedModel(subject: string, from?: number, deadline?: number) {
    for await (const row of originalRead(subject, from, deadline)) {
      if (subject === 'provider-*' && row.event.id === trigger.id) {
        continue;
      }
      yield row;
    }
  }
  const readSpy = vi.spyOn(nats.store, 'readStream');
  readSpy.mockImplementation(withoutSelectedModel);
  const handler = providerDefaultHandler(nats.store, binding);
  await expect(handler.handle(trigger, pgDb(dbs.queue))).rejects.toThrow();
  readSpy.mockRestore();
  expect(await storedBindings('primary')).toHaveLength(0);
  await handler.handle(trigger, pgDb(dbs.queue));
  expect(await storedBindings('primary')).toHaveLength(1);
}
it('retries a fresh default when selected models are missing from the first read',
  delayedSelectionHistory);
async function reactionEnabled() {
  const { trigger } = await connection('first', ['gpt-6-luna']);
  const handler = providerDefaultHandler(nats.store, binding);
  const before = await nats.store.head();
  await handler.handle(trigger, pgDb(dbs.queue));
  expect(await nats.store.head()).toBe(before);
  const selection = { providerId: 'first', changedBy: 'owner', revision: 4,
    models: ['gpt-6.1-sol'] };
  const enabled = await appendAndAuthorise({
    subject: 'provider-first', type: 'provider.models_selected', data: selection,
  });
  await handler.handle(enabled, pgDb(dbs.queue));
  expect(await storedBindings('first')).toHaveLength(1);
}
it('waits for the first verified provider to enable the chat model', reactionEnabled);
async function pausedReplay() {
  const { trigger } = await connection('primary');
  await answerChatModel('primary');
  const selectedOverrides = { kind: 'silo_default', dependantId: 'acme' };
  const selected = await input(selectedOverrides);
  const saved = await request('POST', 'primary', selected);
  expect(saved.statusCode).toBe(200);
  const pauseOverrides = { kind: 'silo_default', dependantId: 'acme', action: 'pause',
    model: undefined, expectedBindingSequence: saved.json<{ sequence: number }>().sequence };
  const pause = await input(pauseOverrides);
  expect((await request('POST', 'primary', pause)).statusCode).toBe(200);
  const before = await nats.store.head();
  await providerDefaultHandler(nats.store, binding).handle(trigger, pgDb(dbs.queue));
  expect(await nats.store.head()).toBe(before);
  const runner = new ProjectionRunner(pgDb(dbs.queue), nats.reader,
    createLogger('binding-guards', loggerOptions));
  await runner.initialise(providers);
  await runner.run(providers);
  const original = await dbs.queue.query('SELECT * FROM model_bindings');
  expect(original.rows).toHaveLength(1);
  expect(original.rows[0]).toMatchObject({ state: { state: 'paused' } });
  const replayOptions = { verify: true };
  await rebuildProviderProjection(pgDb(dbs.queue), nats.reader,
    createLogger('binding-guards-replay', loggerOptions), replayOptions);
  expect((await dbs.queue.query('SELECT * FROM model_bindings')).rows).toEqual(original.rows);
  expect(await nats.store.head()).toBe(before);
}
it('preserves a paused default through reaction redelivery and provider rebuild', pausedReplay);
async function historyLag() {
  await connection('primary');
  const healthy = await request('GET', 'primary');
  expect(healthy.statusCode).toBe(200);
  expect(healthy.json()).toMatchObject({ routines: { status: 'absent', position: 0 } });
  const readOriginal = nats.store.readStream.bind(nats.store);
  async function* lag(subject: string, from?: number, deadline?: number) {
    if (subject !== 'assistant-*') {
      yield* readOriginal(subject, from, deadline);
    }
  }
  const readSpy = vi.spyOn(nats.store, 'readStream');
  readSpy.mockImplementation(lag);
  expect((await request('GET', 'primary')).statusCode).toBe(503);
}
it('refuses assistant history behind its checked position', historyLag);
async function historyChanges(subjectToChange: string) {
  await connection('primary');
  const healthy = await request('GET', 'primary');
  expect(healthy.statusCode).toBe(200);
  expect(healthy.json()).toMatchObject({ routines: { status: 'absent', position: 0 } });
  const readOriginal = nats.store.readStream.bind(nats.store);
  async function* change(subject: string, from?: number, deadline?: number) {
    yield* readOriginal(subject, from, deadline);
    if (subject === subjectToChange) {
      if (subject === 'assistant-*') {
        const creation = { assistantId: 'new', ownerId: 'owner', kind: 'personal' };
        await appendAndAuthorise({
          subject: 'assistant-new', type: 'assistant.created', data: creation,
        });
      } else {
        await connection('new');
      }
    }
  }
  const readSpy = vi.spyOn(nats.store, 'readStream');
  readSpy.mockImplementation(change);
  expect((await request('GET', 'primary')).statusCode).toBe(503);
}
it.each(['assistant-*', 'provider-*'])('refuses dependency history changing during %s reads',
  historyChanges);
async function lostStatusAuthority() {
  await connection('primary');
  const command = await input();
  expect((await request('POST', 'primary', command, 'admin')).statusCode).toBe(200);
  const suffix = `changes/${command.commandId}`;
  expect((await request('GET', 'primary', undefined, 'admin', suffix)).statusCode).toBe(200);
  const roleChange = { memberId: 'admin', previousRole: 'admin',
    newRole: 'member', changedBy: 'owner' };
  await appendAndAuthorise({
    subject: 'member-admin', type: 'member.role_changed', data: roleChange, apply: false,
  });
  expect((await request('GET', 'primary', undefined, 'admin', suffix)).statusCode).toBe(403);
}
it('checks current authority on binding status reads after an administrator loses their role',
  lostStatusAuthority);
async function foldRevision() {
  const { created } = await connection('primary');
  let state = applyProvider(undefined, created, 1);
  for await (const row of nats.store.readStream('provider-primary')) {
    if (row.event.id !== created.id) {
      state = applyProvider(state, row.event, row.sequence);
    }
  }
  const data = { providerId: 'primary', changedBy: 'owner', revision: 2, kind: 'assistant',
    dependantId: 'one', task: 'chat_turn', state: 'active', model: 'gpt-6.1-sol',
    expectedProviderSequence: state.position, previousBindingSequence: 0 };
  const record: EventEnvelope = { ...event('bad-revision', 'provider-primary',
    'provider.model_binding_set'), silo: 'acme', data };
  function applyOldRevision() {
    applyProvider(state, record, state.position + 1);
  }
  expect(applyOldRevision).toThrow('Invalid binding configuration revision');
  const valid = { ...record, data: { ...data, revision: 3 } };
  expect(applyProvider(state, valid, state.position + 1).revision).toBe(3);
}
it('requires binding events to keep the current provider configuration revision', foldRevision);
