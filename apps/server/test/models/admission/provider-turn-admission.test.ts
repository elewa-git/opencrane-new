/** @file Check how a saved provider choice affects new turns and turns already in progress. */

import assert from 'node:assert/strict';
import { afterEach, expect, it, vi } from 'vitest';

import type { StoredEvent } from '@opencrane/event-store/contract';
import type { EventPayload } from '@opencrane/events-definitions/types';
import { event, natsFixture, countReads, expectNoWholeReads } from '@opencrane/event-store/testing';
import { applyProvider } from '@opencrane/projections/providers';
import { parseEventByType } from '@opencrane/events/parse';
import { turnCommand } from '@opencrane/computers-lifecycle/turns';

import {
  AccessCase, AccessRole, ActorId, AssistantKind, MessageField,
  SessionContext, SharedEvent, WorkStatus,
} from '../../conversations/examples.ts';

const setupChanged = /Provider setup changed; try again/u;
const assistantBinding = 'assistant';
const assistantId = 'assistant';
const personalPayer = 'personal';
const defaultBinding = 'silo_default';
const installation = 'test';
const activeChoice = 'active';
const pausedChoice = 'paused';
const budgetStream = 'budget-test';
const managedCallsEnabled = 'provider.managed_calls_enabled';
const providerStream = 'provider-primary';
const providerCreated = 'provider.created';
const modelSelected = 'provider.model_binding_set';
const drainChanged = 'provider.managed_calls_drain_set';
const computerStream = 'computer-assistant';
const conversationStream = 'conversation-chat';
const primaryProvider = 'primary';
const exampleModel = 'gpt-6-luna';
const chatTask = 'chat_turn';
const ceilingSet = 'budget.ceiling_set';

let nats: Awaited<ReturnType<typeof natsFixture>>;
let counter = 0;
const context = { silo: installation, assistantId, computerId: 'computer' };
const input = {
  conversationId: 'chat', turnId: 'message', threadId: 'thread', status: WorkStatus.Started,
} satisfies Parameters<typeof turnCommand>[2];
const provider = { providerId: primaryProvider, revision: 1, changedBy: ActorId.Alice };
const switchData = { ...provider, expectedProviderSequence: 0 };

/** Release the event store and restore the real readers. */
async function close()
{
  vi.restoreAllMocks();
  await nats?.close();
}
afterEach(close);

/** Save one event and return its confirmed position. */
async function save(subject: string, type: string, data: EventPayload)
{
  const record = { ...event(`admission-${++counter}`, subject), type, data };
  await nats.seed([record]);
  return nats.store.head(subject);
}

/** Create a personal assistant and a funded conversation with a provider. */
async function setup()
{
  nats = await natsFixture();
  const joinedMember = {
    memberId: ActorId.Alice, invitationId: 'invite-alice', role: AccessRole.Member,
    email: 'alice@example.test', displayName: 'Alice',
  };
  await save('member-alice', SharedEvent.MemberJoined, joinedMember);
  await save(conversationStream, SharedEvent.ConversationCreated, {
    conversationId: 'chat', assistantId, createdBy: ActorId.Alice, mode: SessionContext.Agent,
  });
  await save(conversationStream, SharedEvent.MessagePosted, {
    conversationId: 'chat', authorId: ActorId.Alice, authorKind: MessageField.Human, contentType: MessageField.Text,
    utterance: 'Saved conversation prose',
  });
  // Use the actual message id as the logical turn id.
  input.turnId = `admission-${counter}`;
  await save('assistant-assistant', SharedEvent.AssistantCreated, {
    assistantId, ownerId: ActorId.Alice, kind: AssistantKind.Personal,
  });
  await save(computerStream, SharedEvent.ComputerReady, {
    assistantId, computerId: 'computer', generation: 1,
  });
  await save(budgetStream, ceilingSet, {
    scope: AccessCase.Global, dailyCeilingCents: 2000, ceilingCents: 20000,
    setBy: ActorId.Alice, defaultPayingGroupId: personalPayer,
  });
  await save(providerStream, providerCreated, {
    ...provider, provider: 'openai', name: 'Primary',
  });
}

