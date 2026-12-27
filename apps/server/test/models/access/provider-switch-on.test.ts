/** @file Check that a switch to managed calls cannot skip an unresolved hold or repeat a charge. */

import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';

import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { encodeSession } from '@opencrane/auth/session';
import { testAuthConfig } from '@opencrane/auth/testing/fixtures';
import { budgets } from '@opencrane/budgets-accounting';
import { readBudget } from '@opencrane/budgets-pages';
import { totals } from '@opencrane/budgets-replay/totals';
import { localUsageReporter } from '@opencrane/budgets-settlement/usage';
import { turnCommand } from '@opencrane/computers-lifecycle/turns';
import { history } from '@opencrane/event-store/event-history';
import { createEventStore } from '@opencrane/event-store/jetstream';
import { event } from '@opencrane/event-store/testing';
import type { providerBindingSchema } from '@opencrane/events-models-providers';
import { parseEventByType } from '@opencrane/events/parse';
import { priceTableId } from '@opencrane/models-pricing';
import { BudgetActor } from '@opencrane/models/budget-actor';
import { ingestUsage } from '@opencrane/models/gateway';
import { managedProviderCallsEnabled } from '@opencrane/models/provider-turns';
import { providerCommand, providerSecretRef } from '@opencrane/models/providers';
import { readEffect, resolveEffect } from '@opencrane/models/reconciliation';
import { fixture } from '@opencrane/models/testing';
import { providerDrainStatusSchema } from '@opencrane/protocol-models-chat-default';
import type { ProviderSwitchOnCommand } from '@opencrane/protocol-models-chat-default/types';

import { buildServer } from '../../../src/server.ts';
import {
  AccessCase, AccessRole, ActorId, HttpMethod, MessageField, SharedEvent, WorkStatus,
} from '../../conversations/examples.ts';
import { readProviderReceipt } from '../../support/models/provider-choices.ts';
import { VerificationExample } from '../../support/models/providers/examples.ts';
import { BindingExample, ProviderEvent, ProviderExample } from '../providers/examples.ts';
import type { ProviderCaller } from '../providers/provider.types.ts';

type BindingPatch = Partial<z.infer<typeof providerBindingSchema>>;
type SwitchPatch = Partial<ProviderSwitchOnCommand>;
type Receipt = ReturnType<typeof readProviderReceipt>;

const setupTimeoutMs = 120_000;
const historyTimeoutMs = 10_000;
const callContextDigest = 'a'.repeat(64);
const requestBodyDigest = 'b'.repeat(64);

/** Fix the installation, default model and legacy turn used before any changes. */
const Example = {
  AssistantId: 'assistant',
  ComputerId: 'computer',
  ConversationId: 'conversation',
  Silo: 'test',
  LegacyTurn: 'legacy',
  LegacyThread: 'legacy-thread',
  OtherProvider: 'other',
  NewModel: 'gpt-6.1-sol',
  UnlistedModel: 'unknown',
  MissingChange: 'not_found',
  ChoicePath: 'switch-on',
  DrainPath: 'drain',
  AlternateOrigin: 'https://forged.test',
} as const;

/** Choose the configuration or membership change introduced while reading the command. */
const Scenario = {
  MissingKey: 'missing key',
  MissingReachability: 'missing reachability',
  DisabledModel: 'disabled model',
  CancelDrain: 'cancel',
  ClosedTurn: 'closed',
  ClaimedTurn: 'claimed',
  PauseMessage: 'Paused by an administrator',
  ExpiredHold: 'expired',
  AnotherOrigin: 'origin',
  AnotherSilo: 'silo',
  Departed: 'departed',
  Revoked: 'revoked',
  RaceReservation: 'reservation',
  RaceSwitch: 'switch',
} as const;

/** Keep settlement reports and charges independent of the choices in the running service. */
const Spending = {
  Unconfirmed: 'unknown',
  Settlement: 'settlement',
  Release: 'release',
  Dispatched: 'dispatched',
  Allowed: 'allow',
  ModelRoute: 'model',
  ModelAllowed: 'model_allowed',
  FreeTool: 'mcp-zero-cost',
  NoCharge: 'zero',
  ReleasedHold: 'released',
  DispatchReceipt: 'dispatch_record',
  PayingGroup: 'paying_group',
  TransportFailure: 'transport_failure',
  OutcomeUnknown: 'outcome_unknown',
  Settled: 'budget.settled',
} as const;

/** Read and write the saved facts of the same installation for each comparison. */
const History = {
  AllComputers: 'computer-*',
  AssistantComputer: 'computer-assistant',
  BudgetStream: 'budget-test',
  PrimaryStream: 'provider-primary',
  OtherStream: 'provider-other',
  AliceStream: 'member-alice',
  OwnerRemoved: 'member.removed',
  ComputerLost: 'computer.lost',
  Recorded: 'decision.recorded',
  Expired: 'budget.reservation_expired',
} as const;
const refusedReply = z.strictObject({ status: z.literal(ProviderExample.Refused) });
const missingReply = z.strictObject({ status: z.literal(Example.MissingChange) });

const config = testAuthConfig({ expectedOrgId: VerificationExample.Organisation });
let setup: Awaited<ReturnType<typeof fixture>>;
let app: ReturnType<typeof buildServer>;
let counter = 0;
const provider = { providerId: ProviderExample.Primary, revision: 3, changedBy: ActorId.Alice };
const turn = {
  assistantId: Example.AssistantId, computerId: Example.ComputerId,
  conversationId: Example.ConversationId,
  turnId: Example.LegacyTurn, threadId: Example.LegacyThread, requesterId: ActorId.Alice,
  task: BindingExample.Chat };

async function choice(patch: BindingPatch = {}, automatic = false)
{
  const data = {
    ...provider, kind: BindingExample.Default, dependantId: Example.Silo, task: BindingExample.Chat,
    state: BindingExample.Active, model: BindingExample.Alternative, expectedProviderSequence: 0,
    previousBindingSequence: 0, ...patch };
  const record = { ...event(`choice-${++counter}`, `provider-${String(data.providerId)}`),
    type: ProviderEvent.BindingSet, data };
  if (automatic) {
    record.commandId = 'system:seed-provider-default';
  }
  await setup.nats.seed([record]);
}

async function drain(draining = true)
{
  const data = { ...provider, draining, expectedProviderSequence: 0, expectedDrainSequence: 0 };
  await setup.append(History.PrimaryStream, ProviderEvent.DrainChanged, data);
}

