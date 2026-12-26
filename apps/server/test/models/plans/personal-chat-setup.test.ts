/** @file Check which missing setting prevents a member starting a personal chat. */

import assert from 'node:assert/strict';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import type { EventPayload } from '@opencrane/events-definitions/types';
import { event, natsFixture } from '@opencrane/event-store/testing';
import { providerSecretRef } from '@opencrane/models/providers';
import { priceTableId } from '@opencrane/models-pricing';
import { BudgetScope } from '@opencrane/events-fields/budget';

import { completeWelcome, appendWelcomeExample } from '../../support/onboarding/completed-welcome.ts';
import { personalChatSetup } from '../../../src/chat/commands/personal-chat-setup.ts';
import { ActorId } from '../../conversations/examples.ts';

const permissionChecked = 'ok';
const keySaved = 'provider.key_saved';
const activeBinding = 'active';
const pausedBinding = 'paused';
const defaultModel = 'gpt-6-luna';
const alternateModel = 'gpt-6.1-sol';
const retiredTariff = 'gpt-5-nano';
const siloDefault = 'silo_default';
const providerIssue = 'provider';
const welcomeIssue = 'welcome';
const spendingIssue = 'spending';

let nats: Awaited<ReturnType<typeof natsFixture>>;
let counter = 0;
const provider = { providerId: 'primary', revision: 3, changedBy: ActorId.Alice };
const enabled = { ...provider, expectedProviderSequence: 0 };
const limit = { scope: BudgetScope.Organisation, dailyCeilingCents: 500, ceilingCents: 2000,
  setBy: ActorId.Alice, defaultPayingGroupId: 'personal' };

/** Seed each setup event with a distinct command identifier. */
async function save(subject: string, type: string, data: EventPayload)
{
  const item = { ...event(`setup-${++counter}`, subject), type, data };
  await nats.seed([item]);
}

/** Start a fresh event store for each setup choice. */
async function start()
{
  nats = await natsFixture();
}

/** Release the temporary store even if a check fails. */
async function close()
{
  await nats?.close();
}

const allowed = { status: permissionChecked, allowed: true } as const;
const denied = { status: permissionChecked, allowed: false } as const;

/** Allow the model for both the member and assistant unless the test overrides access. */
function grant()
{
  return Promise.resolve(allowed);
}

/** Return the first outstanding reason the member cannot start a chat. */
async function check(managedOnly = true, use: Parameters<typeof personalChatSetup>[2] = grant)
{
  const options = { store: nats.store, silo: 'test', managedOnly };
  const context = { memberId: ActorId.Alice, assistantId: 'agent' };
  const setup = await personalChatSetup(options, context, use);
  return setup.personalChatIssue;
}

/** Offer two models after saving the provider and its key reference. */
async function selectModels()
{
  const created = { ...provider, revision: 1, name: 'Primary', provider: 'openai' };
  await save('provider-primary', 'provider.created', created);
  const key = event('provider-key', 'provider-primary');
  const secretRef = providerSecretRef('test', provider.providerId, key.commandId);
  const data = { ...provider, revision: 2, secretRef };
  await nats.seed([{ ...key, type: keySaved, data }]);
  const selection = { ...provider, models: [defaultModel, alternateModel] };
  await save('provider-primary', 'provider.models_selected', selection);
}

/** Complete welcome and enable managed calls within a spending limit. */
async function configure()
{
  await selectModels();
  await completeWelcome(nats.store);
  await save('budget-test', 'budget.ceiling_set', limit);
  await save('budget-test', 'provider.managed_calls_enabled', enabled);
}

/** Choose the chat model and record whether it is paused. */
async function bind(state: string = activeBinding, model: string = defaultModel, revision = enabled.revision)
{
  const choice = { ...enabled, revision, kind: siloDefault, dependantId: 'test', task: 'chat_turn',
    model, previousBindingSequence: 0, state };
  await save('provider-primary', 'provider.model_binding_set', choice);
}