/** Record a model choice for the assistant or the installation. */
async function choice(
  kind: typeof assistantBinding | typeof defaultBinding,
  state: typeof activeChoice | typeof pausedChoice = activeChoice,
)
{
  const dependantId = kind === assistantBinding ? context.assistantId : context.silo;
  const data = {
    ...provider, kind, dependantId, task: chatTask, state, model: exampleModel,
    previousBindingSequence: 0, expectedProviderSequence: 0,
  };
  return save(providerStream, modelSelected, data);
}

/** Enable managed calls without changing the provider revision. */
async function switchOn()
{
  await save(budgetStream, managedCallsEnabled, switchData);
}

/** Keep the chosen binding for every retry of one turn. */
async function usesChoice(kind: typeof assistantBinding | typeof defaultBinding)
{
  await setup();
  const bindingSequence = await choice(kind);
  await switchOn();
  const admitted = await turnCommand(nats.store, context, input);
  const admittedCheck = expect(admitted);
  admittedCheck.toMatchObject({
    providerId: primaryProvider, bindingSequence, model: exampleModel, payingGroupId: personalPayer,
  });
  await choice(kind, pausedChoice);
  const reads = countReads(nats.store);
  const repeated = await turnCommand(nats.store, context, input);
  const repeatedCheck = expect(repeated);
  repeatedCheck.toEqual(admitted);
  await turnCommand(nats.store, context, { ...input, status: WorkStatus.Completed });
  expectNoWholeReads(reads.calls);
}
it.each([assistantBinding, defaultBinding] as const)('admits and retains the %s choice', usesChoice);

/** Apply the pause on the assistant before considering the default. */
async function ownPauseOverridesDefault()
{
  await setup();
  await choice(defaultBinding);
  await choice(assistantBinding, pausedChoice);
  await switchOn();
  await assert.rejects(turnCommand(nats.store, context, input), {
    message: /Model work is paused by an administrator/u,
  });
}
it('refuses an own pause even when the silo default is active', ownPauseOverridesDefault);

/** Use the explicit choice even if the default is paused. */
async function ownSelectionOverridesDefault()
{
  await setup();
  await choice(defaultBinding, pausedChoice);
  const bindingSequence = await choice(assistantBinding);
  await switchOn();
  const turnCommandCheck = expect(await turnCommand(nats.store, context, input));
  turnCommandCheck.toMatchObject({ bindingSequence });
}
it('uses an own selection even when the silo default is paused', ownSelectionOverridesDefault);

/** Record a failed Computer turn when no model can be selected. */
async function refusesMissingChoice()
{
  await setup();
  await switchOn();
  await assert.rejects(turnCommand(nats.store, context, input), {
    message: /Choose a provider and model before starting model work/u,
  });
  const rows: StoredEvent[] = [];
  for await (const row of nats.store.readStream(computerStream))
    rows.push(row);
  const lastComputerEvent = expect(rows.at(-1)?.event);
  lastComputerEvent.toMatchObject({
    type: SharedEvent.ComputerClosed, data: { status: WorkStatus.Failed },
  });
}
it('records a failed admission when no own or default choice exists', refusesMissingChoice);

/** Preserve the original route for work already admitted. */
async function keepsLegacyAdmission()
{
  await setup();
  await choice(assistantBinding, pausedChoice);
  const admitted = await turnCommand(nats.store, context, input);
  const admittedCheck = expect(admitted);
  admittedCheck.not.toHaveProperty('providerId');
  admittedCheck.not.toHaveProperty('model');
  await switchOn();
  const turnCommandCheck = expect(await turnCommand(nats.store, context, input));
  turnCommandCheck.toEqual(admitted);
  await turnCommand(nats.store, context, { ...input, status: WorkStatus.Completed });
}
it('keeps the old path before switch-on and retains an already recorded turn', keepsLegacyAdmission);

/** Keep the provider revision unchanged when managed calls begin. */
function foldsSwitchWithoutChangingConfiguration()
{
  const created = { ...event('provider', providerStream, providerCreated),
    data: { ...provider, provider: 'openai', name: 'Primary' } };
  const switched = { ...event('switch', budgetStream),
    type: managedCallsEnabled, data: switchData };
  assert.equal(parseEventByType(switched).success, true);
  const initial = applyProvider(undefined, created, 1);
  const state = applyProvider(initial, switched, 2);
  const stateCheck = expect(state);
  stateCheck.toMatchObject({ revision: 1, position: 1, managedCallsEnabled: true });
}
it('validates and folds switch-on without rotating the provider configuration',
  foldsSwitchWithoutChangingConfiguration);

