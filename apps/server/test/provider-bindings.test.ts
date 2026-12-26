/** @file Check model choices, provider retirement proposals and projection replay. */

import assert from 'node:assert/strict';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { encodeSession } from '@opencrane/auth/session';
import { createStore } from '@opencrane/authz/client';
import { grantStream, memberAuthorisation } from '@opencrane/authz/members';
import { databases, openfga } from '@opencrane/authz/testing';
import { appendEvent, natsFixture } from '@opencrane/event-store/testing';
import { pgDb } from '@opencrane/projections/postgres';
import { providers, readProviders } from '@opencrane/projections/providers';
import { routines } from '@opencrane/projections/routines';
import { ProjectionRunner } from '@opencrane/projections/runner';
import { rebuildProviderProjection } from '@opencrane/projections/provider-rebuild';
import { createLogger } from '@opencrane/observability';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { providerDefaultHandler } from '@opencrane/models/provider-bindings';
import { providerSecretRef } from '@opencrane/models/providers';
import { providerTurnAdmission } from '@opencrane/models/provider-turns';
import { modelBindingSchema } from '@opencrane/protocol-models-providers/model-usage';
import {
  providerBindingPositionsSchema,
} from '@opencrane/protocol-models-chat-default/setup';
import { testAuthConfig } from '@opencrane/auth/testing/fixtures';
import { messageObjectSchema } from '@opencrane/protocol-json';
import {
  providerChangeReceiptSchema, providerDetailsSchema,
} from '@opencrane/protocol-models-providers/registry';

import { buildServer } from '../src/server.ts';
import { chatModel, chatVerification } from './support/conversations/chat-default.ts';
import type {
  BindingSubmission, ProviderCaller, ProviderFixtureEvent,
} from './models/providers/provider.types.ts';
import { RoutineRecord } from './routines/examples.ts';
import { readBindings, readProviderReceipt } from './support/models/provider-choices.ts';
import {
  AccessCase, AccessRole, ActorId, AssistantKind, GrantResource, HttpMethod, SharedEvent,
} from './conversations/examples.ts';
import { AuditEvent, Principal } from './audit/choices.ts';
import { BindingExample, ProviderEvent, ProviderExample } from './models/providers/examples.ts';
import { IntegrationExample } from './tools/integrations/support/examples.ts';

const dependenciesPath = 'dependencies';
const previewPath = 'dependencies/preview';
const previewAssistant = 'preview';
const unsupportedTarget = 'routine';
const budgetChanged = 'budget.ceiling_set';
const revoked = 'grant.revoked';
const routineHistory = 'routine-*';
const unsupported = 'unsupported';
const retired = 'retired';
const complete = 'complete';
const notAvailable = 'not_available';
const fixtureTimeoutMs = 120_000;
const admissionTimeoutMs = 10_000;
const pageSize = 50;
const maxCandidates = 200;
const extraConnections = 20;
const administrator = { sub: AccessRole.Admin };
const ordinaryMember = { sub: ActorId.Bob };

const text = z.string();
const integer = z.int();
const replacement = z.object({ providerId: text, model: text, revision: integer });
const position = providerBindingPositionsSchema.shape.rows.element.shape.position;
const dependency = modelBindingSchema.extend({ position, replacements: z.array(replacement) });
const routine = z.object({ routineId: text });
const retirement = z.object({
  expectedProviderSequence: integer,
  dependencies: z.array(dependency),
  sources: z.object({ assistants: text, routines: text }),
  choicesValid: z.boolean(),
  canRetire: z.boolean(),
  nextCursor: integer.nullable(),
  routinePosition: integer.nullable(),
  unresolvedRoutines: z.array(routine),
});
type Method = typeof HttpMethod[keyof typeof HttpMethod];
type Dependency = z.infer<typeof dependency>;
type Proposal = {
  expectedProviderSequence: number;
  choices: Array<ReturnType<typeof replacementChoice>>;
};

const config = testAuthConfig({ expectedOrgId: IntegrationExample.Organisation });
let nats: Awaited<ReturnType<typeof natsFixture>>;
let fga: Awaited<ReturnType<typeof openfga>>;
let dbs: Awaited<ReturnType<typeof databases>>;
let binding: Awaited<ReturnType<typeof createStore>>;
let auth: ReturnType<typeof memberAuthorisation>;
let app: ReturnType<typeof buildServer>;
let runner: ProjectionRunner;
let counter = 0;

/** Apply the saved change to permissions unless the case needs a stale reader. */
async function appendAndAuthorise(
  { subject, type, data, apply = true }: ProviderFixtureEvent,
)
{
  const { event: record } = await appendEvent(nats.store, {
    id: `binding-${++counter}`, subject, type, silo: IntegrationExample.Silo, data,
    principal: { kind: Principal.Human, id: AccessRole.Owner },
  });
  if (apply && auth.handler.eventTypes.includes(type)) {
    await auth.handler.handle(record, pgDb(dbs.queue));
  }
}