async function initialise(withDefault = true)
{
  setup = undefined!;
  app = undefined!;
  setup = await fixture();
  await setup.append(History.AssistantComputer, SharedEvent.ComputerClosed,
    { ...turn, turnId: 'turn', status: WorkStatus.Completed });
  const created = await setup.append(History.PrimaryStream, ProviderEvent.Created,
    { ...provider, revision: 1, provider: ProviderExample.Service, name: 'Primary' });
  await setup.auth.handler.handle(created, setup.db);
  const key = {
    action: VerificationExample.Key, providerId: ProviderExample.Primary,
      commandId: 'saved-key', expectedRevision: 1,
    secretRef: providerSecretRef(Example.Silo, ProviderExample.Primary, 'saved-key') };
  await providerCommand(setup.nats.store, setup.binding, ActorId.Alice, key);
  await setup.append(History.PrimaryStream, ProviderEvent.Verified,
    { ...provider, revision: 2, kind: ProviderExample.Reachability,
      attemptId: 'check', outcome: ProviderExample.Pass });
  await setup.append(History.PrimaryStream, ProviderEvent.ModelsSelected,
    { ...provider, models: [BindingExample.Alternative, Example.NewModel] });
  if (withDefault) {
    await choice();
  }
  await drain();
  buildApp();
}

function unusedCustody()
{
  return Promise.reject<never>(new Error('Unexpected custody access'));
}
const secrets = { read: vi.fn(unusedCustody), save: vi.fn(unusedCustody),
  remove: vi.fn(unusedCustody) };

function buildApp()
{
  function memberId(_silo: string, _issuer: string, sub: string)
  {
    return Promise.resolve(sub);
  }
  const options = { silo: Example.Silo, binding: setup.binding, store: setup.nats.store,
    db: setup.db, feed: { memberId }, secrets };
  app = buildServer(config, { providers: options });
}

async function initialFixture()
{
  await initialise();
}
beforeEach(initialFixture, setupTimeoutMs);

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
afterEach(close);
/** Keep the administrator's reviewed request and signed caller on the same connection. */
function request(
  payload?: ProviderSwitchOnCommand,
  suffix: string = Example.ChoicePath,
  caller: ProviderCaller = {},
)
{
  const {
    sub = ActorId.Alice,
    origin = VerificationExample.Origin,
    orgId = VerificationExample.Organisation,
  } = caller;
  const session = { sub, orgId, roles: [AccessRole.Owner], authTime: 1, exp: 2000000000 };
  const token = encodeSession(config, session);
  const cookie = `${config.cookieName}=${token}`;
  const headers = { origin, 'content-type': 'application/json', cookie };
  const method = payload === undefined ? HttpMethod.Read : HttpMethod.Write;
  const url = `/api/org/providers/${ProviderExample.Primary}/${suffix}`;
  const options = {
    method,
    url,
    headers,
    ...(payload === undefined ? {} : { payload: JSON.stringify(payload) }),
  };
  return app.inject(options);
}

/** Check that switch-on enables managed calls and ends the pause on new turns. */
async function checkEnabled()
{
  const response = await request(undefined, Example.DrainPath);
  const result = providerDrainStatusSchema.parse(response.json());
  assert.equal(result.enabled, true);
  assert.equal(result.draining, false);
}

/** Require a later status read to include all fields of the original receipt. */
async function sameReceipt(path: string, saved: Receipt)
{
  const result = await request(undefined, path);
  const check = expect(readProviderReceipt(result));
  check.toMatchObject(saved);
}

async function input(patch: SwitchPatch = {})
{
  const status = await request(undefined, Example.DrainPath);
  return { commandId: `switch-${++counter}`, expectedRevision: 3,
    expectedProviderSequence: await setup.nats.store.head(ProviderExample.All),
    expectedDrainSequence: providerDrainStatusSchema.parse(status.json()).sequence, ...patch };
}

async function refused(code: number, patch: SwitchPatch = {})
{
  const command = await input(patch);
  const before = await setup.nats.store.head();
  assert.equal((await request(command)).statusCode, code);
  assert.equal(await setup.nats.store.head(), before);
}
/** Reject malformed settings after access checks and before reading provider history. */
async function rejectsMalformedSwitchOn()
{
  const command = await input();
  await setup.stopDispatch();
  const before = await setup.nats.store.head();
  const head = vi.spyOn(setup.nats.store, 'head');
  try
  {
    const invalid = [
      { ...command, commandId: 'not an id' },
      { ...command, expectedRevision: 0 },
      { ...command, expectedProviderSequence: 1.5 },
      { ...command, expectedDrainSequence: -1 },
      { ...command, extra: true },
    ];
    for (const body of invalid)
    {
      const response = await request(body);
      assert.equal(response.statusCode, 400);
      refusedReply.parse(response.json());
    }
    const origin = Example.AlternateOrigin;
    const other = { sub: ActorId.Alice, origin };
    const forged = await request(invalid[0], Example.ChoicePath, other);
    assert.equal(forged.statusCode, 403);
    assert.equal(head.mock.calls.length, 0);
  }
  finally
  {
    head.mockRestore();
  }
  assert.equal(await setup.nats.store.head(), before);
}

it('checks switch-on request origin before validating the command', rejectsMalformedSwitchOn);

async function stale(patch: SwitchPatch)
{
  await refused(409, patch);
}
const staleCommands = [
  { expectedRevision: 2 }, { expectedProviderSequence: 0 },
  { expectedDrainSequence: 0 }, { commandId: 'saved-key' },
];
it.each(staleCommands)('refuses stale input %j without saving', stale);

async function noDrain()
{
  await drain(false);
  await refused(403);
}
it('requires an active drain', noDrain);

async function missingDefault()
{
  await close();
  await initialise(false);
  await refused(403);
}
it('requires a saved silo default', missingDefault);

async function invalidDefault(patch: BindingPatch, automatic: boolean)
{
  if (patch.providerId === Example.OtherProvider) {
    await setup.append(History.OtherStream, ProviderEvent.Created, {
      providerId: Example.OtherProvider, revision: 1,
      changedBy: ActorId.Alice, provider: ProviderExample.Service, name: 'Other' });
    patch = { ...patch, revision: 1 };
  }
  await choice(patch, automatic);
  await refused(403);
}
it.each([[{ state: BindingExample.Paused, reason: Scenario.PauseMessage }, false], [{}, true],
  [{ providerId: Example.OtherProvider }, false], [{ model: Example.UnlistedModel },
    false]] as const)(
  'refuses an unsuitable or automatic default %j', invalidDefault);

