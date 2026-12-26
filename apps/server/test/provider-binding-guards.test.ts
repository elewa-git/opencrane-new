/** @file Check provider permissions, competing updates and replay of saved model choices. */

import assert from 'node:assert/strict';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';

import { encodeSession } from '@opencrane/auth/session';
import { createStore, deleteStoreById, type Binding } from '@opencrane/authz/client';
import { memberAuthorisation } from '@opencrane/authz/members';
import * as authorisation from '@opencrane/authz/members';
import { databases, openfga } from '@opencrane/authz/testing';
import { appendEvent, event, natsFixture } from '@opencrane/event-store/testing';
import type { AppendCommand, AppendResult, StoredEvent } from '@opencrane/event-store/contract';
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
import { providerForbiddenSchema } from '@opencrane/protocol-models-providers/refusals';
import { testAuthConfig } from '@opencrane/auth/testing/fixtures';

import { buildServer } from '../src/server.ts';
import {
  chatDefaultCommand, chatModel, chatVerification,
} from './support/conversations/chat-default.ts';
import type {
  BindingSubmission, ProviderCommandEvent,
} from './models/providers/provider.types.ts';
import { readBindings, readProviderReceipt } from './support/models/provider-choices.ts';
import {
  AccessRole, AssistantKind, HttpMethod, SharedEvent,
} from './conversations/examples.ts';
import { AuditEvent, Principal } from './audit/choices.ts';
import { BindingExample, ProviderEvent, ProviderExample } from './models/providers/examples.ts';
import { IntegrationExample } from './tools/integrations/support/examples.ts';
import { readFailure } from './tools/integrations/support/access-replies.ts';

const fixtureTimeoutMs = 120_000;
const setupTimeoutMs = 30_000;
const configurationPath = 'configuration';
const selectModels = 'models';
const notEnabled = 'model_not_enabled';
const denied = 'permission_denied';
const stillApplying = 'access_applying';
const keyPending = 'pending';
const actorField = 'actor';
const modelField = 'model';
const olderKey = 'older-key';
const sourceId = 'source';
const targetId = 'target';
const addTuples = 'writes';
const removeTuples = 'deletes';
const manageAccess = 'manage';
const rejectedAppend = 'rejected';
const invalidEvent = 'invalid_event';
const primaryStream = 'provider-primary';
const firstAssistantStream = 'assistant-one';
const siloRelation = 'silo';
const agentPrincipal = 'agent';
const firstConnection = 'first';
const secondConnection = 'second';

type Method = typeof HttpMethod[keyof typeof HttpMethod];
type Configure = {
  commandId: string;
  providerId: string;
  expectedRevision: number;
  action: string;
  models: string[];
};
type Command = BindingSubmission | Awaited<ReturnType<typeof defaultCommand>> | Configure;

const configOptions = { expectedOrgId: IntegrationExample.Organisation };
const config = testAuthConfig(configOptions);
const loggerOptions = { level: 'silent' as const };
let nats: Awaited<ReturnType<typeof natsFixture>>;
let fga: Awaited<ReturnType<typeof openfga>>;
let dbs: Awaited<ReturnType<typeof databases>>;
let binding: Awaited<ReturnType<typeof createStore>>;
let auth: ReturnType<typeof memberAuthorisation>;
let app: ReturnType<typeof buildServer>;
let counter = 0;

/** Share one permission service and database cluster across independent cases. */
async function services()
{
  fga = await openfga();
  dbs = await databases();
}
beforeAll(services, fixtureTimeoutMs);

/** Release the database and permission service after the final case. */
async function closeServices()
{
  await dbs?.close();
  await fga?.close();
}
afterAll(closeServices);


/** Apply the saved change to permissions unless the case needs a stale reader. */
async function appendAndAuthorise(
  { subject, type, data, commandId = `guard-${++counter}`, apply = true }: ProviderCommandEvent,
)
{
  const { event: record } = await appendEvent(nats.store, {
    id: commandId, subject, type, commandId, silo: IntegrationExample.Silo, data,
    principal: { kind: Principal.Human, id: AccessRole.Owner },
  });
  if (apply && auth.handler.eventTypes.includes(type)) {
    await auth.handler.handle(record, pgDb(dbs.queue));
  }
  return record;
}

/** Prepare a provider and the models its administrator has enabled. */
async function connection(providerId: string, enabled: string[] = [chatModel],
  provider: string = ProviderExample.Service, createCommand?: string)
{
  const common = { providerId, changedBy: AccessRole.Owner };
  const creation = { ...common, revision: 1, provider, name: providerId };
  const created = await appendAndAuthorise({
    subject: `provider-${providerId}`, type: ProviderEvent.Created, data: creation,
    commandId: createCommand,
  });
  const keyCommand = `key-${++counter}`;
  const key = { ...common, revision: 2,
    secretRef: providerSecretRef(IntegrationExample.Silo, providerId, keyCommand) };
  await appendAndAuthorise({
    subject: `provider-${providerId}`, type: ProviderEvent.KeySaved, data: key,
    commandId: keyCommand,
  });
  const verification = { ...common, revision: 2, kind: ProviderExample.Reachability,
    attemptId: 'check', outcome: ProviderExample.Pass };
  await appendAndAuthorise({
    subject: `provider-${providerId}`, type: ProviderEvent.Verified, data: verification,
  });
  const selection = { ...common, revision: 3, models: enabled };
  const trigger = await appendAndAuthorise({
    subject: `provider-${providerId}`, type: ProviderEvent.ModelsSelected, data: selection,
  });
  return { created, trigger };
}

/** Start a signed settings service with separate event, permission and projection stores. */
async function initialise()
{
  nats = await natsFixture();
  binding = await createStore(fga.apiUrl, IntegrationExample.Silo);
  auth = memberAuthorisation(binding);
  for (const memberId of [AccessRole.Owner, AccessRole.Admin]) {
    const role = memberId;
    const membership = { memberId, role, email: `${memberId}@example.test`,
      displayName: memberId, invitationId: 'invite' };
    await appendAndAuthorise({
      subject: `member-${memberId}`, type: SharedEvent.MemberJoined, data: membership,
    });
  }
  for (const assistantId of [BindingExample.First, BindingExample.Second]) {
    const creation = { assistantId, ownerId: AccessRole.Owner, kind: AssistantKind.Personal };
    await appendAndAuthorise({
      subject: `assistant-${assistantId}`, type: SharedEvent.AssistantCreated, data: creation,
    });
  }

  /** Use the subject in the signed session as the member seeking permission. */
  function memberId(_silo: string, _issuer: string, sub: string)
  {
    return Promise.resolve(sub);
  }
  const options = { silo: IntegrationExample.Silo, binding, store: nats.store, db: pgDb(dbs.queue),
    feed: { memberId } };
  const serverOptions = { providers: options };
  app = buildServer(config, serverOptions);
  const runner = new ProjectionRunner(pgDb(dbs.queue), nats.reader,
    createLogger('binding-guards-setup', loggerOptions));
  await runner.initialise(providers);
  await runner.initialise(routines);
}
beforeEach(initialise, setupTimeoutMs);

/** Restore normal reads and discard the permissions and history for this case. */
async function closeFixture()
{
  vi.restoreAllMocks();
  await app?.close();
  await deleteStoreById(fga.apiUrl, binding.storeId);
  await nats?.close();
}
afterEach(closeFixture);