/** Prepare a provider and the models its administrator has enabled. */
async function connection(providerId: string, verified = true, apply = true)
{
  const common = { providerId, changedBy: AccessRole.Owner };
  await appendAndAuthorise({
    subject: `provider-${providerId}`, type: ProviderEvent.Created,
    data: { ...common, revision: 1, provider: ProviderExample.Service, name: providerId }, apply,
  });
  await appendAndAuthorise({
    subject: `provider-${providerId}`, type: ProviderEvent.KeySaved,
    data: { ...common, revision: 2,
      secretRef: providerSecretRef(IntegrationExample.Silo, providerId, `binding-${counter + 1}`) },
  });
  if (verified) {
    await appendAndAuthorise({
      subject: `provider-${providerId}`, type: ProviderEvent.Verified,
      data: {
        ...common, revision: 2, kind: ProviderExample.Reachability,
        attemptId: 'check', outcome: ProviderExample.Pass,
      },
    });
  }
  await appendAndAuthorise({
    subject: `provider-${providerId}`, type: ProviderEvent.ModelsSelected,
    data: { ...common, revision: 3, models: [chatModel] },
  });
}

/** Start a signed settings service with separate event, permission and projection stores. */
async function initialise()
{
  nats = await natsFixture();
  fga = await openfga();
  dbs = await databases();
  binding = await createStore(fga.apiUrl, IntegrationExample.Silo);
  auth = memberAuthorisation(binding);
  const participants = [
    [AccessRole.Owner, AccessRole.Owner],
    [AccessRole.Admin, AccessRole.Admin],
    [ActorId.Bob, AccessRole.Member],
  ] as const;
  for (const [memberId, role] of participants)
  {
    await appendAndAuthorise({
      subject: `member-${memberId}`, type: SharedEvent.MemberJoined,
      data: { memberId, role,
        email: `${memberId}@example.test`, displayName: memberId, invitationId: 'invite' },
    });
  }
  for (const assistantId of [BindingExample.First, BindingExample.Second]) {
    await appendAndAuthorise({
      subject: `assistant-${assistantId}`, type: SharedEvent.AssistantCreated,
      data: { assistantId, ownerId: ActorId.Bob, kind: AssistantKind.Personal },
    });
  }
  await connection(ProviderExample.Primary);
  await connection(ProviderExample.Secondary);
  await connection('unverified', false);
  await connection('unapplied', true, false);

  /** Use the subject in the signed session as the member seeking permission. */
  function memberId(_silo: string, _issuer: string, sub: string)
  {
    return Promise.resolve(sub);
  }
  const options = { silo: IntegrationExample.Silo, binding, store: nats.store, db: pgDb(dbs.queue),
    feed: { memberId } };
  app = buildServer(config, { providers: options });
  runner = new ProjectionRunner(pgDb(dbs.queue), nats.reader,
    createLogger(BindingExample.Bindings, { level: 'silent' }));
  await runner.initialise(providers);
  await runner.initialise(routines);
}
beforeAll(initialise, fixtureTimeoutMs);

/** Close the server before releasing its stores. */
async function close()
{
  await app?.close();
  await dbs?.close();
  await fga?.close();
  await nats?.close();
}
afterAll(close);

/** Use a signed session to send the command or read its saved result. */
function request(
  method: Method,
  providerId: string = ProviderExample.Primary,
  payload?: BindingSubmission | Proposal | Record<string, never>,
  caller: ProviderCaller = {},
  suffix: string = BindingExample.Bindings,
)
{
  const {
    sub = AccessRole.Owner,
    origin = IntegrationExample.Origin,
    orgId = IntegrationExample.Organisation,
  } = caller;
  const session = { sub, orgId, roles: [AccessRole.Owner], authTime: 1, exp: 2000000000 };
  const cookie = `${config.cookieName}=${encodeSession(config, session)}`;
  const headers = { origin, 'content-type': 'application/json', cookie };
  const options = {
    method, url: `/api/org/providers/${providerId}/${suffix}`, headers,
    ...(payload === undefined ? {} : { payload: JSON.stringify(payload) }),
  };
  return app.inject(options);
}

/** Load the reviewed model choices before changing a selection. */
async function choicesForPrimary()
{
  const reply = await request(HttpMethod.Read);
  return readBindings(reply);
}

/** Read only the selections and replacements currently visible to this caller. */
function loadDependencies(caller: ProviderCaller = {}, path: string = dependenciesPath)
{
  return request(HttpMethod.Read, ProviderExample.Primary, undefined, caller, path);
}

/** Submit a proposed replacement without changing the event log. */
function checkProposal(proposal: Proposal)
{
  return request(HttpMethod.Write, ProviderExample.Primary, proposal, {}, previewPath);
}

/** Bind the proposal to the exact position at which this choice was reviewed. */
function pauseChoice(row: Dependency)
{
  return {
    kind: row.kind, dependantId: row.dependantId, task: row.task,
    expectedBindingSequence: row.position, action: BindingExample.Pause,
  };
}

/** Replace the preview assistant's choice and pause every other dependency. */
function replacementChoice(row: Dependency)
{
  const choice = pauseChoice(row);
  if (!isPreviewDependency(row))
    return choice;
  return {
    ...choice, action: BindingExample.Replace, targetProviderId: ProviderExample.Secondary,
    targetRevision: 3, model: chatModel,
  };
}