async function invalidConnection(kind: string)
{
  const created = { providerId: Example.OtherProvider,
    revision: 1, changedBy: ActorId.Alice,
    provider: ProviderExample.Service, name: 'Other' };
  await setup.append(History.OtherStream, ProviderEvent.Created, created);
  if (kind !== Scenario.MissingKey) {
    await setup.append(History.OtherStream, ProviderEvent.KeySaved, {
      providerId: Example.OtherProvider, changedBy: ActorId.Alice,
      revision: 2, secretRef: providerSecretRef(Example.Silo, Example.OtherProvider, 'saved') });
  }
  if (kind === Scenario.DisabledModel) {
    await setup.append(History.OtherStream, ProviderEvent.Verified, {
      providerId: Example.OtherProvider, revision: 2, changedBy: ActorId.Alice,
        kind: ProviderExample.Reachability,
      attemptId: 'check', outcome: ProviderExample.Pass,
    });
  }
  await choice({ providerId: Example.OtherProvider, revision: kind === Scenario.MissingKey ? 1 : 2,
    kind: BindingExample.Assistant, dependantId: Example.AssistantId });
  await refused(403);
}
const invalidConnections = [
  Scenario.MissingKey, Scenario.MissingReachability, Scenario.DisabledModel,
];
it.each(invalidConnections)('refuses active bindings with %s', invalidConnection);

async function legacy(end: string)
{
  await setup.append(History.AssistantComputer, SharedEvent.ComputerStarted, turn);
  await refused(403);
  if (end === Scenario.ClosedTurn) {
    const closed = { ...turn, status: WorkStatus.Completed };
  await setup.append(History.AssistantComputer, SharedEvent.ComputerClosed, closed);
  } else {
    const data = { assistantId: Example.AssistantId, computerId: Example.ComputerId,
      ...(end === Scenario.ClaimedTurn ? { tokenId: 'token:replacement', generation: 2 } : {}) };
    await setup.append(History.AssistantComputer, `computer.${end}`, data);
  }
  assert.equal((await request(await input())).statusCode, 200);
}
it.each([Scenario.ClosedTurn, 'lost', 'retired',
  Scenario.ClaimedTurn])('waits for legacy work to be %s', legacy);

async function openHoldAfterLoss()
{
  await setup.append(History.AssistantComputer, SharedEvent.ComputerStarted, turn);
  const call = { model: BindingExample.Alternative, priceTableId, payingGroupId: AccessCase.Sales,
    assistantId: Example.AssistantId, computerId: Example.ComputerId,
    conversationId: Example.ConversationId,
    turnId: Example.LegacyTurn, threadId: Example.LegacyThread, requesterId: ActorId.Alice,
    contextDigest: callContextDigest, requestId: 'held-call' };
  const reservationId = await setup.actor.beginCall(call);
  await setup.append(History.AssistantComputer, History.ComputerLost,
    { assistantId: Example.AssistantId, computerId: Example.ComputerId });
  await refused(403);
  await setup.actor.releaseUndispatched(reservationId);
  assert.equal((await request(await input())).statusCode, 200);
  const reservationsCheck = expect(setup.actor.state.reservations);
  reservationsCheck.toMatchObject([
    { id: reservationId, amountCents: 0, settledCents: 0 },
  ]);
}
it('refuses an open hold after computer loss until its zero-cost release', openHoldAfterLoss);

/** Supply a current permission check when only the existing spending hold is under test. */
function currentPermission(): Promise<void>
{
  return Promise.resolve();
}

async function openSendAfterClosure()
{
  await setup.append(History.AssistantComputer, SharedEvent.ComputerStarted, turn);
  const modelCall = {
    model: Spending.FreeTool, priceTableId: Spending.NoCharge, payingGroupId: AccessCase.Sales,
    assistantId: Example.AssistantId, computerId: Example.ComputerId,
    conversationId: Example.ConversationId,
    turnId: Example.LegacyTurn, threadId: Example.LegacyThread, requesterId: ActorId.Alice,
    contextDigest: callContextDigest, requestId: 'free-send' };
  const dispatch = { callId: 'free-send', decisionId: 'free-decision',
    bodyDigest: requestBodyDigest, modelCall };
  await setup.actor.admitDispatch(dispatch, currentPermission);
  const closed = { ...turn, status: WorkStatus.Completed };
  await setup.append(History.AssistantComputer, SharedEvent.ComputerClosed, closed);
  await refused(403);
}
it('refuses an admitted send without settlement after its turn closes', openSendAfterClosure);

async function settledSendAfterClosure()
{
  await setup.append(History.AssistantComputer, SharedEvent.ComputerStarted, turn);
  const modelCall = {
    model: BindingExample.Alternative, priceTableId, payingGroupId: AccessCase.Sales,
    assistantId: Example.AssistantId, computerId: Example.ComputerId,
    conversationId: Example.ConversationId,
    turnId: Example.LegacyTurn, threadId: Example.LegacyThread, requesterId: ActorId.Alice,
    contextDigest: callContextDigest, requestId: 'paid-send' };
  const reservationId = await setup.actor.beginCall(modelCall);
  const admission = { requestId: 'paid-send', permitId: reservationId, route: Spending.ModelRoute,
    outcome: Spending.Allowed, reason: Spending.ModelAllowed,
      contextDigest: modelCall.contextDigest };
  await setup.append('decision-paid-send', History.Recorded, admission);
  const dispatch = { callId: 'paid-send', decisionId: 'paid-decision',
    bodyDigest: requestBodyDigest, reservationId, modelCall };
  await setup.actor.admitDispatch(dispatch, currentPermission);
  const closed = { ...turn, status: WorkStatus.Completed };
  await setup.append(History.AssistantComputer, SharedEvent.ComputerClosed, closed);
  await refused(403);
  await setup.actor.effect(reservationId, { inputTokens: 1000, outputTokens: 120 });
  await setup.settled();
  assert.equal((await request(await input())).statusCode, 200);
  const reservationsCheck = expect(setup.actor.state.reservations);
  reservationsCheck.toMatchObject([
    { id: reservationId, amountCents: 0, settledCents: 1, call: modelCall },
  ]);
}
it('allows switch-on after an admitted send settles at its original tariff and payer',
  settledSendAfterClosure);

const unresolvedCases = [Scenario.ExpiredHold, Spending.Unconfirmed] as const;

async function unresolvedHold(kind: (typeof unresolvedCases)[number])
{
  const reservationId = 'unresolved-hold';
  const reservation = { reservationId, permitId: reservationId, amountCents: 12,
    payingGroupId: AccessCase.Sales, assistantId: Example.AssistantId };
  await setup.append(History.BudgetStream, VerificationExample.Reserved, reservation);
  if (kind === Scenario.ExpiredHold) {
    await setup.append(History.BudgetStream, History.Expired, { reservationId });
  } else {
    const settlement = { reservationId, permitId: reservationId,
      settledCents: 0, outcome: Spending.Unconfirmed };
    await setup.append(History.BudgetStream, Spending.Settled, settlement);
  }
  await refused(403);
}
it.each(unresolvedCases)('refuses a hold whose outcome is %s', unresolvedHold);