/** Refuse a request if the provider mode changes during admission. */
async function refusesModeChangeDuringAdmission()
{
  await setup();
  const readStream = nats.store.readStream.bind(nats.store);
  let switched = false;
  let budgetReads = 0;

  /** Switch to managed calls before the last budget read returns. */
  async function* switchDuringFinalBudgetRead(subject: string, from?: number, deadline?: number)
  {
    if (subject === budgetStream) {
      budgetReads++;
    }
    // Save switch-on after admission read the payer and before its final mode check.
    if (subject === budgetStream && budgetReads === 2 && !switched) {
      switched = true;
      await switchOn();
    }
    yield* readStream(subject, from, deadline);
  }
  const readStreamSpy = vi.spyOn(nats.store, 'readStream');
  readStreamSpy.mockImplementation(switchDuringFinalBudgetRead);
  await assert.rejects(turnCommand(nats.store, context, input), {
    message: setupChanged,
  });
  assert.equal(switched, true);
  const rows: StoredEvent[] = [];
  for await (const row of readStream(computerStream))
    rows.push(row);
  assert.equal(rows.length, 1);
}
it('refuses a legacy start when switch-on arrives during the final budget check',
  refusesModeChangeDuringAdmission);

/** Begin or cancel the pause on new turns while the provider changes. */
async function setDrain(draining: boolean)
{
  const data = { ...switchData, draining, expectedDrainSequence: 0 };
  await save(providerStream, drainChanged, data);
}

/** Stop new requests while existing work finishes. */
async function refusesNewTurnsDuringDrain()
{
  await setup();
  await setDrain(true);
  await assert.rejects(turnCommand(nats.store, context, input), {
    message: /Model work is draining; try again after the provider change/u,
  });
}
it('refuses new turns while the recorded drain is active', refusesNewTurnsDuringDrain);

/** Allow a previously admitted turn to finish while draining. */
async function retainsRunningTurnDuringDrain()
{
  await setup();
  const admitted = await turnCommand(nats.store, context, input);
  await setDrain(true);
  const turnCommandCheck = expect(await turnCommand(nats.store, context, input));
  turnCommandCheck.toEqual(admitted);
  await turnCommand(nats.store, context, { ...input, status: WorkStatus.Completed });
}
it('lets running legacy turns keep their saved path and close during a drain',
  retainsRunningTurnDuringDrain);

/** Recheck the pause before recording a new turn. */
async function refusesDrainDuringAdmission()
{
  await setup();
  const readStream = nats.store.readStream.bind(nats.store);
  let draining = false;
  let budgetReads = 0;

  /** Pause new calls before the last budget read returns. */
  async function* drainDuringFinalBudgetRead(subject: string, from?: number, deadline?: number)
  {
    if (subject === budgetStream) {
      budgetReads++;
    }
    // Save draining after admission read the payer and before its final setup check.
    if (subject === budgetStream && budgetReads === 2 && !draining) {
      draining = true;
      await setDrain(true);
    }
    yield* readStream(subject, from, deadline);
  }
  const readStreamSpy = vi.spyOn(nats.store, 'readStream');
  readStreamSpy.mockImplementation(drainDuringFinalBudgetRead);
  await assert.rejects(turnCommand(nats.store, context, input), {
    message: setupChanged,
  });
  assert.equal(draining, true);
}
it('refuses a drain that starts during the final budget check', refusesDrainDuringAdmission);

/** Resume admission after an explicit cancellation. */
async function resumesAfterRecordedCancellation()
{
  await setup();
  await setDrain(true);
  await setDrain(false);
  const turnCommandCheck = expect(await turnCommand(nats.store, context, input));
  turnCommandCheck.not.toHaveProperty('providerId');
}
it('admits legacy work after a recorded cancellation', resumesAfterRecordedCancellation);

/** Use the saved choice as soon as managed calls begin. */
async function switchOnEndsDrain()
{
  await setup();
  const bindingSequence = await choice(assistantBinding);
  await setDrain(true);
  await switchOn();
  const turnCommandCheck = expect(await turnCommand(nats.store, context, input));
  turnCommandCheck.toMatchObject({
    providerId: primaryProvider, bindingSequence, model: exampleModel,
  });
}
it('ends draining when the recorded switch-on event is replayed', switchOnEndsDrain);