/** Start from the reviewed provider position and change only the fields under test. */
async function input(overrides: Partial<BindingSubmission> = {}): Promise<BindingSubmission>
{
  return { commandId: `select-${++counter}`, expectedProviderSequence:
    await nats.store.head(ProviderExample.All), expectedRevision: 3, kind: BindingExample.Assistant,
    dependantId: BindingExample.First, task: BindingExample.Chat, expectedBindingSequence: 0,
    action: BindingExample.Select, model: chatModel, ...overrides };
}

/** Verify that rejected changes leave the event log untouched. */
async function refusalCase(overrides: Partial<BindingSubmission>, providerId: string, code: number)
{
  const before = await nats.store.head();
  const response = await request(HttpMethod.Write, providerId, await input(overrides));
  assert.equal(response.statusCode, code);
  assert.equal(await nats.store.head(), before);
}

it.each([
  [{ expectedRevision: 2 }, ProviderExample.Primary, 409],
  [{ expectedBindingSequence: 99 }, ProviderExample.Primary, 409],
  [{ expectedProviderSequence: 0 }, ProviderExample.Primary, 409],
  [{ model: BindingExample.Alternative }, ProviderExample.Primary, 403],
  [{ model: 'made-up' }, ProviderExample.Primary, 403],
  [{ dependantId: IntegrationExample.Foreign }, ProviderExample.Primary, 403],
  [{ kind: BindingExample.Default, dependantId: IntegrationExample.Foreign }, ProviderExample.Primary, 403],
  [{ kind: unsupportedTarget }, ProviderExample.Primary, 400],
  [{ task: 'other' }, ProviderExample.Primary, 400],
  [{ silo: IntegrationExample.Foreign }, ProviderExample.Primary, 400],
  [{ action: BindingExample.Pause, model: undefined }, ProviderExample.Primary, 409],
  [{}, 'unverified', 403], [{}, 'unapplied', 403], [{}, IntegrationExample.Foreign, 403],
] as const)('refuses unsafe configuration %j on %s', refusalCase);

/** Separate access to read the settings from permission to change them. */
async function deniedRequest(sub: string, origin: string, orgId: string)
{
  const before = await nats.store.head();
  const caller = { sub, origin, orgId };
  const reply = await request(HttpMethod.Write, ProviderExample.Primary, await input(), caller);
  assert.equal(reply.statusCode, 403);
  const read = await request(HttpMethod.Read, ProviderExample.Primary, undefined, caller);
  const trusted = sub === AccessRole.Owner && orgId === IntegrationExample.Organisation;
  assert.equal(read.statusCode, trusted ? 200 : 403);
  assert.equal(await nats.store.head(), before);
}

it.each([[ActorId.Bob, IntegrationExample.Origin, IntegrationExample.Organisation],
  [AccessRole.Owner, 'https://foreign.test', IntegrationExample.Organisation],
  [AccessRole.Owner, IntegrationExample.Origin,
    IntegrationExample.Foreign]])('checks current authority and Origin', deniedRequest);

/** Seed the first verified default once even if the worker receives a later event. */
async function seedsFirstVerified()
{
  let trigger: EventEnvelope | undefined;
  for await (const saved of nats.store.readStream('provider-secondary')) {
    if (saved.event.type === ProviderEvent.ModelsSelected)
      trigger = saved.event;
  }
  assert.ok(trigger, 'Selection fixture was not saved');
  const handler = providerDefaultHandler(nats.store, binding);
  await handler.handle(trigger, pgDb(dbs.queue));
  const saved = await request(HttpMethod.Read);
  const jsonCheck = expect(readBindings(saved));
  const initial = { providerId: ProviderExample.Primary, kind: BindingExample.Default };
  jsonCheck.toMatchObject({ rows: [initial] });
  const position = await nats.store.head();
  await handler.handle(trigger, pgDb(dbs.queue));
  assert.equal(await nats.store.head(), position);
}

it('records the first verified provider once, even when another provider triggers the reaction',
  seedsFirstVerified);

/** Recover a saved command and rebuild the same choices by replay. */
async function savesAndReconciles()
{
  const verification = chatVerification(ProviderExample.Primary);
  await appendAndAuthorise(verification);
  const dependency = await choicesForPrimary();
  const command = await input({ kind: BindingExample.Default, dependantId: IntegrationExample.Silo,
    expectedBindingSequence: dependency.rows[0]?.position ?? 0 });
  const response = await request(HttpMethod.Write, ProviderExample.Primary, command);
  assert.equal(response.statusCode, 200);
  const repeated = await request(HttpMethod.Write, ProviderExample.Primary, command);
  assert.deepEqual(readProviderReceipt(repeated), readProviderReceipt(response));
  assert.equal((await request(HttpMethod.Write, ProviderExample.Primary, { ...command,
    model: BindingExample.Alternative })).statusCode, 409);
  const path = `changes/${command.commandId}`;
  const status = await request(HttpMethod.Read, ProviderExample.Primary, undefined, {}, path);
  const jsonCheck = expect(providerChangeReceiptSchema.parse(status.json()));
  jsonCheck.toMatchObject({ operation: ProviderEvent.BindingSet });
  const dependencies = await request(HttpMethod.Read);
  const jsonCheckAgain = expect(readBindings(dependencies));
  jsonCheckAgain.toMatchObject({ ordinaryCallsAvailable: false,
    rows: [{ kind: BindingExample.Default, assistantCount: 2 }],
      routines: { status: BindingExample.Absent } });
  await runner.run(providers);
  const before = await dbs.queue.query('SELECT * FROM model_bindings');
  await rebuildProviderProjection(pgDb(dbs.queue), nats.reader,
    createLogger('binding-replay', { level: 'silent' }), { verify: true });
  const responseCheckAgain = expect((await dbs.queue.query('SELECT * FROM model_bindings')).rows);
  responseCheckAgain.toEqual(before.rows);
}