async function denied(reason: string)
{
  const command = await input();
  let sub: string = ActorId.Alice;
  let origin: string = VerificationExample.Origin;
  let orgId: string = VerificationExample.Organisation;
  if (reason === AccessRole.Member) {
    sub = ActorId.Bob;
    const joined = await setup.append('member-bob', SharedEvent.MemberJoined, {
      memberId: ActorId.Bob, email: 'bob@example.test', displayName: 'Bob', role: AccessRole.Member,
    });
    await setup.auth.handler.handle(joined, setup.db);
  }
  if (reason === Scenario.AnotherOrigin) {
    origin = Example.AlternateOrigin;
  }
  if (reason === Scenario.AnotherSilo) {
    orgId = 'foreign';
  }
  if (reason === Scenario.Departed) {
    const removal = { memberId: ActorId.Alice, removedBy: AccessRole.Owner };
    await setup.append(History.AliceStream, History.OwnerRemoved, removal);
  }
  if (reason === Scenario.Revoked) {
    await setup.append(History.AliceStream, SharedEvent.MemberRoleChanged,
      { memberId: ActorId.Alice,
        previousRole: AccessRole.Owner, newRole: AccessRole.Member, changedBy: AccessRole.Owner });
  }
  const before = await setup.nats.store.head();
  const caller = { sub, origin, orgId };
  const response = await request(command, Example.ChoicePath, caller);
  assert.equal(response.statusCode, 403);
  refusedReply.parse(response.json());
  if (reason !== Scenario.AnotherOrigin) {
    const status = await request(undefined, `changes/${command.commandId}`, caller);
    assert.equal(status.statusCode, 403);
    refusedReply.parse(status.json());
  }
  assert.equal(await setup.nats.store.head(), before);
}
const invalidCallers = [
  AccessRole.Member, Scenario.Departed, Scenario.Revoked, Scenario.AnotherOrigin,
    Scenario.AnotherSilo,
];
it.each(invalidCallers)('refuses %s access', denied);

async function recovers()
{
  const command = await input();
  const before = await setup.nats.store.head();
  const append = setup.nats.store.append.bind(setup.nats.store);
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  async function lost(change: Parameters<typeof append>[0]): Promise<never>
  {
    entered.resolve();
    await release.promise;
    await append(change);
    throw new Error('Lost reply');
  }
  const lostSpy = vi.spyOn(setup.nats.store, 'append');
  lostSpy.mockImplementationOnce(lost);
  const pending = Promise.resolve(request(command));
  try {
    await Promise.race([entered.promise, pending]);
    const pendingChange = await request(undefined, `changes/${command.commandId}`);
    missingReply.parse(pendingChange.json());
  } finally {
    release.resolve();
  }
  assert.equal((await pending).statusCode, 503);
  const saved = await request(command);
  assert.equal(saved.statusCode, 200);
  assert.equal(readProviderReceipt(saved).operation, ProviderEvent.Enabled);
  assert.deepEqual(readProviderReceipt(await request(command)), readProviderReceipt(saved));
  await sameReceipt(`changes/${command.commandId}`, readProviderReceipt(saved));
  assert.equal((await request({ ...command, expectedDrainSequence: 0 })).statusCode, 409);
  assert.equal((await request({ ...command, commandId: 'another' })).statusCode, 403);
  assert.equal(await setup.nats.store.head(), before + 1);
  await checkEnabled();
  assert.equal((await setup.call()).status, 403);
  assert.equal(setup.actor.state.reservations.length, 0);
  assert.equal(setup.received(), 0);
  const later = {
    action: VerificationExample.Models, providerId: ProviderExample.Primary,
    commandId: command.commandId,
    expectedRevision: 3, models: [BindingExample.Alternative] };
  await providerCommand(setup.nats.store, setup.binding, ActorId.Alice, later);
  await sameReceipt(`changes/${command.commandId}`, readProviderReceipt(saved));
}
it('records one marker and recovers the original receipt after a lost reply', recovers);

async function races(kind: string)
{
  const command = await input();
  const before = await setup.nats.store.head();
  const append = setup.nats.store.append.bind(setup.nats.store);
  let intercepted = false;
  async function competing(change: Parameters<typeof append>[0])
  {
    const parsed = parseEventByType(change.event);
    if (parsed.success && parsed.event.type === ProviderEvent.Enabled && !intercepted) {
      intercepted = true;
      if (kind === Scenario.CancelDrain) {
        await drain(false);
      }
      if (kind === BindingExample.Pause) {
        await choice({ state: BindingExample.Paused, reason: Scenario.PauseMessage });
      }
      if (kind === Example.LegacyTurn) {
        await setup.append(History.AssistantComputer, SharedEvent.ComputerStarted, turn);
      }
      if (kind === Scenario.RaceReservation) {
        await setup.actor.beginCall({ model: BindingExample.Alternative, priceTableId,
          computerId: Example.ComputerId, assistantId: Example.AssistantId,
            requesterId: ActorId.Alice,
          conversationId: Example.ConversationId, turnId: 'turn', threadId: 'thread',
          payingGroupId: AccessCase.Sales, contextDigest: callContextDigest, requestId: 'race' });
      }
      if (kind === Scenario.RaceSwitch) {
        assert.equal((await request({ ...command, commandId: 'competing' })).statusCode, 200);
      }
    }
    return append(change);
  }
  const competingSpy = vi.spyOn(setup.nats.store, 'append');
  competingSpy.mockImplementation(competing);
  assert.equal((await request(command)).statusCode, 409);
  assert.equal(intercepted, true);
  assert.equal(await setup.nats.store.head(), before + 1);
}
const competingWrites = [
  Scenario.CancelDrain, BindingExample.Pause, Example.LegacyTurn,
  Scenario.RaceReservation, Scenario.RaceSwitch,
];
it.each(competingWrites)(
  'refuses when %s saves after the final check', races);