/** Use a signed session to send the command or read its saved result. */
function request(
  method: Method, providerId: string, payload?: Command,
  sub: string = AccessRole.Owner, suffix: string = BindingExample.Bindings,
)
{
  const session = { sub, orgId: IntegrationExample.Organisation, roles: [AccessRole.Owner],
    authTime: 1, exp: 2000000000 };
  const headers = { origin: IntegrationExample.Origin, 'content-type': 'application/json',
    cookie: `${config.cookieName}=${encodeSession(config, session)}` };
  let url = `/api/org/providers/${providerId}/${suffix}`;
  if (suffix === configurationPath) {
    url = '/api/org/providers';
  }
  const options = { method, url, headers,
    ...(payload === undefined ? {} : { payload: JSON.stringify(payload) }) };
  return app.inject(options);
}

/** Start from the reviewed provider position and change only the fields under test. */
async function input(overrides: Partial<BindingSubmission> = {}): Promise<BindingSubmission>
{
  return {
    commandId: `select-${++counter}`,
    expectedProviderSequence: await nats.store.head(ProviderExample.All),
    expectedRevision: 3,
    kind: BindingExample.Assistant,
    dependantId: BindingExample.First,
    task: BindingExample.Chat,
    expectedBindingSequence: 0,
    action: BindingExample.Select,
    model: chatModel,
    ...overrides,
  };
}

/** Collect only choices recorded for this provider. */
async function storedBindings(providerId: string)
{
  const rows: StoredEvent[] = [];
  for await (const row of nats.store.readStream(`provider-${providerId}`)) {
    if (row.event.type === ProviderEvent.BindingSet) {
      rows.push(row);
    }
  }
  return rows;
}

/** Verify the refusal code and that nothing was saved. */
async function refused(
  providerId: string, command: Command, code = 403, actor: string = AccessRole.Owner,
)
{
  const before = await nats.store.head();
  const response = await request(HttpMethod.Write, providerId, command, actor);
  assert.equal(response.statusCode, code);
  assert.equal(await nats.store.head(), before);
  return response;
}

/** Start matching commands together to check replay and conflicting identities. */
async function concurrentRetries(changed: boolean)
{
  await connection(ProviderExample.Primary);
  const first = await input();
  const second = { ...first, dependantId: changed ? BindingExample.Second : BindingExample.First };
  const appendOriginal = nats.store.append.bind(nats.store);
  let arrivals = 0;
  const barrier = Promise.withResolvers<void>();

  /** Hold the first append until both requests have passed their checks. */
  async function waitForBoth(command: AppendCommand)
  {
    arrivals++;
    if (arrivals === 2) {
      barrier.resolve();
    }
    await barrier.promise;
    return appendOriginal(command);
  }
  const spy = vi.spyOn(nats.store, 'append');
  spy.mockImplementation(waitForBoth);
  const pending = [request(HttpMethod.Write, ProviderExample.Primary, first), request(HttpMethod.Write,
    ProviderExample.Primary, second)];
  const responses = await Promise.all(pending);
  const [selectionReply, otherReply] = responses;
  assert.ok(selectionReply);
  assert.ok(otherReply);
  spy.mockRestore();

  /** Compare the HTTP outcomes independently of the order in which the calls finished. */
  function status(response: (typeof responses)[number])
  {
    return response.statusCode;
  }
  const statuses = responses.map(status);
  statuses.sort();
  const statusesCheck = expect(statuses);
  statusesCheck.toEqual(changed ? [200, 409] : [200, 200]);
  const saved = await storedBindings(ProviderExample.Primary);
  assert.equal(saved.length, 1);
  const row = saved[0];
  assert.ok(row);
  for (const response of responses) {
    if (response.statusCode === 200) {
      const receipt = { changeId: row.event.id, sequence: row.sequence };
      const jsonCheck = expect(readProviderReceipt(response));
      jsonCheck.toMatchObject(receipt);
    }
  }
  if (!changed) {
    assert.deepEqual(readProviderReceipt(selectionReply), readProviderReceipt(otherReply));
  }
}

/** Recover the same saved event for both callers. */
async function identicalRetries()
{
  await concurrentRetries(false);
}

/** Refuse a repeated command that identifies another assistant. */
async function changedRetries()
{
  await concurrentRetries(true);
}

it('returns the saved event for concurrent identical retries behind an append barrier', identicalRetries);
it('refuses changed dependants using the same command id behind an append barrier', changedRetries);