it('records the first verified default, recovers its original id and replays without calls',
  savesAndReconciles);

/** Require both connection revisions and exclude paused assistants from the default. */
async function movesAndPauses()
{
  const own = await input();
  const saved = await request(HttpMethod.Write, ProviderExample.Primary, own, administrator);
  assert.equal(saved.statusCode, 200);
  const sequence = readProviderReceipt(saved).sequence;
  await refusalCase({ expectedBindingSequence: sequence }, ProviderExample.Secondary, 409);
  await refusalCase({ expectedBindingSequence: sequence, expectedSourceRevision: 2 },
    ProviderExample.Secondary, 409);
  const move = await input({ expectedBindingSequence: sequence, expectedSourceRevision: 3 });
  const moved = await request(HttpMethod.Write, ProviderExample.Secondary, move);
  assert.equal(moved.statusCode, 200);
  const pause = await input({ expectedBindingSequence: readProviderReceipt(moved).sequence,
    action: BindingExample.Pause, model: undefined });
  assert.equal((await request(HttpMethod.Write, ProviderExample.Secondary, pause)).statusCode, 200);
  const responseCheck = expect(await choicesForPrimary());
  responseCheck.toMatchObject({ rows: [{ assistantCount: 1 }] });
}

it('checks both revisions on a move and keeps paused assistants out of default counts', movesAndPauses);

/** Order competing choices and reject a write once the authority check expires. */
async function racesAndExpires()
{
  const command = await input({ dependantId: BindingExample.Second });
  const appendSpy = vi.spyOn(nats.store, 'append');
  const commands = [request(HttpMethod.Write, ProviderExample.Primary, command),
    request(HttpMethod.Write, ProviderExample.Secondary, command)];
  const responses = await Promise.all(commands);

  /** Compare the HTTP outcomes independently of the order in which the calls finished. */
  function status(response: (typeof responses)[number])
  {
    return response.statusCode;
  }
  const statuses = responses.map(status);
  statuses.sort();
  assert.deepEqual(statuses, [200, 409]);
  const appended = appendSpy.mock.calls[0]?.[0];
  const appendedCheck = expect(appended);
  appendedCheck.toMatchObject({ expectedSubject: ProviderExample.All, historyChecked: true });
  assert.equal(Number.isFinite(appended?.deadline), true);
  appendSpy.mockRestore();
  const expiredCommand = await input();
  const clock = vi.spyOn(performance, 'now');
  clock.mockReturnValue(100);
  const head = nats.store.head.bind(nats.store);
  const headSpy = vi.spyOn(nats.store, 'head');

  /** Advance the test clock once the reader has checked the latest position. */
  async function expireAuthority(subject?: string, deadline?: number)
  {
    const position = await head(subject, deadline);
    if (subject === undefined)
      clock.mockReturnValue(3000);
    return position;
  }
  headSpy.mockImplementation(expireAuthority);
  const late = await request(HttpMethod.Write, ProviderExample.Primary, expiredCommand);
  assert.equal(late.statusCode, 503);
  headSpy.mockRestore();
  clock.mockRestore();
}

it('orders concurrent choices and refuses an expired authority check', racesAndExpires);

/** Remove the administrator before the outstanding preview finishes. */
async function hidesAfterRemoval()
{
  const originalRead = nats.store.readStream.bind(nats.store);
  const started = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();

  /** Hold the assistant history open until the concurrent change is saved. */
  async function* delayedRead(subject: string, from?: number, deadline?: number)
  {
    if (subject === BindingExample.Assistants) {
      started.resolve();
      await release.promise;
    }
    yield* originalRead(subject, from, deadline);
  }
  const spy = vi.spyOn(nats.store, 'readStream');
  spy.mockImplementation(delayedRead);
  const late = loadDependencies(administrator);
  await started.promise;
  await appendAndAuthorise({
    subject: 'member-admin', type: AuditEvent.Removed,
    data: { memberId: AccessRole.Admin, removedBy: AccessRole.Owner }, apply: false,
  });
  release.resolve();
  assert.equal((await late).statusCode, 403);
  spy.mockRestore();
  await deniedRequest(AccessRole.Admin, IntegrationExample.Origin, IntegrationExample.Organisation);
}

it('refuses a departed admin even before IAM catches up', hidesAfterRemoval);