async function lateStart()
{
  await drain(false);
  const message = await setup.append('conversation-conversation', SharedEvent.MessagePosted, {
    conversationId: Example.ConversationId, authorId: ActorId.Alice,
    authorKind: MessageField.Human, contentType: MessageField.Text,
    utterance: 'Saved conversation prose',
  });
  const context = {
    silo: Example.Silo, assistantId: Example.AssistantId, computerId: Example.ComputerId };
  const start = { conversationId: Example.ConversationId, turnId: message.id,
    threadId: 'late-thread', status: WorkStatus.Started } as const;
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const append = setup.nats.store.append.bind(setup.nats.store);
  async function delayed(change: Parameters<typeof append>[0])
  {
    const parsed = parseEventByType(change.event);
    if (parsed.success && parsed.event.type === SharedEvent.ComputerStarted) {
      entered.resolve();
      await release.promise;
    }
    return append(change);
  }
  const delayedSpy = vi.spyOn(setup.nats.store, 'append');
  delayedSpy.mockImplementation(delayed);
  const pending = turnCommand(setup.nats.store, context, start);
  try {
    await entered.promise;
    await drain();
    const command = await input();
    const pendingChange = await request(undefined, `changes/${command.commandId}`);
    missingReply.parse(pendingChange.json());
    assert.equal((await request(command)).statusCode, 200);
  } finally {
    release.resolve();
  }
  const result = expect(await pending);
  result.not.toHaveProperty('providerId');
  const token = await setup.sign({ ...setup.t, turn: message.id, thread: 'late-thread' },
    'decision-service');
  assert.equal((await setup.call({ ...setup.headers, 'x-turn-token': token })).status, 403);
  assert.equal(setup.actor.state.reservations.length, 0);
  assert.equal(setup.received(), 0);
}
it('refuses a legacy admission released after drain and switch-on before any hold or send',
  lateStart);

const choices = [BindingExample.Assistant, BindingExample.Default] as const;

async function newChoice(kind: (typeof choices)[number])
{
  if (kind === BindingExample.Assistant) {
    await choice({ kind, dependantId: Example.AssistantId, model: Example.NewModel });
    const changed = await setup.append(History.AliceStream, SharedEvent.MemberRoleChanged, {
      memberId: ActorId.Alice, previousRole: AccessRole.Owner, newRole: AccessRole.Admin,
        changedBy: ActorId.Alice,
    });
    await setup.auth.handler.handle(changed, setup.db);
  }
  assert.equal((await request(await input())).statusCode, 200);
  const message = await setup.append('conversation-conversation', SharedEvent.MessagePosted, {
    conversationId: Example.ConversationId, authorId: ActorId.Alice,
    authorKind: MessageField.Human, contentType: MessageField.Text,
    utterance: 'Saved conversation prose',
  });
  const context = {
    silo: Example.Silo, assistantId: Example.AssistantId, computerId: Example.ComputerId };
  const start = { conversationId: Example.ConversationId, turnId: message.id,
    threadId: 'new-thread', status: WorkStatus.Started } as const;
  const admitted = await turnCommand(setup.nats.store, context, start);
  const model = kind === BindingExample.Assistant ? Example.NewModel : BindingExample.Alternative;
  const admissionCheck = expect(admitted);
  admissionCheck.toMatchObject({ providerId: ProviderExample.Primary, model });
}
it.each(choices)('new turns use the %s choice', newChoice);

async function creationReceipt()
{
  const command = await input();
  let createdId: string | undefined;
  for await (const row of setup.nats.store.readStream(History.PrimaryStream)) {
    createdId = row.event.id;
    break;
  }
  const applied = setup.auth.applied.bind(setup.auth);
  async function withoutProviderReceipt(eventId: string)
  {
    return eventId !== createdId && await applied(eventId);
  }
  const withoutProviderReceiptSpy = vi.spyOn(setup.auth, 'applied');
  withoutProviderReceiptSpy.mockImplementation(withoutProviderReceipt);
  const before = await setup.nats.store.head();
  assert.equal((await request(command)).statusCode, 403);
  assert.equal(await setup.nats.store.head(), before);
}
it('requires the provider creation receipt even when manage permission already exists',
  creationReceipt);

async function legacyDuringReads()
{
  const command = await input();
  const before = await setup.nats.store.head();
  const read = setup.nats.store.readStream.bind(setup.nats.store);
  let saved = false;
  async function* changedRead(...args: Parameters<typeof read>)
  {
    yield* read(...args);
    if (args[0] === ProviderExample.All && !saved) {
      saved = true;
      await setup.append(History.AssistantComputer, SharedEvent.ComputerStarted, turn);
    }
  }
  const changedReadSpy = vi.spyOn(setup.nats.store, 'readStream');
  changedReadSpy.mockImplementation(changedRead);
  assert.equal((await request(command)).statusCode, 409);
  assert.equal(saved, true);
  assert.equal(await setup.nats.store.head(), before + 1);
}
it('reports a conflict when a legacy start arrives between the history reads', legacyDuringReads);

const originalCall = {
  model: BindingExample.Alternative, priceTableId, payingGroupId: AccessCase.Sales,
  assistantId: Example.AssistantId, computerId: Example.ComputerId,
  conversationId: Example.ConversationId,
  turnId: Example.LegacyTurn, threadId: Example.LegacyThread, requesterId: ActorId.Alice,
  contextDigest: callContextDigest, requestId: 'proof-call',
};

async function heldCall(permitted = true, dispatched = true)
{
  // Deliver settlement explicitly so each race has a controlled order.
  await setup.stopDispatch();
  await setup.runtime.stop();
  const reservationId = await setup.actor.beginCall(originalCall);
  if (permitted) {
    const admission = { requestId: originalCall.requestId, permitId: reservationId,
      route: Spending.ModelRoute, outcome: Spending.Allowed, reason: Spending.ModelAllowed,
      contextDigest: originalCall.contextDigest };
    await setup.append('decision-proof-call', History.Recorded, admission);
  }
  if (dispatched) {
    const dispatch = { callId: originalCall.requestId, decisionId: 'proof-decision',
      bodyDigest: requestBodyDigest, reservationId, modelCall: originalCall };
    await setup.actor.admitDispatch(dispatch, currentPermission);
  }
  return reservationId;
}

async function recordUsage(reservationId: string, inputTokens = 1000)
{
  const usage = { id: reservationId, inputTokens, outputTokens: 120 };
  const line = JSON.stringify(usage) + '\n';
  await writeFile(setup.options.usageFile, line + line);
  const usageReporter = localUsageReporter(setup.actor);
  await ingestUsage(usageReporter, setup.options.usageFile);
  const effects = await history(setup.nats.store, `effect-${reservationId}`, Example.Silo);
  const observed = effects.at(-1)!;
  await setup.actor.settleRecorded(reservationId, observed.event.id);
  return observed.event.id;
}