/** Distinguish model configuration from a binding that uses the same command ID. */
async function mixedOperations(configurationFirst: boolean)
{
  await connection(ProviderExample.Primary);
  const bindingCommand = await input();
  const configurationCommand = { action: selectModels, providerId: ProviderExample.Primary,
    commandId: bindingCommand.commandId, expectedRevision: 3, models: [BindingExample.Alternative] };
  const appendOriginal = nats.store.append.bind(nats.store);
  const bothReady = Promise.withResolvers<void>();
  const firstSaved = Promise.withResolvers<void>();
  let arrivals = 0;

  /** Allow the selected operation to commit before releasing the competing append. */
  async function saveInOrder(command: AppendCommand)
  {
    arrivals++;
    if (arrivals === 2) {
      bothReady.resolve();
    }
    await bothReady.promise;
    const parsed = parseEventByType(command.event);
    if (!parsed.success) {
      throw new Error('Invalid test append');
    }
    const isConfiguration = parsed.event.type === ProviderEvent.ModelsSelected;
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
  const pending = [request(HttpMethod.Write, ProviderExample.Primary, bindingCommand),
    request(HttpMethod.Write, ProviderExample.Primary, configurationCommand, AccessRole.Owner,
      configurationPath)];
  const responses = await Promise.all(pending);
  const [selectionReply, otherReply] = responses;
  assert.ok(selectionReply);
  assert.ok(otherReply);
  spy.mockRestore();
  const expectedStatuses = configurationFirst ? [409, 200] : [200, 409];
  assert.equal(arrivals, 2);
  assert.equal(selectionReply.statusCode, expectedStatuses[0]);
  assert.equal(otherReply.statusCode, expectedStatuses[1]);
  const current = await providerHistory(nats.store, IntegrationExample.Silo, ProviderExample.Primary);

  /** Find the only event saved for the shared command. */
  function matchesCommand(row: (typeof current.rows)[number])
  {
    return row.event.commandId === bindingCommand.commandId;
  }
  const saved = current.rows.filter(matchesCommand);
  assert.equal(saved.length, 1);
  const row = saved[0];
  assert.ok(row);
  const receipt = { changeId: row.event.id, sequence: row.sequence,
    operation: row.event.type };
  const successfulResponse = configurationFirst ? otherReply : selectionReply;
  const jsonCheck = expect(readProviderReceipt(successfulResponse));
  jsonCheck.toMatchObject(receipt);
  const suffix = `changes/${bindingCommand.commandId}`;
  const status = await request(HttpMethod.Read, ProviderExample.Primary, undefined, AccessRole.Owner,
    suffix);
  assert.equal(status.statusCode, 200);
  const jsonCheckAgain = expect(readProviderReceipt(status));
  jsonCheckAgain.toMatchObject(receipt);
  if (configurationFirst) {
    const stateCheck = expect(current.state);
    stateCheck.toMatchObject({ revision: 4, enabledModels: [BindingExample.Alternative] });
    assert.equal((await storedBindings(ProviderExample.Primary)).length, 0);
  } else {
    const stateCheck = expect(current.state);
    stateCheck.toMatchObject({ revision: 3, enabledModels: [chatModel] });
    assert.equal((await storedBindings(ProviderExample.Primary)).length, 1);
  }
  assert.equal((await request(HttpMethod.Write, ProviderExample.Primary, bindingCommand)).statusCode,
    expectedStatuses[0]);
  assert.equal((await request(HttpMethod.Write, ProviderExample.Primary, configurationCommand,
    AccessRole.Owner, configurationPath))
    .statusCode, expectedStatuses[1]);
  assert.equal(await nats.store.head(primaryStream), row.sequence);
}

it.each([false, true])('recovers the real saved operation when configuration saves first: %s',
  mixedOperations);

/** Refuse to replay a command under another administrator’s identity. */
async function actorReuse()
{
  await connection(ProviderExample.Primary);
  const command = await input();
  const saved = await request(HttpMethod.Write, ProviderExample.Primary, command);
  assert.equal(saved.statusCode, 200);
  const before = await nats.store.head();
  const overrides = { commandId: command.commandId,
    expectedBindingSequence: readProviderReceipt(saved).sequence };
  const reused = await input(overrides);
  assert.equal((await request(HttpMethod.Write, ProviderExample.Primary, reused,
    AccessRole.Admin)).statusCode, 409);
  assert.equal(await nats.store.head(), before);
  const status = await request(HttpMethod.Read, ProviderExample.Primary, undefined, AccessRole.Admin,
    `changes/${command.commandId}`);
  assert.equal(status.statusCode, 200);
  const jsonCheck = expect(readProviderReceipt(status));
  jsonCheck.toMatchObject(readProviderReceipt(saved));
}

it('refuses another administrator reusing a saved command id', actorReuse);

/** Keep the automatic default separate from a human command with a similar name. */
async function internalIdentity()
{
  const { trigger } = await connection(ProviderExample.Primary, undefined, undefined, 'initial-default');
  const handler = providerDefaultHandler(nats.store, binding);
  await handler.handle(trigger, pgDb(dbs.queue));
  const saved = await storedBindings(ProviderExample.Primary);
  assert.equal(saved.length, 1);
  const automatic = saved[0];
  assert.ok(automatic);
  const reservedId = automatic.event.commandId;
  assert.ok(reservedId);
  const overrides = { commandId: reservedId };
  const command = await input(overrides);
  await refused(ProviderExample.Primary, command, 400);
  const before = await nats.store.head();
  await handler.handle(trigger, pgDb(dbs.queue));
  assert.equal(await nats.store.head(), before);
}

it('records an automatic default after a human used initial-default and reserves its id',
  internalIdentity);

/** Allow a human to choose a later provider that supports chat. */
async function explicitInitialDefault()
{
  await connection(firstConnection, [BindingExample.Alternative]);
  const { trigger } = await connection(secondConnection);
  const handler = providerDefaultHandler(nats.store, binding);
  await handler.handle(trigger, pgDb(dbs.queue));
  assert.equal((await storedBindings(firstConnection)).length, 0);
  assert.equal((await storedBindings(secondConnection)).length, 0);
  await answerChatModel(secondConnection);
  const overrides = { kind: BindingExample.Default, dependantId: IntegrationExample.Silo };
  const command = await input(overrides);
  assert.equal((await request(HttpMethod.Write, secondConnection, command)).statusCode, 200);
  const before = await nats.store.head();
  await handler.handle(trigger, pgDb(dbs.queue));
  assert.equal(await nats.store.head(), before);
}

it('allows an explicit initial default on a later verified provider with the enabled chat model',
  explicitInitialDefault);

/** Record a successful model answer in addition to the reachability test. */
async function answerChatModel(providerId: string)
{
  const verification = chatVerification(providerId);
  return appendAndAuthorise(verification);
}

/** Use the saved provider position in a command for the whole organisation. */
function defaultCommand(overrides: Partial<BindingSubmission> = {})
{
  return chatDefaultCommand(nats.store, `chat-default-${++counter}`, overrides);
}

/** Require an actual model answer before accepting either selection action. */
async function refusesUnansweredDefault(action: string)
{
  await connection('ready-except-answer');
  const identity = { kind: BindingExample.Default, dependantId: IntegrationExample.Silo,
    task: BindingExample.Chat };
  const selection = { action, ...identity };
  const overrides = action === BindingExample.Select ? selection : undefined;
  const command = await defaultCommand(overrides);
  const refusal = await refused('ready-except-answer', command);
  const failure = providerForbiddenSchema.parse(refusal.json());
  assert.equal(failure.reason, ProviderExample.NotReady);
  await answerChatModel('ready-except-answer');
  const ready = await defaultCommand(overrides);
  const saved = await request(HttpMethod.Write, 'ready-except-answer', ready);
  assert.equal(saved.statusCode, 200);
}

it.each([BindingExample.Select, 'select_chat_default'])('requires a model answer for a human %s',
  refusesUnansweredDefault);

/** Use a source revision only when moving between connections. */
async function ignoresSourceForLocalChoice()
{
  await connection(ProviderExample.Primary);
  await answerChatModel(ProviderExample.Primary);
  const firstInput = { expectedSourceRevision: 45 };
  const first = await defaultCommand(firstInput);
  const firstResponse = await request(HttpMethod.Write, ProviderExample.Primary, first);
  assert.equal(firstResponse.statusCode, 200);
  const firstReceipt = readProviderReceipt(firstResponse);
  const nextInput = { ...firstInput, expectedBindingSequence: firstReceipt.sequence };
  const next = await defaultCommand(nextInput);
  const nextResponse = await request(HttpMethod.Write, ProviderExample.Primary, next);
  assert.equal(nextResponse.statusCode, 200);
  const retry = await request(HttpMethod.Write, ProviderExample.Primary, first);
  assert.equal(retry.statusCode, 200);
  const jsonCheck = expect(readProviderReceipt(retry));
  jsonCheck.toEqual(firstReceipt);
  const saved = await storedBindings(ProviderExample.Primary);
  assert.equal(saved.length, 2);
  for (const row of saved) {
    const dataCheck = expect(row.event.data);
    dataCheck.not.toHaveProperty('sourceRevision');
  }
}

it('omits an irrelevant source revision from first and same-connection choices',
  ignoresSourceForLocalChoice);

/** Protect a human choice from a later automatic default. */
async function createsFirstChatDefault(actor: string)
{
  await connection(firstConnection, []);
  const { trigger } = await connection(secondConnection);
  await answerChatModel(secondConnection);
  const handler = providerDefaultHandler(nats.store, binding);
  await handler.handle(trigger, pgDb(dbs.queue));
  assert.equal((await storedBindings(firstConnection)).length, 0);
  assert.equal((await storedBindings(secondConnection)).length, 0);

  const command = await defaultCommand();
  const saved = await request(HttpMethod.Write, secondConnection, command, actor);
  assert.equal(saved.statusCode, 200);
  const repeated = await request(HttpMethod.Write, secondConnection, command, actor);
  assert.equal(repeated.statusCode, 200);
  const receipt = readProviderReceipt(saved);
  const jsonCheck = expect(readProviderReceipt(repeated));
  jsonCheck.toEqual(receipt);
  const bindingSequence = receipt.sequence;
  const read = await request(HttpMethod.Read, firstConnection, undefined, actor);
  const chatDefault = { position: bindingSequence, sourceRevision: 3 };
  const dependencies = { rows: [], chatDefault };
  const jsonCheckAgain = expect(readBindings(read));
  jsonCheckAgain.toMatchObject(dependencies);
  const models = { providerId: firstConnection, revision: 4, changedBy: AccessRole.Owner,
    models: [chatModel] };
  const enableFirst = { subject: 'provider-first', type: ProviderEvent.ModelsSelected, data: models };
  const enabled = await appendAndAuthorise(enableFirst);
  const position = await nats.store.head();
  await handler.handle(enabled, pgDb(dbs.queue));
  await handler.handle(trigger, pgDb(dbs.queue));
  assert.equal((await storedBindings(firstConnection)).length, 0);
  assert.equal(await nats.store.head(), position);
  const savedBindings = await storedBindings(secondConnection);
  assert.equal(savedBindings.length, 1);
  const dataCheck = expect(savedBindings[0]?.event.data);
  dataCheck.toMatchObject({ providerId: secondConnection,
    kind: BindingExample.Default, dependantId: IntegrationExample.Silo, changedBy: actor,
      previousBindingSequence: 0 });
}

it.each([AccessRole.Owner, AccessRole.Admin])(
  'lets the %s choose the second connection as the first chat default',
  createsFirstChatDefault);

/** Keep a disabled model out of the organisation default. */
async function refusesDisabledChatModel()
{
  await connection(ProviderExample.Primary, [BindingExample.Alternative]);
  await answerChatModel(ProviderExample.Primary);
  const command = await defaultCommand();
  const response = await refused(ProviderExample.Primary, command);
  const failure = providerForbiddenSchema.parse(response.json());
  assert.equal(failure.reason, notEnabled);
}

it('refuses an answered chat model when another model is enabled', refusesDisabledChatModel);

/** Record just one choice when two administrators pick the first default. */
async function competingFirstChoices()
{
  for (const providerId of [firstConnection, secondConnection]) {
    await connection(providerId);
    await answerChatModel(providerId);
  }
  const first = await defaultCommand();
  const second = await defaultCommand();
  const appendOriginal = nats.store.append.bind(nats.store);
  const bothReady = Promise.withResolvers<void>();
  let arrivals = 0;

  /** Hold the first append until both requests have passed their checks. */
  async function waitForBoth(command: AppendCommand)
  {
    arrivals++;
    if (arrivals === 2) {
      bothReady.resolve();
    }
    await bothReady.promise;
    return appendOriginal(command);
  }
  const spy = vi.spyOn(nats.store, 'append');
  spy.mockImplementation(waitForBoth);
  const requests = [request(HttpMethod.Write, firstConnection, first), request(HttpMethod.Write,
    secondConnection, second)];
  const responses = await Promise.all(requests);
  spy.mockRestore();
  const statuses = responses.map(statusCode);
  statuses.sort();
  const statusesCheck = expect(statuses);
  statusesCheck.toEqual([200, 409]);
  const firstHistory = await storedBindings(firstConnection);
  const secondHistory = await storedBindings(secondConnection);
  assert.equal([...firstHistory, ...secondHistory].length, 1);
}

/** Compare simultaneous responses without assuming a particular completion order. */
function statusCode(response: Awaited<ReturnType<typeof request>>)
{
  return response.statusCode;
}

it('saves just one default when two ready connections compete for the first choice',
  competingFirstChoices);

/** Require the binding and original connection revisions to move a default. */
async function movesAutomaticChatDefault()
{
  const { trigger } = await connection(firstConnection);
  const handler = providerDefaultHandler(nats.store, binding);
  await handler.handle(trigger, pgDb(dbs.queue));
  const bindings = await storedBindings(firstConnection);
  const first = bindings[0];
  if (!first) {
    throw new Error('Expected the seeded default');
  }
  await connection(secondConnection);
  await answerChatModel(secondConnection);

  const source = { expectedSourceRevision: 3 };
  const stale = await defaultCommand(source);
  await refused(secondConnection, stale, 409);
  const overrides = { expectedBindingSequence: first.sequence, ...source };
  const command = await defaultCommand(overrides);
  const wrongRevision = { ...command, expectedSourceRevision: 2 };
  await refused(secondConnection, wrongRevision, 409);
  const saved = await request(HttpMethod.Write, secondConnection, command);
  assert.equal(saved.statusCode, 200);
  const receipt = readProviderReceipt(saved);
  const position = receipt.sequence;
  const read = await request(HttpMethod.Read, secondConnection);
  const row = { kind: BindingExample.Default, providerId: secondConnection,
    previousBindingSequence: first.sequence, sourceRevision: 3 };
  const dependencies = { chatDefault: { position }, rows: [row] };
  const jsonCheck = expect(readBindings(read));
  jsonCheck.toMatchObject(dependencies);
}

it('moves an already seeded default only with the current binding and source revision',
  movesAutomaticChatDefault);

/** Encode a permission object with the same silo and identifiers as the fixture. */
function objectId(type: string, ...ids: string[])
{
  const identity = JSON.stringify([IntegrationExample.Silo, ...ids]);
  const bytes = Buffer.from(identity);
  const encoded = bytes.toString('base64url');
  return `${type}:${encoded}`;
}

/** Alter one permission directly to isolate it from the other required checks. */
async function changeTuple(operation: typeof removeTuples | typeof addTuples, user: string,
  relation: string, object: string)
{
  const tuple = { user, relation, object };
  const body = { [operation]: { tuple_keys: [tuple] } };
  const options = { method: HttpMethod.Write, headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body) };
  const response = await fetch(`${binding.apiUrl}/stores/${binding.storeId}/write`, options);
  assert.equal(response.status, 200);
}