/** Check the complete proposal and refuse incomplete, duplicate or stale choices. */
async function previewsRetirementWithoutChangingHistory()
{
  const saved = await choicesForPrimary();

  /** Find a model choice that applies to the whole installation. */
  function isDefault(row: (typeof saved.rows)[number])
  {
    return row.kind === BindingExample.Default;
  }
  if (!saved.rows.some(isDefault)) {
    const verification = chatVerification(ProviderExample.Primary);
    await appendAndAuthorise(verification);
    const defaultChoice = await input({ kind: BindingExample.Default,
      dependantId: IntegrationExample.Silo });
    const choice = await request(HttpMethod.Write, ProviderExample.Primary, defaultChoice);
    assert.equal(choice.statusCode, 200);
  }
  await appendAndAuthorise({
    subject: 'assistant-preview', type: SharedEvent.AssistantCreated,
    data: { assistantId: previewAssistant, ownerId: ActorId.Bob, kind: AssistantKind.Personal },
  });
  const ownChoice = await input({ dependantId: previewAssistant });
  assert.equal((await request(HttpMethod.Write, ProviderExample.Primary, ownChoice)).statusCode, 200);
  const before = await nats.store.head();
  const response = await loadDependencies();
  assert.equal(response.statusCode, 200);
  const preview = retirement.parse(response.json());
  const previewCheck = expect(preview);
  previewCheck.toMatchObject({ canRetire: false,
    sources: { assistants: complete, routines: complete } });
  const dependenciesCheck = expect(preview.dependencies);
  dependenciesCheck.toEqual(expect.arrayContaining([
    expect.objectContaining({ kind: BindingExample.Default, dependantId: IntegrationExample.Silo,
      task: BindingExample.Chat }),
    expect.objectContaining({ kind: BindingExample.Assistant, dependantId: previewAssistant,
      task: BindingExample.Chat }),
  ]));
  assert.equal((await loadDependencies(ordinaryMember)).statusCode, 403);
  const choices = preview.dependencies.map(pauseChoice);
  const position = await nats.store.head(ProviderExample.All);
  const proposed = { expectedProviderSequence: position, choices };
  const valid = await checkProposal(proposed);
  assert.equal(valid.statusCode, 200);
  const jsonCheck = expect(retirement.parse(valid.json()));
  jsonCheck.toMatchObject({ choicesValid: true, canRetire: false });
  const incomplete = { ...proposed, choices: choices.slice(1) };
  assert.equal((await checkProposal(incomplete)).statusCode, 409);
  const firstChoice = choices[0];
  assert.ok(firstChoice);
  const duplicate = { ...proposed, choices: [...choices, firstChoice] };
  assert.equal((await checkProposal(duplicate)).statusCode, 409);
  const stale = { ...proposed, expectedProviderSequence: position - 1 };
  assert.equal((await checkProposal(stale)).statusCode, 409);
  assert.equal(await nats.store.head(), before);
}

it('shows exact saved dependencies only to a current admin without saving an event',
  previewsRetirementWithoutChangingHistory);

/** Find the assistant that can switch to another provider. */
function isPreviewDependency(row: Pick<Dependency, 'dependantId'>)
{
  return row.dependantId === previewAssistant;
}

/** Give the assistant and its owner permission to use the alternative model. */
async function prepareReplacementGrants()
{
  const saved = await choicesForPrimary();
  if (!saved.rows.some(isPreviewDependency)) {
    await appendAndAuthorise({
      subject: 'assistant-preview', type: SharedEvent.AssistantCreated,
      data: { assistantId: previewAssistant, ownerId: ActorId.Bob, kind: AssistantKind.Personal },
    });
    const choice = await input({ dependantId: previewAssistant });
    assert.equal((await request(HttpMethod.Write, ProviderExample.Primary, choice)).statusCode, 200);
  }
  const subject = grantStream(GrantResource.Model, chatModel);
  for (const [granteeKind, granteeId] of [[AccessRole.Member, ActorId.Bob], [BindingExample.Assistant,
    previewAssistant]]) {
    await appendAndAuthorise({
      subject, type: SharedEvent.GrantGiven,
      data: { resourceType: GrantResource.Model, resourceId: chatModel,
        granteeKind, granteeId, grantedBy: AccessRole.Owner },
    });
  }
  await appendAndAuthorise({
    subject: 'provider-secondary', type: ProviderEvent.Verified,
    data: {
      providerId: ProviderExample.Secondary, changedBy: AccessRole.Owner, revision: 3,
      kind: ProviderExample.Reachability, attemptId: 'retest', outcome: ProviderExample.Pass,
    },
  });
  return subject;
}