async function spendingRecords()
{
  const rows = await history(setup.nats.store, History.BudgetStream, Example.Silo);
  const eventTypes: string[] = [
    VerificationExample.Reserved, VerificationExample.Admitted,
    Spending.Settled, ProviderEvent.Enabled,
  ];

  function changesMoneyOrMode(row: typeof rows[number])
  {
    return eventTypes.includes(row.event.type);
  }
  return rows.filter(changesMoneyOrMode);
}

async function replaySwitch(command: Awaited<ReturnType<typeof input>>, receipt: Receipt,
  reservationId: string, settledCents: number, effectId?: string)
{
  await setup.runner.run(budgets);
  const before = await readBudget(setup.db, Example.Silo);
  const records = await spendingRecords();
  await app.close();
  await setup.decisionDown();
  // Use a new store object so restart cannot reuse the previous process's summaries.
  setup.nats.store = await createEventStore(setup.nats.connection);
  const recovered = new BudgetActor(setup.nats.store, Example.Silo, setup.actor.now);
  await recovered.start();
  buildApp();
  if (effectId) {
    await recovered.settleRecorded(reservationId, effectId);
  } else {
    await recovered.releaseUndispatched(reservationId);
  }
  await setup.runner.rebuild(budgets);
  const after = await readBudget(setup.db, Example.Silo);
  assert.deepEqual(after.reservations, before.reservations);
  assert.deepEqual(totals(after, recovered.now()), totals(before, recovered.now()));
  const recoveredCheck = expect(recovered.state.reservations);
  recoveredCheck.toEqual(before.reservations);
  const deadline = performance.now() + historyTimeoutMs;
  const enabled = await managedProviderCallsEnabled(setup.nats.store, Example.Silo, deadline);
  assert.equal(enabled, true);
  await checkEnabled();
  assert.deepEqual(readProviderReceipt(await request(command)), receipt);
  assert.deepEqual(await spendingRecords(), records);
  assert.equal(secrets.read.mock.calls.length, 0);
  assert.equal(setup.received(), 0);
  const payer = { scope: Spending.PayingGroup, scopeId: AccessCase.Sales } as const;
  const salesTotalsCheck = expect(totals(after, recovered.now(), payer));
  salesTotalsCheck.toMatchObject(
    { reservedCents: 0, monthCents: settledCents });
  const otherPayer = { ...payer, scopeId: 'personal-default' };
  const otherTotalsCheck = expect(totals(after, recovered.now(), otherPayer));
  otherTotalsCheck.toMatchObject(
    { reservedCents: 0, monthCents: 0 });
}

async function settlementProof()
{
  const reservationId = await heldCall();
  await refused(403);
  // Change the default model after admission; usage must still use the held call's tariff.
  await choice({ model: Example.NewModel });
  const effectId = await recordUsage(reservationId, 100_000);
  const command = await input();
  const response = await request(command);
  assert.equal(response.statusCode, 200);
  const before = await setup.nats.store.head();
  const usageReporter = localUsageReporter(setup.actor);
  await ingestUsage(usageReporter, setup.options.usageFile);
  await setup.actor.settleRecorded(reservationId, effectId);
  assert.equal(await setup.nats.store.head(), before);
  const reservationsCheck = expect(setup.actor.state.reservations);
  reservationsCheck.toMatchObject([
    { id: reservationId, call: originalCall, amountCents: 0, settledCents: 1 },
  ]);
  const effects = await history(setup.nats.store, `effect-${reservationId}`, Example.Silo);
  assert.equal(effects.length, 1);
  const firstEffectCheck = expect(effects[0]?.event.data);
  firstEffectCheck.toMatchObject({ tool: BindingExample.Alternative, costCents: 1,
    usage: { priceTableId, inputTokens: 100_000, outputTokens: 120 } });
  const records = await spendingRecords();
  function isSettlement(row: typeof records[number])
  {
    return row.event.type === Spending.Settled;
  }
  assert.equal(records.filter(isSettlement).length, 1);
  await replaySwitch(command, readProviderReceipt(response), reservationId, 1, effectId);
}
it('proves switch-on settlement once after duplicate usage, redelivery and replay', settlementProof);

async function releaseProof()
{
  const reservationId = await heldCall(false, false);
  await refused(403);
  await setup.actor.releaseUndispatched(reservationId);
  const command = await input();
  const response = await request(command);
  assert.equal(response.statusCode, 200);
  const before = await setup.nats.store.head();
  await setup.actor.releaseUndispatched(reservationId);
  assert.equal(await setup.nats.store.head(), before);
  const records = await spendingRecords();
  assert.equal(records.length, 3);
  assert.deepEqual(records[1]?.event.data, { reservationId, permitId: reservationId,
    settledCents: 0, outcome: VerificationExample.NotDispatched });
  await replaySwitch(command, readProviderReceipt(response), reservationId, 0);
}
it('proves an unsent hold releases once at zero and stays released after switch-on replay',
  releaseProof);

const blockedCases = [Spending.Dispatched, Spending.Unconfirmed] as const;

async function stillBlocked(kind: (typeof blockedCases)[number])
{
  const reservationId = await heldCall();
  if (kind === Spending.Unconfirmed) {
    await recordUsage(reservationId);
    await recordUsage(reservationId, 200_000);
    assert.equal(setup.actor.state.reservations[0]?.outcomeUnknown, true);
  }
  await setup.append(History.AssistantComputer, SharedEvent.ComputerClosed,
    { ...turn, status: WorkStatus.Completed });
  await refused(403);
  const attempted = expect(setup.actor.releaseUndispatched(reservationId));
  await attempted.rejects.toThrow();
  await refused(403);
}
it.each(blockedCases)(
  'keeps a potentially sent hold blocked when %s despite closure and attempted release',
    stillBlocked);

const completions = [Spending.Settlement, Spending.Release] as const;

async function completionRace(kind: (typeof completions)[number])
{
  const permitted = kind === Spending.Settlement;
  const reservationId = await heldCall(permitted, permitted);
  const command = await input();
  const head = setup.nats.store.head.bind(setup.nats.store);
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  async function captured(...args: Parameters<typeof head>)
  {
    const sequence = await head(...args);
    entered.resolve();
    await release.promise;
    return sequence;
  }
  const capturedSpy = vi.spyOn(setup.nats.store, 'head');
  capturedSpy.mockImplementationOnce(captured);
  const pending = Promise.resolve(request(command));
  try {
    await entered.promise;
    if (permitted) {
      await recordUsage(reservationId);
    } else {
      await setup.actor.releaseUndispatched(reservationId);
    }
  } finally {
    release.resolve();
  }
  const conflicted = await pending;
  assert.equal(conflicted.statusCode, 409);
  refusedReply.parse(conflicted.json());
  const saved = await request(command);
  assert.equal(saved.statusCode, 200);
  assert.deepEqual(readProviderReceipt(await request(command)), readProviderReceipt(saved));
}
it.each(completions)(
  'conflicts when %s saves after switch-on captures history, then recovers one receipt',
  completionRace);