/** Remove a single relationship from the permission store. */
function removeTuple(user: string, relation: string, object: string)
{
  return changeTuple(removeTuples, user, relation, object);
}

/** Remove provider management while leaving administrator access intact. */
async function removeManage(providerId: string)
{
  const silo = objectId(siloRelation);
  await removeTuple(silo, siloRelation, objectId('provider', providerId));
  assert.equal((await auth.provider(AccessRole.Owner, providerId, manageAccess)).allowed, false);
  assert.equal((await auth.check(AccessRole.Owner, AccessRole.Admin)).allowed, true);
}

/** Require both the original grant and the receipt for creating the source. */
async function sourceGuard(receipt: boolean)
{
  const source = await connection(sourceId);
  await connection(targetId);
  const saved = await request(HttpMethod.Write, sourceId, await input());
  assert.equal(saved.statusCode, 200);
  if (receipt) {
    const silo = objectId(siloRelation);
    await removeTuple(silo, 'applied', objectId('projection_event', source.created.id));
    assert.equal(await auth.applied(source.created.id), false);
    assert.equal((await auth.provider(AccessRole.Owner, sourceId, manageAccess)).allowed, true);
  } else {
    await removeManage(sourceId);
    assert.equal(await auth.applied(source.created.id), true);
  }
  assert.equal((await auth.provider(AccessRole.Owner, targetId, manageAccess)).allowed, true);
  const overrides = { expectedSourceRevision: 3,
    expectedBindingSequence: readProviderReceipt(saved).sequence };
  const move = await input(overrides);
  await refused(targetId, move);
}

/** Remove only the right to manage the previous provider. */
async function sourceManage()
{
  await sourceGuard(false);
}

/** Remove only the receipt for the original provider. */
async function sourceReceipt()
{
  await sourceGuard(true);
}

it('checks source management separately from target management on a move', sourceManage);
it('checks the source creation receipt even when source management allows a move', sourceReceipt);

/** Require permission to manage the destination even with its creation receipt. */
async function targetManage()
{
  const target = await connection(targetId);
  await removeManage(targetId);
  assert.equal(await auth.applied(target.created.id), true);
  await refused(targetId, await input());
}

it('checks target management even when its creation receipt is applied', targetManage);