/** Require both spending limits and current grants for a replacement. */
async function checksLiveReplacementGrants()
{
  const subject = await prepareReplacementGrants();
  const withoutPayer = await loadDependencies();
  const missingPayer = retirement.parse(withoutPayer.json());
  const missingPayerRows = missingPayer.dependencies;
  const missingPayerChoice = missingPayerRows.find(isPreviewDependency);
  const replacementsCheck = expect(missingPayerChoice?.replacements);
  replacementsCheck.toEqual([]);
  const missingPayerProposal = { expectedProviderSequence: missingPayer.expectedProviderSequence,
    choices: missingPayerRows.map(replacementChoice) };
  assert.equal((await checkProposal(missingPayerProposal)).statusCode, 409);
  await appendAndAuthorise({
    subject: 'budget-acme', type: budgetChanged,
    data: {
      scope: AccessCase.Global, dailyCeilingCents: 0, ceilingCents: 0,
      setBy: AccessRole.Owner, defaultPayingGroupId: AssistantKind.Personal,
    },
  });
  const withoutBudget = await loadDependencies();
  const unbudgeted = retirement.parse(withoutBudget.json());
  const unbudgetedRows = unbudgeted.dependencies;
  const unbudgetedChoice = unbudgetedRows.find(isPreviewDependency);
  const replacementsCheckAgain = expect(unbudgetedChoice?.replacements);
  replacementsCheckAgain.toEqual([]);
  const unbudgetedProposal = { expectedProviderSequence: unbudgeted.expectedProviderSequence,
    choices: unbudgetedRows.map(replacementChoice) };
  assert.equal((await checkProposal(unbudgetedProposal)).statusCode, 409);
  await appendAndAuthorise({
    subject: 'budget-acme', type: budgetChanged,
    data: {
      scope: AccessCase.Global, dailyCeilingCents: 2000, ceilingCents: 20000,
      setBy: AccessRole.Owner, defaultPayingGroupId: AssistantKind.Personal,
    },
  });
  const response = await loadDependencies();
  assert.equal(response.statusCode, 200);
  const preview = retirement.parse(response.json());
  const own = preview.dependencies.find(isPreviewDependency);
  const replacements = expect(own?.replacements);
  replacements.toContainEqual({ providerId: ProviderExample.Secondary, revision: 3,
    model: chatModel });
  const choices = preview.dependencies.map(replacementChoice);
  const proposed = { expectedProviderSequence: preview.expectedProviderSequence, choices };
  const submitted = await checkProposal(proposed);
  const responseCheck = expect(retirement.parse(submitted.json()));
  responseCheck.toMatchObject({ choicesValid: true, canRetire: false });
  await appendAndAuthorise({
    subject, type: revoked,
    data: { resourceType: GrantResource.Model, resourceId: chatModel,
      granteeKind: BindingExample.Assistant, granteeId: previewAssistant, revokedBy: AccessRole.Owner },
  });
  assert.equal((await checkProposal(proposed)).statusCode, 409);
}

it('checks saved model grants before offering and accepting a replacement',
  checksLiveReplacementGrants);

/** Invalidate a proposal when a routine appears after the first check. */
async function refusesRoutineCreatedDuringPreparation()
{
  const before = await loadDependencies();
  const preview = retirement.parse(before.json());
  const choices = preview.dependencies.map(pauseChoice);
  const proposal = { expectedProviderSequence: preview.expectedProviderSequence, choices };
  const originalRead = nats.store.readStream.bind(nats.store);
  const originalHead = nats.store.head.bind(nats.store);
  let routineHeads = 0;
  const checked = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();

  /** Hold the assistant history open until the concurrent change is saved. */
  async function* delayedRead(subject: string, from?: number, deadline?: number)
  {
    if (subject === BindingExample.Assistants)
      await release.promise;
    yield* originalRead(subject, from, deadline);
  }

  /** Signal when the reader has finished checking the routine history. */
  async function observedHead(subject?: string, deadline?: number)
  {
    const position = await originalHead(subject, deadline);
    if (subject === routineHistory && ++routineHeads === 2)
      checked.resolve();
    return position;
  }
  const readSpy = vi.spyOn(nats.store, 'readStream');
  readSpy.mockImplementation(delayedRead);
  const headSpy = vi.spyOn(nats.store, 'head');
  headSpy.mockImplementation(observedHead);
  try {
    const pending = checkProposal(proposal);
    await checked.promise;
    await appendAndAuthorise({
      subject: 'routine-during-preview', type: RoutineRecord.Paused,
      data: { routineId: 'during-preview', pausedBy: AccessRole.Owner },
    });
    await runner.run(routines);
    release.resolve();
    assert.equal((await pending).statusCode, 409);
  } finally {
    release.resolve();
    readSpy.mockRestore();
    headSpy.mockRestore();
  }
}

it('rejects a proposal when a routine appears during preparation',
  refusesRoutineCreatedDuringPreparation);

/** Use both saved positions to fetch distinct pages of affected assistants. */
async function pagesStableDependencies()
{
  for (let index = 0; index <= pageSize; index++) {
    const assistantId = `page-${index}`;
    await appendAndAuthorise({
      subject: `assistant-${assistantId}`, type: SharedEvent.AssistantCreated,
      data: { assistantId, ownerId: ActorId.Bob, kind: AssistantKind.Personal },
    });
    await appendAndAuthorise({
      subject: 'provider-primary', type: ProviderEvent.BindingSet,
      data: {
        providerId: ProviderExample.Primary, revision: 3, changedBy: AccessRole.Owner,
        kind: BindingExample.Assistant, dependantId: assistantId, task: BindingExample.Chat,
        expectedProviderSequence: await nats.store.head(ProviderExample.All),
        previousBindingSequence: 0, state: BindingExample.Active, model: chatModel,
      },
    });
  }
  const first = await loadDependencies();
  const page = retirement.parse(first.json());
  assert.equal(page.dependencies.length, pageSize);
  assert.notEqual(page.nextCursor, null);
  assert.notEqual(page.routinePosition, null);
  const query = `dependencies?after=${page.nextCursor}&expectedProviderSequence=` +
    `${page.expectedProviderSequence}&expectedRoutinePosition=${page.routinePosition}`;
  const second = await loadDependencies({}, query);
  assert.equal(second.statusCode, 200);
  const secondPage = retirement.parse(second.json());
  const firstIds = new Set<string>();
  for (const row of page.dependencies)
    firstIds.add(row.dependantId);
  for (const row of secondPage.dependencies)
    assert.equal(firstIds.has(row.dependantId), false);
  const staleQuery = query.replace(`expectedProviderSequence=${page.expectedProviderSequence}`,
    `expectedProviderSequence=${page.expectedProviderSequence - 1}`);
  assert.equal((await loadDependencies({}, staleQuery)).statusCode, 409);
}