const outcomes = [Spending.Settlement, Spending.Release, Spending.Unconfirmed] as const;

async function lostReplyWithCompletion(kind: (typeof outcomes)[number])
{
  const permitted = kind !== Spending.Release;
  const reservationId = await heldCall(permitted, kind === Spending.Settlement);
  let effectId: string | undefined;
  if (kind === Spending.Settlement) {
    effectId = await recordUsage(reservationId);
  } else {
    await setup.actor.releaseUndispatched(reservationId);
  }
  const command = await input();
  const append = setup.nats.store.append.bind(setup.nats.store);
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  async function lost(change: Parameters<typeof append>[0])
  {
    const result = await append(change);
    const parsed = parseEventByType(change.event);
    if (parsed.success && parsed.event.type === ProviderEvent.Enabled) {
      assert.equal(result.status, WorkStatus.Appended);
      entered.resolve();
      await release.promise;
      throw new Error('Lost reply');
    }
    return result;
  }
  const lostSpy = vi.spyOn(setup.nats.store, 'append');
  lostSpy.mockImplementation(lost);
  const pending = Promise.resolve(request(command));
  try {
    await entered.promise;
    if (effectId) {
      await setup.actor.settleRecorded(reservationId, effectId);
    } else if (kind === Spending.Unconfirmed) {
      await setup.actor.uncertain(reservationId, Spending.TransportFailure);
    } else {
      await setup.actor.releaseUndispatched(reservationId);
    }
  } finally {
    release.resolve();
  }
  assert.equal((await pending).statusCode, 503);
  const retry = await request(command);
  const status = await request(undefined, `changes/${command.commandId}`);
  assert.equal(status.statusCode, 200);
  if (kind === Spending.Unconfirmed) {
    assert.equal(setup.actor.state.reservations[0]?.outcomeUnknown, true);
    assert.equal(retry.statusCode, 403);
    refusedReply.parse(retry.json());
    await refused(403);
    const resolutionId = await resolveUnsentHold(reservationId);
    await setup.actor.settleRecorded(reservationId, resolutionId);
    const reservationsCheck = expect(setup.actor.state.reservations);
    reservationsCheck.toMatchObject([
      { id: reservationId, settledCents: 0, outcomeUnknown: false },
    ]);
    const currentTotalsCheck = expect(totals(setup.actor.state, setup.actor.now()));
    currentTotalsCheck.toMatchObject(
      { reservedCents: 0, monthCents: 0 });
    const before = await setup.nats.store.head();
    await setup.actor.settleRecorded(reservationId, resolutionId);
    assert.equal(await setup.nats.store.head(), before);
    const saved = await request(command);
    assert.equal(saved.statusCode, 200);
    const statusReceiptCheck = expect(readProviderReceipt(status));
    statusReceiptCheck.toMatchObject(readProviderReceipt(saved));
    const settlements = await spendingRecords();
    assert.equal(settlements.length, 5);
    assert.deepEqual(settlements.at(-1)?.event.data, { reservationId,
      permitId: reservationId, settledCents: 0, outcome: VerificationExample.NotDispatched });
    await replaySwitch(command, readProviderReceipt(saved), reservationId, 0, resolutionId);
  } else {
    assert.equal(retry.statusCode, 200);
    const statusReceiptCheck = expect(readProviderReceipt(status));
    statusReceiptCheck.toMatchObject(readProviderReceipt(retry));
    assert.deepEqual(readProviderReceipt(await request(command)), readProviderReceipt(retry));
  }
  const records = await spendingRecords();
  function isMarker(row: typeof records[number])
  {
    return row.event.type === ProviderEvent.Enabled;
  }
  assert.equal(records.filter(isMarker).length, 1);
  assert.equal(setup.received(), 0);
}
it.each(outcomes)(
  'checks %s saved while the switch-on append reply is lost', lostReplyWithCompletion);

async function lateSettlementBeforeAppend()
{
  const reservationId = await heldCall();
  await recordUsage(reservationId);
  const command = await input();
  const append = setup.nats.store.append.bind(setup.nats.store);
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  async function delayed(change: Parameters<typeof append>[0])
  {
    const parsed = parseEventByType(change.event);
    if (parsed.success && parsed.event.type === ProviderEvent.Enabled) {
      entered.resolve();
      await release.promise;
    }
    return append(change);
  }
  const delayedSpy = vi.spyOn(setup.nats.store, 'append');
  delayedSpy.mockImplementation(delayed);
  const pending = Promise.resolve(request(command));
  try {
    await entered.promise;
    await recordUsage(reservationId, 200_000);
  } finally {
    release.resolve();
  }
  assert.equal((await pending).statusCode, 409);
  assert.equal((await request(command)).statusCode, 403);
  const status = await request(undefined, `changes/${command.commandId}`);
  missingReply.parse(status.json());
  const enabled = await managedProviderCallsEnabled(setup.nats.store, Example.Silo,
    performance.now() + historyTimeoutMs);
  assert.equal(enabled, false);
}
it('conflicts when late settlement reopens a hold immediately before the switch-on append',
  lateSettlementBeforeAppend);

async function retryReopenedDuringHistory()
{
  const reservationId = await heldCall(true, false);
  await setup.actor.releaseUndispatched(reservationId);
  const command = await input();
  const originalAppend = setup.nats.store.append.bind(setup.nats.store);
  async function loseReply(change: Parameters<typeof originalAppend>[0]): Promise<never>
  {
    await originalAppend(change);
    throw new Error('Lost reply');
  }
  const loseReplySpy = vi.spyOn(setup.nats.store, 'append');
  loseReplySpy.mockImplementationOnce(loseReply);
  assert.equal((await request(command)).statusCode, 503);
  const readStream = setup.nats.store.readStream.bind(setup.nats.store);
  let reopened = false;
  async function* readWithReopening(...args: Parameters<typeof readStream>)
  {
    if (args[0] === History.AllComputers && !reopened) {
      reopened = true;
      await setup.actor.uncertain(reservationId, Spending.TransportFailure);
    }
    yield* readStream(...args);
  }
  const readWithReopeningSpy = vi.spyOn(setup.nats.store, 'readStream');
  readWithReopeningSpy.mockImplementation(readWithReopening);
  const retry = await request(command);
  assert.equal(reopened, true);
  assert.equal(setup.actor.state.reservations[0]?.outcomeUnknown, true);
  assert.equal(retry.statusCode, 409);
  refusedReply.parse(retry.json());
  assert.equal((await request(command)).statusCode, 403);
  const status = await request(undefined, `changes/${command.commandId}`);
  assert.equal(status.statusCode, 200);
  const records = await spendingRecords();
  function isMarker(row: typeof records[number])
  {
    return row.event.type === ProviderEvent.Enabled;
  }
  assert.equal(records.filter(isMarker).length, 1);
}
it('conflicts when a lost-reply retry reads spending before a hold reopens',
  retryReopenedDuringHistory);