/** Remove just one required permission before moving a chat default. */
async function defaultPermissionFault(fault: string)
{
  const source = await connection(sourceId);
  const target = await connection(targetId);
  await answerChatModel(sourceId);
  await answerChatModel(targetId);
  const initial = await defaultCommand();
  const saved = await request(HttpMethod.Write, sourceId, initial);
  assert.equal(saved.statusCode, 200);
  const receipt = readProviderReceipt(saved);
  const subjects = fault.startsWith(sourceId) ? source : target;
  const providerId = fault.startsWith(sourceId) ? sourceId : targetId;
  if (fault.endsWith(manageAccess)) {
    await removeManage(providerId);
    assert.equal(await auth.applied(subjects.created.id), true);
  } else {
    const silo = objectId(siloRelation);
    const creation = objectId('projection_event', subjects.created.id);
    await removeTuple(silo, 'applied', creation);
    assert.equal(await auth.applied(subjects.created.id), false);
    const access = await auth.provider(AccessRole.Owner, providerId, manageAccess);
    assert.equal(access.allowed, true);
  }
  const positions = { expectedSourceRevision: 3, expectedBindingSequence: receipt.sequence };
  const move = await defaultCommand(positions);
  const response = await refused(targetId, move);
  const failure = providerForbiddenSchema.parse(response.json());
  assert.equal(failure.reason, denied);
}

it.each(['source manage', 'source receipt', 'target manage', 'target receipt'])(
  'refuses a chat default move with only the %s missing', defaultPermissionFault);

/** Save the new role while leaving the previous grants in the permission store. */
async function ownerRoleChange(next: typeof AccessRole.Member | typeof AccessRole.Admin)
{
  const role = { memberId: AccessRole.Owner, previousRole: AccessRole.Owner, newRole: next,
    changedBy: AccessRole.Admin };
  const change = { subject: 'member-owner', type: AuditEvent.RoleChanged, data: role, apply: false };
  const recorded = await appendAndAuthorise(change);
  const manage = await auth.provider(AccessRole.Owner, ProviderExample.Primary, manageAccess);
  assert.equal(manage.allowed, true);
  return recorded;
}

/** Refuse a former administrator even when old grants still allow management. */
async function refusesLostAdminRole()
{
  await connection(ProviderExample.Primary);
  await answerChatModel(ProviderExample.Primary);
  const recorded = await ownerRoleChange(AccessRole.Member);
  const silo = objectId(siloRelation);
  const receipt = objectId('projection_event', recorded.id);
  // Keep the other access checks satisfied to isolate the role recorded in the event log.
  await changeTuple(addTuples, silo, 'applied', receipt);
  assert.equal(await auth.applied(recorded.id), true);
  const command = await defaultCommand();
  const refusal = await refused(ProviderExample.Primary, command);
  const failure = providerForbiddenSchema.parse(refusal.json());
  assert.equal(failure.reason, denied);
}

it('refuses the chat default after role loss while IAM still grants provider management',
  refusesLostAdminRole);

/** Withhold the change until membership permissions have caught up. */
async function refusesAuthorityStillApplying()
{
  await connection(ProviderExample.Primary);
  await answerChatModel(ProviderExample.Primary);
  await ownerRoleChange(AccessRole.Admin);
  const command = await defaultCommand();
  const refusal = await refused(ProviderExample.Primary, command, 425);
  assert.deepEqual(readFailure(refusal), { status: stillApplying });
}

it('refuses a chat default before saving when membership is still applying',
  refusesAuthorityStillApplying);

/** Check each position independently before saving the default. */
async function refusesDefaultPosition(field: string)
{
  await connection(ProviderExample.Primary);
  await answerChatModel(ProviderExample.Primary);
  const command = await defaultCommand();
  const stale = { ...command, [field]: 2 };
  await refused(ProviderExample.Primary, stale, 409);
  const saved = await request(HttpMethod.Write, ProviderExample.Primary, command);
  assert.equal(saved.statusCode, 200);
}

it.each(['expectedProviderSequence', 'expectedRevision'])(
  'refuses the chat default with only %s stale', refusesDefaultPosition);

/** Reject client attempts to override the identity of the chat default. */
async function refusesIdentityField(field: string, value: string)
{
  await connection(ProviderExample.Primary);
  await answerChatModel(ProviderExample.Primary);
  const command = await defaultCommand();
  const supplied = { ...command, [field]: value };
  await refused(ProviderExample.Primary, supplied, 400);
  const saved = await request(HttpMethod.Write, ProviderExample.Primary, command);
  assert.equal(saved.statusCode, 200);
}
const suppliedIdentities = [[siloRelation, IntegrationExample.Silo], ['dependantId',
  IntegrationExample.Silo], ['task', BindingExample.Chat]];
it.each(suppliedIdentities)('refuses an explicit %s in a chat default command', refusesIdentityField);

/** Give a newer failed connection check priority over earlier success. */
async function refusesFailedCurrentReachability()
{
  await connection(ProviderExample.Primary);
  await answerChatModel(ProviderExample.Primary);
  const latest = chatVerification(ProviderExample.Primary, { kind: ProviderExample.Reachability,
    outcome: ProviderExample.Fail });
  await appendAndAuthorise(latest);
  const command = await defaultCommand();
  const refusal = await refused(ProviderExample.Primary, command);
  const failure = providerForbiddenSchema.parse(refusal.json());
  assert.equal(failure.reason, ProviderExample.NotReady);
}

it('refuses a chat default after a reachability failure even with an earlier reachability pass',
  refusesFailedCurrentReachability);

/** Invalidate the default when the latest model answer has yet to pass. */
async function refusesLatestModelResult(outcome: typeof ProviderExample.Fail | typeof keyPending)
{
  await connection(ProviderExample.Primary);
  await answerChatModel(ProviderExample.Primary);
  const latest = chatVerification(ProviderExample.Primary, { outcome });
  await appendAndAuthorise(latest);
  const command = await defaultCommand();
  const refusal = await refused(ProviderExample.Primary, command);
  const failure = providerForbiddenSchema.parse(refusal.json());
  assert.equal(failure.reason, ProviderExample.NotReady);
}

it.each([ProviderExample.Fail, keyPending] as const)(
  'refuses a newer %s model test even after a passing answer',
  refusesLatestModelResult);

/** Ignore successful checks that predate retirement. */
async function refusesRetiredDefault()
{
  await connection(ProviderExample.Primary);
  await answerChatModel(ProviderExample.Primary);
  const expectedProviderSequence = await nats.store.head(ProviderExample.All);
  const data = { providerId: ProviderExample.Primary, revision: 3, changedBy: AccessRole.Owner,
    expectedProviderSequence, choices: [] };
  const retirement = { subject: primaryStream, type: ProviderEvent.Retired, data };
  await appendAndAuthorise(retirement);
  const command = await defaultCommand();
  const refusal = await refused(ProviderExample.Primary, command);
  const failure = providerForbiddenSchema.parse(refusal.json());
  assert.equal(failure.reason, ProviderExample.NotReady);
}

it('refuses a retired chat connection with earlier passing checks', refusesRetiredDefault);

/** Reject a verified connection with a key from another installation. */
async function refusesInvalidDefaultKey()
{
  await connection(ProviderExample.Primary);
  const commandId = 'foreign-key';
  const data = { providerId: ProviderExample.Primary, changedBy: AccessRole.Owner, revision: 4,
    secretRef: providerSecretRef(IntegrationExample.Foreign, ProviderExample.Primary, commandId) };
  const key = { subject: primaryStream, type: ProviderEvent.KeySaved, data, commandId };
  await appendAndAuthorise(key);
  const reachability = chatVerification(ProviderExample.Primary, { revision: 4,
    kind: ProviderExample.Reachability });
  await appendAndAuthorise(reachability);
  const answer = chatVerification(ProviderExample.Primary, { revision: 4 });
  await appendAndAuthorise(answer);
  const command = await defaultCommand({ expectedRevision: 4 });
  const refusal = await refused(ProviderExample.Primary, command);
  const failure = providerForbiddenSchema.parse(refusal.json());
  assert.equal(failure.reason, ProviderExample.NotReady);
}