it('returns bounded pages tied to the saved provider and routine positions',
  pagesStableDependencies, fixtureTimeoutMs);

/** Distinguish missing routine data from a saved but unsupported routine. */
async function routineGaps()
{
  await dbs.queue.query("DELETE FROM projection_checkpoints WHERE name = 'routines'");
  assert.equal((await request(HttpMethod.Read)).statusCode, 503);
  const lag = await loadDependencies();
  const jsonCheck = expect(retirement.parse(lag.json()));
  jsonCheck.toMatchObject({ sources: { routines: BindingExample.Unavailable },
    canRetire: false });
  await runner.initialise(routines);
  await appendAndAuthorise({
    subject: 'routine-old', type: RoutineRecord.Paused, data: { routineId: 'old',
      pausedBy: AccessRole.Owner },
  });
  assert.equal((await request(HttpMethod.Read)).statusCode, 503);
  await runner.run(routines);
  const responseCheck = expect(await choicesForPrimary());
  responseCheck.toMatchObject({ routines: { status: unsupported } });
  const old = await loadDependencies();
  const jsonCheckAgain = expect(retirement.parse(old.json()));
  jsonCheckAgain.toMatchObject({ sources: { routines: notAvailable },
    unresolvedRoutines: [{ routineId: 'during-preview' }, { routineId: 'old' }],
    canRetire: false });
}

it('reports projection failure and legacy routine history without invented counts', routineGaps);

/** Rebuild managed settings with the original key and verification details. */
async function replaysRecordedSwitchOn()
{
  const db = pgDb(dbs.queue);
  await runner.run(providers);
  const before = (await readProviders(db, IntegrationExample.Silo, ProviderExample.Primary))[0];
  if (!before)
    throw new Error('Missing fixture provider');
  const expectedProviderSequence = await nats.store.head(ProviderExample.All);
  await appendAndAuthorise({
    subject: 'budget-acme', type: ProviderEvent.Enabled,
    data: {
      providerId: ProviderExample.Primary, revision: before.revision, changedBy: AccessRole.Owner,
      expectedProviderSequence,
    },
  });
  await runner.run(providers);
  const saved = await readProviders(db, IntegrationExample.Silo, ProviderExample.Primary);
  const responseCheck = expect(saved[0]);
  responseCheck.toMatchObject({
    ...before, position: await nats.store.head('provider-primary'), managedCallsEnabled: true,
  });
  const logger = createLogger('switch-replay', { level: 'silent' });
  await rebuildProviderProjection(db, nats.reader, logger, { verify: true });
  const readProvidersCheck = expect(await readProviders(db, IntegrationExample.Silo,
    ProviderExample.Primary));
  readProvidersCheck.toEqual(saved);
}

it('rebuilds the recorded switch-on without changing keys, models or verification',
  replaysRecordedSwitchOn);