async function resolveUnsentHold(reservationId: string)
{
  const status = await readEffect(setup.nats.store, Example.Silo, reservationId);
  assert.equal(status?.state, Spending.OutcomeUnknown);
  const resolution = {
    commandId: 'resolve-unsent', expectedSequence: status.sequence,
    outcome: Spending.ReleasedHold, settledCents: 0,
    evidence: [{ kind: Spending.DispatchReceipt, reference: 'unsent-receipt',
      digest: 'a'.repeat(64), notDispatched: true }],
  };
  const result = await resolveEffect(
    setup.nats.store, Example.Silo, reservationId, ActorId.Alice, resolution,
  );
  assert.equal(result.status, WorkStatus.Appended);
  return resolution.commandId;
}

async function conflictingUsageAfterResolution()
{
  const reservationId = await heldCall(true, false);
  await setup.actor.releaseUndispatched(reservationId);
  const command = await input();
  assert.equal((await request(command)).statusCode, 200);
  await setup.actor.uncertain(reservationId, Spending.TransportFailure);
  const resolutionId = await resolveUnsentHold(reservationId);
  // Save conflicting usage before the accepted resolution reaches settlement.
  await recordUsage(reservationId);
  await recordUsage(reservationId, 200_000);
  const before = await setup.nats.store.head();
  await setup.actor.settleRecorded(reservationId, resolutionId);
  await setup.actor.settleRecorded(reservationId, resolutionId);
  assert.equal(await setup.nats.store.head(), before);
  const reservationsCheck = expect(setup.actor.state.reservations);
  reservationsCheck.toMatchObject([
    { id: reservationId, settledCents: 2, outcomeUnknown: true },
  ]);
  const currentTotalsCheck = expect(totals(setup.actor.state, setup.actor.now()));
  currentTotalsCheck.toMatchObject(
    { reservedCents: 0, monthCents: 2 });
  assert.equal((await request(command)).statusCode, 403);
  await refused(403);
  await setup.runner.run(budgets);
  const projected = await readBudget(setup.db, Example.Silo);
  const records = await spendingRecords();
  await app.close();
  await setup.decisionDown();
  setup.nats.store = await createEventStore(setup.nats.connection);
  const recovered = new BudgetActor(setup.nats.store, Example.Silo, setup.actor.now);
  await recovered.start();
  buildApp();
  await recovered.settleRecorded(reservationId, resolutionId);
  await setup.runner.rebuild(budgets);
  const replayed = await readBudget(setup.db, Example.Silo);
  assert.deepEqual(replayed.reservations, projected.reservations);
  const recoveredCheck = expect(recovered.state.reservations);
  recoveredCheck.toEqual(projected.reservations);
  const replayedTotalsCheck = expect(totals(replayed, recovered.now()));
  replayedTotalsCheck.toMatchObject(
    { reservedCents: 0, monthCents: 2 });
  assert.equal((await request(command)).statusCode, 403);
  await refused(403);
  assert.deepEqual(await spendingRecords(), records);
  assert.equal(secrets.read.mock.calls.length, 0);
  assert.equal(setup.received(), 0);
}
it('keeps conflicting usage blocked after an accepted release, redelivery and restart',
  conflictingUsageAfterResolution);

async function reservedReachabilityStillBlocks()
{
  const reservationId = 'reserved-reachability';
  const modelCall = {
    model: VerificationExample.ProviderCheck, priceTableId: Spending.NoCharge,
    payingGroupId: AccessCase.Sales,
    assistantId: Example.AssistantId, computerId: Example.ComputerId,
    conversationId: Example.ConversationId,
    turnId: Example.LegacyTurn, threadId: Example.LegacyThread, requesterId: ActorId.Alice,
    contextDigest: callContextDigest, requestId: 'reserved-reachability-call' };
  // Isolate the dispatch check: even without an open hold, a reserved send needs settlement.
  await setup.append(History.BudgetStream, VerificationExample.Admitted, {
    callId: modelCall.requestId, decisionId: 'reserved-reachability-decision',
    bodyDigest: requestBodyDigest, reservationId, modelCall,
  });
  await refused(403);
  await setup.append(History.BudgetStream, Spending.Settled,
    { reservationId, permitId: reservationId, settledCents: 0 });
  assert.equal((await request(await input())).statusCode, 200);
}
it('never exempts a reachability dispatch that carries a reservation',
  reservedReachabilityStillBlocks);

async function switchOnAfterComputerReadiness()
{
  const command = await input();
  const before = await setup.nats.store.head();
  const append = setup.nats.store.append.bind(setup.nats.store);
  let injected = false;
  async function readyBeforeAppend(change: Parameters<typeof append>[0])
  {
    const parsed = parseEventByType(change.event);
    if (parsed.success && parsed.event.type === ProviderEvent.Enabled && !injected) {
      injected = true;
      const data = { assistantId: Example.AssistantId, computerId: Example.ComputerId, generation: 1,
        podUid: 'ready-pod', sandboxUid: 'ready-sandbox' };
      await setup.append('computer-computer', SharedEvent.ComputerReady, data);
    }
    return append(change);
  }
  const readyBeforeAppendSpy = vi.spyOn(setup.nats.store, 'append');
  readyBeforeAppendSpy.mockImplementation(readyBeforeAppend);
  const response = await request(command);
  assert.equal(injected, true);
  assert.equal(response.statusCode, 200);
  const deadline = performance.now() + historyTimeoutMs;
  const enabled = await managedProviderCallsEnabled(setup.nats.store, Example.Silo, deadline);
  assert.equal(enabled, true);
  assert.equal(await setup.nats.store.head(), before + 2);
  assert.deepEqual(readProviderReceipt(await request(command)), readProviderReceipt(response));
  assert.equal(await setup.nats.store.head(), before + 2);
}
it('switches on once when computer readiness arrives immediately before append',
  switchOnAfterComputerReadiness);