/** Confirm a working provider is required before checking welcome or model grants. */
async function setupOrder()
{
  const use = vi.fn(grant);
  const tokens = { providerVerification: vi.fn(), chatGptLink: vi.fn() };
  const planVerification = { gatewayCommandUrl: 'https://models.invalid', tokens };
  const options = { store: nats.store, silo: 'test', managedOnly: true, planVerification };
  const context = { memberId: ActorId.Alice, assistantId: 'agent' };
  const setupResult = expect(await personalChatSetup(options, context, use));
  setupResult.toEqual({ personalChatIssue: providerIssue });
  await appendWelcomeExample(nats.store, 'onboarding.survey_skipped');
  assert.equal(await check(true, use), providerIssue);
  await save('budget-test', 'budget.ceiling_set', limit);
  await selectModels();
  await bind();
  assert.equal(await check(true, use), providerIssue);
  assert.equal(await check(false, use), welcomeIssue);
  await save('budget-test', 'provider.managed_calls_enabled', enabled);
  const awaitingWelcome = expect(await personalChatSetup(options, context, use));
  awaitingWelcome.toEqual({ personalChatIssue: welcomeIssue });
  await bind(pausedBinding);
  const paused = expect(await personalChatSetup(options, context, use));
  paused.toEqual({ personalChatIssue: providerIssue });
  await bind();
  const chatGptLinkCheck = expect(tokens.chatGptLink);
  chatGptLinkCheck.not.toHaveBeenCalled();
  const useCheck = expect(use);
  useCheck.not.toHaveBeenCalled();
  await completeWelcome(nats.store);
  assert.equal(await check(true, use), undefined);
  await bind(pausedBinding);
  assert.equal(await check(true, use), providerIssue);
}

/** Let a new member complete welcome while waiting for an assistant. */
async function pendingAssistant()
{
  const joined = event('member-joined');
  await nats.seed([joined]);
  const context = { memberId: ActorId.Alice, assistantId: null };
  const options = { store: nats.store, silo: 'test', managedOnly: true };
  const use = vi.fn(grant);
  const setupResult = expect(await personalChatSetup(options, context, use));
  setupResult.toEqual({ personalChatIssue: welcomeIssue });
  await completeWelcome(nats.store);
  const afterWelcome = expect(await personalChatSetup(options, context, use));
  afterWelcome.toEqual({});
  const useCheck = expect(use);
  useCheck.not.toHaveBeenCalled();
}

/** Report a restore in progress without checking model access. */
async function readOnly()
{
  const options = { store: nats.store, silo: 'test', managedOnly: true, readOnly: true };
  const context = { memberId: ActorId.Alice, assistantId: 'agent' };
  const use = vi.fn(grant);
  const setupResult = expect(await personalChatSetup(options, context, use));
  setupResult.toEqual({ personalChatIssue: 'read_only' });
  const useCheck = expect(use);
  useCheck.not.toHaveBeenCalled();
}

/** Require separate grants for the member and assistant. */
async function modelPermissions()
{
  await configure();
  assert.equal(await check(), providerIssue);
  await bind();
  const use = vi.fn(grant);
  use.mockResolvedValueOnce(allowed);

  /** Allow the member and deny the same model to the assistant. */
  function assistantDenied(kind: string)
  {
    if (kind === BudgetScope.Assistant)
      return Promise.resolve(denied);
    return grant();
  }
  assert.equal(await check(true, assistantDenied), 'model_access');
  assert.equal(await check(true, use), undefined);
  const useCheck = expect(use);
  useCheck.toHaveBeenCalledWith('person', ActorId.Alice, 'model', defaultModel);
  useCheck.toHaveBeenCalledWith('assistant', 'agent', 'model', defaultModel);
}