it('refuses a tested chat default using a key reference from another silo',
  refusesInvalidDefaultKey);

/** Reject a model that cannot be used as the chat default. */
async function refusesUnsupportedDefaultModel(model: string)
{
  await connection(ProviderExample.Primary, [model]);
  const answer = chatVerification(ProviderExample.Primary, { model });
  await appendAndAuthorise(answer);
  const command = await defaultCommand({ model });
  const refusal = await refused(ProviderExample.Primary, command);
  const failure = providerForbiddenSchema.parse(refusal.json());
  assert.equal(failure.reason, notEnabled);
}

it.each(['made-up', 'gpt-5-nano'])('refuses enabled but unsupported chat model %s',
  refusesUnsupportedDefaultModel);

/** Reject a provider that cannot answer chat turns. */
async function refusesUnsupportedDefaultProvider()
{
  await connection(ProviderExample.Primary, [chatModel], 'anthropic');
  await answerChatModel(ProviderExample.Primary);
  const command = await defaultCommand();
  const refusal = await refused(ProviderExample.Primary, command);
  const failure = providerForbiddenSchema.parse(refusal.json());
  assert.equal(failure.reason, ProviderExample.NotReady);
}

it('refuses a tested provider kind that cannot serve member chats',
  refusesUnsupportedDefaultProvider);

/** Reject changed retries while preserving the original receipt. */
async function refusesChangedDefaultRetry(field: string)
{
  await connection(ProviderExample.Primary, [chatModel, BindingExample.Alternative]);
  await answerChatModel(ProviderExample.Primary);
  const command = await defaultCommand();
  const saved = await request(HttpMethod.Write, ProviderExample.Primary, command);
  assert.equal(saved.statusCode, 200);
  if (field === actorField) {
    await refused(ProviderExample.Primary, command, 409, AccessRole.Admin);
  } else {
    const changed = { ...command, model: BindingExample.Alternative };
    await refused(ProviderExample.Primary, changed, 409);
  }
  const repeated = await request(HttpMethod.Write, ProviderExample.Primary, command);
  assert.equal(repeated.statusCode, 200);
  assert.deepEqual(readProviderReceipt(repeated), readProviderReceipt(saved));
}

it.each([actorField, modelField])('refuses a chat default retry with only the %s changed',
  refusesChangedDefaultRetry);

/** Reject a key reference from an unrelated installation or command. */
async function wrongKey(commandMismatch: boolean)
{
  await connection(ProviderExample.Primary);
  const commandId = 'replacement-key';
  let referenceCommand = commandId;
  let silo: string = IntegrationExample.Foreign;
  if (commandMismatch) {
    referenceCommand = olderKey;
    silo = IntegrationExample.Silo;
  }
  const common = { providerId: ProviderExample.Primary, changedBy: AccessRole.Owner, revision: 4 };
  const secretRef = providerSecretRef(silo, ProviderExample.Primary, referenceCommand);
  const key = { ...common, secretRef };
  await appendAndAuthorise({
    subject: primaryStream, type: ProviderEvent.KeySaved, data: key, commandId,
  });
  const verification = { ...common, kind: ProviderExample.Reachability, attemptId: 'new-check',
    outcome: ProviderExample.Pass };
  await appendAndAuthorise({
    subject: primaryStream, type: ProviderEvent.Verified, data: verification,
  });
  const overrides = { expectedRevision: 4 };
  await refused(ProviderExample.Primary, await input(overrides));
}

/** Use a current key command with a different installation. */
async function foreignKey()
{
  await wrongKey(false);
}

/** Use the current installation but reference an earlier key command. */
async function oldKeyCommand()
{
  await wrongKey(true);
}

it('refuses a key reference belonging to another silo with current verification', foreignKey);
it('refuses a key reference that disagrees with the last key command', oldKeyCommand);

/** Reject an enabled model that the registry cannot serve. */
async function unsupportedModel(model: string)
{
  await connection(ProviderExample.Primary, [model]);
  const overrides = { model };
  await refused(ProviderExample.Primary, await input(overrides));
}

it.each(['made-up', 'gpt-5-nano'])('refuses enabled unknown or retired registry model %s',
  unsupportedModel);

/** Reject a provider that does not support this task. */
async function providerKind()
{
  await connection(ProviderExample.Primary, undefined, 'anthropic');
  await refused(ProviderExample.Primary, await input());
}

it('refuses an unsupported provider kind with an enabled registry model', providerKind);

/** Require a pause to name the selected connection. */
async function wrongPauseProvider()
{
  await connection(sourceId);
  await connection(targetId);
  const saved = await request(HttpMethod.Write, sourceId, await input());
  assert.equal(saved.statusCode, 200);
  const overrides = { action: BindingExample.Pause, model: undefined, expectedSourceRevision: 3,
    expectedBindingSequence: readProviderReceipt(saved).sequence };
  const command = await input(overrides);
  await refused(targetId, command, 409);
}

it('refuses a pause naming a different provider even with both revisions correct', wrongPauseProvider);

/** Expire or revoke access between the final provider check and append. */
async function finalAuthority(expired: boolean, retry = false, chooseDefault = false)
{
  await connection(ProviderExample.Primary);
  await answerChatModel(ProviderExample.Primary);
  const command = chooseDefault ? await defaultCommand() : await input();
  if (retry) {
    assert.equal((await request(HttpMethod.Write, ProviderExample.Primary, command)).statusCode, 200);
  }
  const appendSpy = vi.spyOn(nats.store, 'append');
  const clock = vi.spyOn(performance, 'now');
  clock.mockReturnValue(100);
  const original = authorisation.memberAuthorisation;

  /** Keep all other authority checks live while delaying the provider result. */
  function interruptAfterManage(currentBinding: Binding)
  {
    const permissions = original(currentBinding);

    /** Apply the access change once the caller’s original permission has been read. */
    async function provider(memberId: string, providerId: string,
      relation: Parameters<typeof permissions.provider>[2])
    {
      const result = await permissions.provider(memberId, providerId, relation);
      if (expired) {
        clock.mockReturnValue(2200);
      } else {
        const removal = { memberId: AccessRole.Owner, removedBy: AccessRole.Admin };
        await appendAndAuthorise({
          subject: 'member-owner', type: AuditEvent.Removed, data: removal, apply: false,
        });
      }
      return result;
    }
    return { ...permissions, provider };
  }
  const authoritySpy = vi.spyOn(authorisation, 'memberAuthorisation');
  authoritySpy.mockImplementation(interruptAfterManage);
  const before = await nats.store.head(ProviderExample.All);
  const response = await request(HttpMethod.Write, ProviderExample.Primary, command);
  assert.equal(response.statusCode, 503);
  assert.equal(await nats.store.head(ProviderExample.All), before);
  assert.equal((await storedBindings(ProviderExample.Primary)).length, retry ? 1 : 0);

  /** Count model choice attempts independently of the membership changes. */
  function bindingAppend(call: [AppendCommand])
  {
    const parsed = parseEventByType(call[0].event);
    return parsed.success && parsed.event.type === ProviderEvent.BindingSet;
  }
  const attemptedBindings = appendSpy.mock.calls.filter(bindingAppend);
  assert.equal(attemptedBindings.length, 0);
}