/** Keep the replacement choice after replay without calling the provider. */
async function replaysRetiredBindings()
{
  const source = 'retirement-source';
  const common = { providerId: source, changedBy: AccessRole.Owner };
  await appendAndAuthorise({
    subject: `provider-${source}`, type: ProviderEvent.Created,
    data: {
      ...common, revision: 1, provider: ProviderExample.Service, name: 'Retirement source',
    },
  });
  await appendAndAuthorise({
    subject: `provider-${source}`, type: ProviderEvent.KeySaved,
    data: {
      ...common, revision: 2,
      secretRef: providerSecretRef(IntegrationExample.Silo, source, 'source-key'),
    },
  });
  await appendAndAuthorise({
    subject: `provider-${source}`, type: ProviderEvent.ModelsSelected,
    data: {
      ...common, revision: 3, models: [chatModel],
    },
  });
  await appendAndAuthorise({
    subject: `provider-${source}`, type: ProviderEvent.BindingSet,
    data: {
      ...common, revision: 3, kind: BindingExample.Assistant, dependantId: BindingExample.First,
        task: BindingExample.Chat,
      expectedProviderSequence: 0, previousBindingSequence: 0,
      state: BindingExample.Active, model: chatModel,
    },
  });
  const bindingPosition = await nats.store.head(`provider-${source}`);
  const choices = [{ kind: BindingExample.Assistant, dependantId: BindingExample.First,
    task: BindingExample.Chat,
    old: { providerId: source, model: chatModel, state: BindingExample.Active,
      bindingSequence: bindingPosition },
    next: { state: BindingExample.Active, providerId: ProviderExample.Secondary, model: chatModel,
      revision: 3 } }];
  await appendAndAuthorise({
    subject: `provider-${source}`, type: ProviderEvent.Retired,
    data: {
      ...common, revision: 3, expectedProviderSequence: bindingPosition, choices,
    },
  });
  const admission = await providerTurnAdmission(
    nats.store, IntegrationExample.Silo, BindingExample.First,
    performance.now() + admissionTimeoutMs);
  const choiceCheck = expect(admission.choice);
  choiceCheck.toMatchObject({ providerId: ProviderExample.Secondary,
    model: chatModel, state: BindingExample.Active });
  await appendAndAuthorise({
    subject: `provider-${source}`, type: ProviderEvent.Verified,
    data: {
      ...common, revision: 3, kind: ProviderExample.Reachability, attemptId: 'late-check',
      outcome: ProviderExample.Pass,
    },
  });
  await runner.run(providers);
  const before = await dbs.queue.query('SELECT * FROM model_bindings WHERE silo = $1 AND '
    + 'dependant_id = $2', [IntegrationExample.Silo, BindingExample.First]);
  const responseCheck = expect(before.rows[0]);
  responseCheck.toMatchObject({ state: { providerId: ProviderExample.Secondary,
    state: BindingExample.Active, model: chatModel } });
  const responseCheckAgain = expect((await readProviders(pgDb(dbs.queue), IntegrationExample.Silo,
    source))[0]);
  responseCheckAgain.toMatchObject({
    retired: { revision: 3, choices },
  });
  const logger = createLogger('retirement-replay', { level: 'silent' });
  const providerCall = vi.spyOn(globalThis, 'fetch');
  try {
    await rebuildProviderProjection(pgDb(dbs.queue), nats.reader, logger, { verify: true });
    const providerCallCheck = expect(providerCall);
    providerCallCheck.not.toHaveBeenCalled();
  } finally {
    providerCall.mockRestore();
  }
  const after = await dbs.queue.query('SELECT * FROM model_bindings WHERE silo = $1 AND '
    + 'dependant_id = $2', [IntegrationExample.Silo, BindingExample.First]);
  const rowsCheck = expect(after.rows);
  rowsCheck.toEqual(before.rows);
  const session = {
    sub: AccessRole.Owner, orgId: IntegrationExample.Organisation, roles: [AccessRole.Owner],
    authTime: 1, exp: 2000000000 };
  const detail = await app.inject({ method: HttpMethod.Read, url: `/api/org/providers/${source}`,
    headers: { cookie: `${config.cookieName}=${encodeSession(config, session)}` } });
  const details = messageObjectSchema.parse(detail.json());
  providerDetailsSchema.parse(details);
  const jsonCheck = expect(details);
  jsonCheck.toMatchObject({ rows: [{ name: 'Retirement source', status: retired,
    retired: { choices } }] });
  const bodyCheck = expect(detail.body);
  bodyCheck.not.toContain('secret:provider-');
  assert.equal((await request(HttpMethod.Write, source, {}, {}, 'retire'))
    .statusCode, 404);
}

it('replays retirement choices without opening the mutation route', replaysRetiredBindings);

/** Stop enumerating replacement models once the preview reaches its limit. */
async function boundsReplacementPreparation()
{
  const candidateModels = [
    chatModel, 'gpt-6-astra', BindingExample.Alternative, 'gpt-6-sol',
    'gpt-5.6-sol', 'gpt-5.6-terra', 'gpt-5.6-luna', 'gpt-5.5',
    'gpt-5.5-pro', 'gpt-5.4', 'gpt-5.4-pro',
  ];
  for (let index = 0; index < extraConnections; index++) {
    const providerId = `extra-${index}`;
    const subject = `provider-${providerId}`;
    const common = { providerId, changedBy: AccessRole.Owner };
    await appendAndAuthorise({
      subject, type: ProviderEvent.Created,
      data: { ...common, revision: 1, provider: ProviderExample.Service, name: providerId },
    });
    await appendAndAuthorise({
      subject, type: ProviderEvent.KeySaved,
      data: { ...common, revision: 2,
        secretRef: providerSecretRef(IntegrationExample.Silo, providerId, `binding-${counter + 1}`) },
    });
    await appendAndAuthorise({
      subject, type: ProviderEvent.ModelsSelected,
      data: { ...common, revision: 3, models: candidateModels },
    });
    await appendAndAuthorise({
      subject, type: ProviderEvent.Verified,
      data: {
        ...common, revision: 3, kind: ProviderExample.Reachability, attemptId: 'check',
          outcome: ProviderExample.Pass,
      },
    });
  }
  const response = await loadDependencies();
  assert.equal(response.statusCode, 200);
  const preview = retirement.parse(response.json());
  assert.equal(preview.sources.assistants, BindingExample.Unavailable);
  let candidates = 0;
  for (const row of preview.dependencies)
    candidates += row.replacements.length;
  assert.ok(candidates <= maxCandidates);
}

it('bounds replacement work and reports incomplete candidate checks',
  boundsReplacementPreparation, fixtureTimeoutMs);