/** Keep another assistant’s spending stop separate from this chat. */
async function budgetStops()
{
  await configure();
  await bind();
  const stopped = { scope: BudgetScope.Assistant, scopeId: 'another', ceilingCents: 0, setBy: ActorId.Alice };
  await save('budget-test', 'budget.ceiling_set', stopped);
  assert.equal(await check(), undefined);
  await save('budget-test', 'budget.ceiling_set', { ...stopped, scopeId: 'agent' });
  assert.equal(await check(), spendingIssue);
  const restored = { ...stopped, scopeId: 'agent', ceilingCents: 100 };
  await save('budget-test', 'budget.ceiling_set', restored);
  assert.equal(await check(), undefined);
}

/** Recognise an invitation that explicitly excludes a personal assistant. */
async function unassigned()
{
  const join = event('member-joined');
  const data = { ...join.data, personalAssistant: 'none' };
  await nats.seed([{ ...join, data }]);
  const context = { memberId: ActorId.Alice, assistantId: null };
  const options = { store: nats.store, silo: 'test', managedOnly: true };
  const setupResult = expect(await personalChatSetup(options, context, grant));
  setupResult.toEqual({ personalChatIssue: 'unassigned' });
}

/** Refuse a binding that still names a removed model until it is available again. */
async function removedModel()
{
  await configure();
  await bind(activeBinding, alternateModel);
  assert.equal(await check(), undefined);
  const removed = { ...provider, revision: 4, models: [defaultModel] };
  await save('provider-primary', 'provider.models_selected', removed);
  assert.equal(await check(), providerIssue);
  const restored = { ...provider, revision: 5, models: [alternateModel] };
  await save('provider-primary', 'provider.models_selected', restored);
  assert.equal(await check(), undefined);
}

/** Refuse an otherwise valid selection when the pricing table has no current tariff. */
async function retiredModel()
{
  await configure();
  const selection = { ...provider, revision: 4, models: [retiredTariff] };
  await save('provider-primary', 'provider.models_selected', selection);
  await bind(activeBinding, retiredTariff, selection.revision);
  assert.equal(await check(), providerIssue);
}

/** Stop new chats after settlement exceeds the limit and resume when it rises. */
async function postEventLimit()
{
  await configure();
  await bind(activeBinding, alternateModel);
  const low = { scope: BudgetScope.Assistant, scopeId: 'agent', ceilingCents: 1, setBy: ActorId.Alice };
  await save('budget-test', 'budget.ceiling_set', low);
  assert.equal(await check(), undefined);
  const modelCall = { model: alternateModel, priceTableId, computerId: 'computer',
    assistantId: 'agent', requesterId: ActorId.Alice, conversationId: 'conversation',
    turnId: 'turn', threadId: 'thread', payingGroupId: 'personal',
    contextDigest: 'a'.repeat(64), requestId: 'request' };
  const call = { reservationId: 'call', permitId: 'call', amountCents: 0,
    payingGroupId: 'personal', assistantId: 'agent', modelCall };
  const started = event('started', 'budget-test', 'budget.reserved');
  const time = new Date().toISOString();
  await nats.seed([{ ...started, time, data: call }]);
  await bind(activeBinding, defaultModel);
  assert.equal(await check(), undefined);
  const finished = event('finished', 'budget-test', 'budget.settled');
  const data = { reservationId: 'call', permitId: 'call', settledCents: 2 };
  await nats.seed([{ ...finished, time, data }]);
  assert.equal(await check(), spendingIssue);
  await save('budget-test', 'budget.ceiling_set', { ...low, ceilingCents: 3 });
  assert.equal(await check(), undefined);
}

beforeEach(start);
afterEach(close);
it('recognises an invitation without a personal assistant', unassigned);
it('blocks a still active chat binding after the model is removed', removedModel);
it('rejects a saved chat model that no longer has an active tariff', retiredModel);
it('keeps chat ready with one cent left and blocks after an actual overrun', postEventLimit);
it('asks for a usable model before welcome and holds chat until welcome is saved', setupOrder);
it('does not require a provider for a member still awaiting their assistant', pendingAssistant);
it('reports read-only restore mode before other obstacles', readOnly);
it('checks the actual chat model for both the person and the assistant', modelPermissions);
it('respects current spending stops without blocking other assistants', budgetStops);