/** Expire the permission before a new choice can be saved. */
async function finalExpiry()
{
  await finalAuthority(true);
}

/** Remove the member after the provider grants permission. */
async function finalRevocation()
{
  await finalAuthority(false);
}

it('rechecks authority expiry after provider permission and before append', finalExpiry);
it('rechecks authority after revocation following provider permission', finalRevocation);

/** Repeat a saved choice after its authority has expired or been revoked. */
async function retryAuthority(expired: boolean)
{
  await finalAuthority(expired, true);
}

it.each([false, true])('rechecks authority on an identical retry when expired: %s', retryAuthority);

/** Apply the final permission check to both new and repeated defaults. */
async function rechecksDefaultAuthority(expired: boolean, retry: boolean)
{
  await finalAuthority(expired, retry, true);
}
const authorityCases = [[true, false], [false, false], [true, true], [false, true]] as const;
it.each(authorityCases)('rechecks chat default authority (expired: %s, retry: %s)',
  rechecksDefaultAuthority);

/** Keep the previous selection when the store cannot record the command. */
async function failedAppend(status: typeof BindingExample.Unavailable | typeof rejectedAppend)
{
  await connection(ProviderExample.Primary);
  const command = await input();
  const before = await nats.store.head();
  const result: AppendResult = status === BindingExample.Unavailable
    ? { status: BindingExample.Unavailable, cause: new Error('Test append unavailable') }
    : { status: rejectedAppend, reason: invalidEvent };
  const spy = vi.spyOn(nats.store, 'append');
  spy.mockResolvedValue(result);
  assert.equal((await request(HttpMethod.Write, ProviderExample.Primary, command)).statusCode, 503);
  assert.equal(await nats.store.head(), before);
  assert.equal((await storedBindings(ProviderExample.Primary)).length, 0);
}

it.each([BindingExample.Unavailable, rejectedAppend] as const)('refuses a binding append that is %s',
  failedAppend);

const SavedFault = {
  /** Hide the saved event from the receipt reader. */
  Missing: 'missing',
  /** Replace the installation that owns the event. */
  Silo: siloRelation,
  /** Return a different provider history. */
  Subject: 'subject',
  /** Reuse an unrelated command. */
  CommandReference: 'command id',
  /** Change a person into an agent. */
  PrincipalCategory: 'principal kind',
  /** Change the person who saved the choice. */
  PrincipalId: 'principal id',
  /** Return a change to enabled models instead of a model choice. */
  OperationName: 'event type',
} as const;
type SavedFault = typeof SavedFault[keyof typeof SavedFault];

/** Change a single identity field while preserving the rest of the saved event. */
function changeSavedEnvelope(record: EventEnvelope, fault: SavedFault): EventEnvelope
{
  switch (fault) {
    case SavedFault.Silo:
      return { ...record, silo: IntegrationExample.Foreign };
    case SavedFault.Subject:
      return { ...record, subject: 'provider-foreign' };
    case SavedFault.CommandReference:
      return { ...record, commandId: IntegrationExample.Foreign };
    case SavedFault.PrincipalCategory:
      return { ...record, principal: { kind: agentPrincipal, id: AccessRole.Owner } };
    case SavedFault.PrincipalId:
      return { ...record, principal: { kind: Principal.Human, id: AccessRole.Admin } };
    case SavedFault.OperationName:
      return { ...record, type: ProviderEvent.ModelsSelected };
    case SavedFault.Missing:
      return record;
  }
}

/** Refuse to return a receipt unless the saved event matches the request. */
async function savedEnvelope(fault: SavedFault)
{
  await connection(ProviderExample.Primary);
  const command = await input();
  const readOriginal = nats.store.readStream.bind(nats.store);

  /** Alter the one event fetched by the receipt reader. */
  async function* incorrectSavedEvent(subject: string, from?: number, deadline?: number)
  {
    for await (const row of readOriginal(subject, from, deadline)) {
      if (subject === primaryStream && from === row.sequence &&
        row.event.type === ProviderEvent.BindingSet) {
        if (fault !== SavedFault.Missing) {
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
  const response = await request(HttpMethod.Write, ProviderExample.Primary, command);
  assert.equal(response.statusCode, fault === SavedFault.Missing ? 503 : 409);
  spy.mockRestore();
  assert.equal((await storedBindings(ProviderExample.Primary)).length, 1);
  const status = await request(HttpMethod.Read, ProviderExample.Primary, undefined, AccessRole.Owner,
    `changes/${command.commandId}`);
  assert.equal(status.statusCode, 200);
}

it.each(Object.values(SavedFault))('refuses a binding receipt with an incorrect saved %s', savedEnvelope);

/** Keep slower history reads outside the permission deadline. */
async function historyOrder()
{
  await connection(ProviderExample.Primary);
  const command = await input();
  const readOriginal = nats.store.readStream.bind(nats.store);
  const headOriginal = nats.store.head.bind(nats.store);
  const clock = vi.spyOn(performance, 'now');
  clock.mockReturnValue(100);
  let authorityStarted = false;

  /** Detect when the permission deadline starts. */
  async function head(subject?: string, deadline?: number)
  {
    if (subject === undefined) {
      authorityStarted = true;
    }
    return headOriginal(subject, deadline);
  }

  /** Advance the clock during each history read before the permission check. */
  async function* slowHistory(subject: string, from?: number, deadline?: number)
  {
    if (subject === ProviderExample.All || subject === firstAssistantStream) {
      assert.equal(authorityStarted, false);
      clock.mockReturnValue(performance.now() + 2500);
    }
    yield* readOriginal(subject, from, deadline);
  }
  const headSpy = vi.spyOn(nats.store, 'head');
  headSpy.mockImplementation(head);
  const readSpy = vi.spyOn(nats.store, 'readStream');
  readSpy.mockImplementation(slowHistory);
  assert.equal((await request(HttpMethod.Write, ProviderExample.Primary, command)).statusCode, 200);
}

it('finishes slow provider and assistant histories before starting the access deadline', historyOrder);

/** Reject a trigger from another installation before saving any default. */
async function reactionSilo()
{
  const { trigger } = await connection(ProviderExample.Primary);
  const foreign = { ...trigger, silo: IntegrationExample.Foreign };
  const before = await nats.store.head();
  const handler = providerDefaultHandler(nats.store, binding);
  await assert.rejects(handler.handle(foreign, pgDb(dbs.queue)));
  assert.equal(await nats.store.head(), before);
}

it('refuses a default reaction triggered by another silo', reactionSilo);

/** Wait for a selection event that the reader cannot see yet. */
async function delayedSelectionHistory()
{
  const { trigger } = await connection(ProviderExample.Primary);
  const originalRead = nats.store.readStream.bind(nats.store);

  /** Hide just the triggering event from the first provider read. */
  async function* withoutSelectedModel(subject: string, from?: number, deadline?: number)
  {
    for await (const row of originalRead(subject, from, deadline)) {
      if (subject === ProviderExample.All && row.event.id === trigger.id) {
        continue;
      }
      yield row;
    }
  }
  const readSpy = vi.spyOn(nats.store, 'readStream');
  readSpy.mockImplementation(withoutSelectedModel);
  const handler = providerDefaultHandler(nats.store, binding);
  await assert.rejects(handler.handle(trigger, pgDb(dbs.queue)));
  readSpy.mockRestore();
  assert.equal((await storedBindings(ProviderExample.Primary)).length, 0);
  await handler.handle(trigger, pgDb(dbs.queue));
  assert.equal((await storedBindings(ProviderExample.Primary)).length, 1);
}

it('retries a fresh default when selected models are missing from the first read',
  delayedSelectionHistory);

/** Wait until the first verified provider enables the requested model. */
async function reactionEnabled()
{
  const { trigger } = await connection(firstConnection, [BindingExample.Alternative]);
  const handler = providerDefaultHandler(nats.store, binding);
  const before = await nats.store.head();
  await handler.handle(trigger, pgDb(dbs.queue));
  assert.equal(await nats.store.head(), before);
  const selection = { providerId: firstConnection, changedBy: AccessRole.Owner, revision: 4,
    models: [chatModel] };
  const enabled = await appendAndAuthorise({
    subject: 'provider-first', type: ProviderEvent.ModelsSelected, data: selection,
  });
  await handler.handle(enabled, pgDb(dbs.queue));
  assert.equal((await storedBindings(firstConnection)).length, 1);
}

it('waits for the first verified provider to enable the chat model', reactionEnabled);

/** Preserve a pause after a repeated trigger and a full projection rebuild. */
async function pausedReplay()
{
  const { trigger } = await connection(ProviderExample.Primary);
  await answerChatModel(ProviderExample.Primary);
  const handler = providerDefaultHandler(nats.store, binding);
  const selectedOverrides = { kind: BindingExample.Default, dependantId: IntegrationExample.Silo };
  const selected = await input(selectedOverrides);
  const saved = await request(HttpMethod.Write, ProviderExample.Primary, selected);
  assert.equal(saved.statusCode, 200);
  const pauseOverrides = { kind: BindingExample.Default, dependantId: IntegrationExample.Silo,
    action: BindingExample.Pause,
    model: undefined, expectedBindingSequence: readProviderReceipt(saved).sequence };
  const pause = await input(pauseOverrides);
  assert.equal((await request(HttpMethod.Write, ProviderExample.Primary, pause)).statusCode, 200);
  const before = await nats.store.head();
  await handler.handle(trigger, pgDb(dbs.queue));
  assert.equal(await nats.store.head(), before);
  const runner = new ProjectionRunner(pgDb(dbs.queue), nats.reader,
    createLogger('binding-guards', loggerOptions));
  await runner.initialise(providers);
  await runner.run(providers);
  const original = await dbs.queue.query('SELECT * FROM model_bindings');
  assert.equal(original.rows.length, 1);
  const responseCheck = expect(original.rows[0]);
  responseCheck.toMatchObject({ state: { state: BindingExample.Paused } });
  const replayOptions = { verify: true };
  await rebuildProviderProjection(pgDb(dbs.queue), nats.reader,
    createLogger('binding-guards-replay', loggerOptions), replayOptions);
  const responseCheckAgain = expect((await dbs.queue.query('SELECT * FROM model_bindings')).rows);
  responseCheckAgain.toEqual(original.rows);
  assert.equal(await nats.store.head(), before);
}

it('preserves a paused default through reaction redelivery and provider rebuild', pausedReplay);

/** Refuse an incomplete history even when the reported position is current. */
async function historyLag()
{
  await connection(ProviderExample.Primary);
  const healthy = await request(HttpMethod.Read, ProviderExample.Primary);
  assert.equal(healthy.statusCode, 200);
  const jsonCheck = expect(readBindings(healthy));
  jsonCheck.toMatchObject({ routines: { status: BindingExample.Absent, position: 0 } });
  const readOriginal = nats.store.readStream.bind(nats.store);

  /** Return no assistants while allowing all other histories to load. */
  async function* lag(subject: string, from?: number, deadline?: number)
  {
    if (subject !== BindingExample.Assistants) {
      yield* readOriginal(subject, from, deadline);
    }
  }
  const readSpy = vi.spyOn(nats.store, 'readStream');
  readSpy.mockImplementation(lag);
  assert.equal((await request(HttpMethod.Read, ProviderExample.Primary)).statusCode, 503);
}

it('refuses assistant history behind its checked position', historyLag);

/** Reject choices prepared while a required history is changing. */
async function historyChanges(subjectToChange: string)
{
  await connection(ProviderExample.Primary);
  const healthy = await request(HttpMethod.Read, ProviderExample.Primary);
  assert.equal(healthy.statusCode, 200);
  const jsonCheck = expect(readBindings(healthy));
  jsonCheck.toMatchObject({ routines: { status: BindingExample.Absent, position: 0 } });
  const readOriginal = nats.store.readStream.bind(nats.store);

  /** Append a competing event as soon as the checked history is read. */
  async function* change(subject: string, from?: number, deadline?: number)
  {
    yield* readOriginal(subject, from, deadline);
    if (subject === subjectToChange) {
      if (subject === BindingExample.Assistants) {
        const creation = { assistantId: 'new', ownerId: AccessRole.Owner, kind: AssistantKind.Personal };
        await appendAndAuthorise({
          subject: 'assistant-new', type: SharedEvent.AssistantCreated, data: creation,
        });
      } else {
        await connection('new');
      }
    }
  }
  const readSpy = vi.spyOn(nats.store, 'readStream');
  readSpy.mockImplementation(change);
  assert.equal((await request(HttpMethod.Read, ProviderExample.Primary)).statusCode, 503);
}

it.each([BindingExample.Assistants, ProviderExample.All])(
  'refuses dependency history changing during %s reads',
  historyChanges);

/** Hide saved command details from a former administrator. */
async function lostStatusAuthority()
{
  await connection(ProviderExample.Primary);
  const command = await input();
  assert.equal((await request(HttpMethod.Write, ProviderExample.Primary, command,
    AccessRole.Admin)).statusCode, 200);
  const suffix = `changes/${command.commandId}`;
  assert.equal((await request(HttpMethod.Read, ProviderExample.Primary, undefined, AccessRole.Admin,
    suffix)).statusCode, 200);
  const roleChange = { memberId: AccessRole.Admin, previousRole: AccessRole.Admin,
    newRole: AccessRole.Member, changedBy: AccessRole.Owner };
  await appendAndAuthorise({
    subject: 'member-admin', type: AuditEvent.RoleChanged, data: roleChange, apply: false,
  });
  assert.equal((await request(HttpMethod.Read, ProviderExample.Primary, undefined, AccessRole.Admin,
    suffix)).statusCode, 403);
}

it('checks current authority on binding status reads after an administrator loses their role',
  lostStatusAuthority);

/** Apply model choices only against the current provider revision. */
async function foldRevision()
{
  const { created } = await connection(ProviderExample.Primary);
  let state = applyProvider(undefined, created, 1);
  for await (const row of nats.store.readStream(primaryStream)) {
    if (row.event.id !== created.id) {
      state = applyProvider(state, row.event, row.sequence);
    }
  }
  const data = { providerId: ProviderExample.Primary, changedBy: AccessRole.Owner, revision: 2,
    kind: BindingExample.Assistant,
    dependantId: BindingExample.First, task: BindingExample.Chat, state: BindingExample.Active,
      model: chatModel,
    expectedProviderSequence: state.position, previousBindingSequence: 0 };
  const record: EventEnvelope = { ...event('bad-revision', primaryStream,
    ProviderEvent.BindingSet), silo: IntegrationExample.Silo, data };

  /** Replay a choice with the revision that preceded model selection. */
  function applyOldRevision()
  {
    applyProvider(state, record, state.position + 1);
  }
  const rejected = expect(applyOldRevision);
  rejected.toThrow('Invalid binding configuration revision');
  const valid = { ...record, data: { ...data, revision: 3 } };
  assert.equal(applyProvider(state, valid, state.position + 1).revision, 3);
}

it('requires binding events to keep the current provider configuration revision', foldRevision);
