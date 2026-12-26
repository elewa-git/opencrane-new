import type { EventPayload } from '@opencrane/events-definitions/types';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { event, natsFixture } from '@opencrane/event-store/testing';
import { providerSecretRef } from '@opencrane/models/providers';
import { priceTableId } from '@opencrane/models-pricing';
import { completeWelcome, appendWelcomeExample } from './support/onboarding/completed-welcome.ts';
import { personalChatSetup } from '../src/chat/personal-chat-setup.ts';

let nats: Awaited<ReturnType<typeof natsFixture>>;
let counter = 0;
const provider = { providerId: 'primary', revision: 3, changedBy: 'alice' };
const enabled = { ...provider, expectedProviderSequence: 0 };
const limit = { scope: 'global', dailyCeilingCents: 500, ceilingCents: 2000,
  setBy: 'alice', defaultPayingGroupId: 'personal' };

async function save(subject: string, type: string, data: EventPayload) {
  const item = { ...event(`setup-${++counter}`, subject), type, data };
  await nats.seed([item]);
}

async function start() {
  nats = await natsFixture();
}

async function close() {
  await nats?.close();
}

const allowed = { status: 'ok' as const, allowed: true };
const denied = { status: 'ok' as const, allowed: false };
function grant() {
  return Promise.resolve(allowed);
}

async function check(managedOnly = true, use: Parameters<typeof personalChatSetup>[2] = grant) {
  const options = { store: nats.store, silo: 'test', managedOnly };
  const context = { memberId: 'alice', assistantId: 'agent' };
  const setup = await personalChatSetup(options, context, use);
  return setup.personalChatIssue;
}

async function selectModels() {
  const created = { ...provider, revision: 1, name: 'Primary', provider: 'openai' };
  await save('provider-primary', 'provider.created', created);
  const key = event('provider-key', 'provider-primary');
  const secretRef = providerSecretRef('test', provider.providerId, key.commandId);
  const data = { ...provider, revision: 2, secretRef };
  await nats.seed([{ ...key, type: 'provider.key_saved', data }]);
  const selection = { ...provider, models: ['gpt-6-luna', 'gpt-6.1-sol'] };
  await save('provider-primary', 'provider.models_selected', selection);
}

async function configure() {
  await selectModels();
  await completeWelcome(nats.store);
  await save('budget-test', 'budget.ceiling_set', limit);
  await save('budget-test', 'provider.managed_calls_enabled', enabled);
}

async function bind(state = 'active', model = 'gpt-6-luna', revision = enabled.revision) {
  const choice = { ...enabled, revision, kind: 'silo_default', dependantId: 'test', task: 'chat_turn',
    model, previousBindingSequence: 0, state };
  await save('provider-primary', 'provider.model_binding_set', choice);
}

async function setupOrder() {
  const use = vi.fn(grant);
  const tokens = { providerVerification: vi.fn(), chatGptLink: vi.fn() };
  const planVerification = { decisionUrl: 'https://models.invalid', tokens };
  const options = { store: nats.store, silo: 'test', managedOnly: true, planVerification };
  const context = { memberId: 'alice', assistantId: 'agent' };
  expect(await personalChatSetup(options, context, use)).toEqual({ personalChatIssue: 'provider' });
  await appendWelcomeExample(nats.store, 'onboarding.survey_skipped');
  expect(await check(true, use)).toBe('provider');
  await save('budget-test', 'budget.ceiling_set', limit);
  await selectModels();
  await bind();
  expect(await check(true, use)).toBe('provider');
  expect(await check(false, use)).toBe('welcome');
  await save('budget-test', 'provider.managed_calls_enabled', enabled);
  expect(await personalChatSetup(options, context, use)).toEqual({ personalChatIssue: 'welcome' });
  await bind('paused');
  expect(await personalChatSetup(options, context, use)).toEqual({ personalChatIssue: 'provider' });
  await bind();
  expect(tokens.chatGptLink).not.toHaveBeenCalled();
  expect(use).not.toHaveBeenCalled();
  await completeWelcome(nats.store);
  expect(await check(true, use)).toBeUndefined();
  await bind('paused');
  expect(await check(true, use)).toBe('provider');
}

async function pendingAssistant() {
  const joined = event('member-joined');
  await nats.seed([joined]);
  const context = { memberId: 'alice', assistantId: null };
  const options = { store: nats.store, silo: 'test', managedOnly: true };
  const use = vi.fn(grant);
  expect(await personalChatSetup(options, context, use)).toEqual({ personalChatIssue: 'welcome' });
  await completeWelcome(nats.store);
  expect(await personalChatSetup(options, context, use)).toEqual({});
  expect(use).not.toHaveBeenCalled();
}

async function readOnly() {
  const options = { store: nats.store, silo: 'test', managedOnly: true, readOnly: true };
  const context = { memberId: 'alice', assistantId: 'agent' };
  const use = vi.fn(grant);
  expect(await personalChatSetup(options, context, use)).toEqual({ personalChatIssue: 'read_only' });
  expect(use).not.toHaveBeenCalled();
}

async function modelPermissions() {
  await configure();
  expect(await check()).toBe('provider');
  await bind();
  const use = vi.fn(grant);
  use.mockResolvedValueOnce(allowed);
  function assistantDenied(kind: string) {
    if (kind === 'assistant') return Promise.resolve(denied);
    return grant();
  }
  expect(await check(true, assistantDenied)).toBe('model_access');
  expect(await check(true, use)).toBeUndefined();
  expect(use).toHaveBeenCalledWith('person', 'alice', 'model', 'gpt-6-luna');
  expect(use).toHaveBeenCalledWith('assistant', 'agent', 'model', 'gpt-6-luna');
}

async function budgetStops() {
  await configure();
  await bind();
  const stopped = { scope: 'assistant', scopeId: 'another', ceilingCents: 0, setBy: 'alice' };
  await save('budget-test', 'budget.ceiling_set', stopped);
  expect(await check()).toBeUndefined();
  await save('budget-test', 'budget.ceiling_set', { ...stopped, scopeId: 'agent' });
  expect(await check()).toBe('spending');
  const restored = { ...stopped, scopeId: 'agent', ceilingCents: 100 };
  await save('budget-test', 'budget.ceiling_set', restored);
  expect(await check()).toBeUndefined();
}

async function unassigned() {
  const join = event('member-joined');
  const data = { ...join.data, personalAssistant: 'none' };
  await nats.seed([{ ...join, data }]);
  const context = { memberId: 'alice', assistantId: null };
  const options = { store: nats.store, silo: 'test', managedOnly: true };
  expect(await personalChatSetup(options, context, grant)).toEqual({ personalChatIssue: 'unassigned' });
}

async function removedModel() {
  await configure();
  await bind('active', 'gpt-6.1-sol');
  expect(await check()).toBeUndefined();
  const removed = { ...provider, revision: 4, models: ['gpt-6-luna'] };
  await save('provider-primary', 'provider.models_selected', removed);
  expect(await check()).toBe('provider');
  const restored = { ...provider, revision: 5, models: ['gpt-6.1-sol'] };
  await save('provider-primary', 'provider.models_selected', restored);
  expect(await check()).toBeUndefined();
}

async function retiredModel() {
  await configure();
  const selection = { ...provider, revision: 4, models: ['gpt-5-nano'] };
  await save('provider-primary', 'provider.models_selected', selection);
  await bind('active', 'gpt-5-nano', selection.revision);
  expect(await check()).toBe('provider');
}

async function postEventLimit() {
  await configure();
  await bind('active', 'gpt-6.1-sol');
  const low = { scope: 'assistant', scopeId: 'agent', ceilingCents: 1, setBy: 'alice' };
  await save('budget-test', 'budget.ceiling_set', low);
  expect(await check()).toBeUndefined();
  const modelCall = { model: 'gpt-6.1-sol', priceTableId, computerId: 'computer',
    assistantId: 'agent', requesterId: 'alice', conversationId: 'conversation',
    turnId: 'turn', threadId: 'thread', payingGroupId: 'personal',
    contextDigest: 'a'.repeat(64), requestId: 'request' };
  const call = { reservationId: 'call', permitId: 'call', amountCents: 0,
    payingGroupId: 'personal', assistantId: 'agent', modelCall };
  const started = event('started', 'budget-test', 'budget.reserved');
  const time = new Date().toISOString();
  await nats.seed([{ ...started, time, data: call }]);
  await bind('active', 'gpt-6-luna');
  expect(await check()).toBeUndefined();
  const finished = event('finished', 'budget-test', 'budget.settled');
  const data = { reservationId: 'call', permitId: 'call', settledCents: 2 };
  await nats.seed([{ ...finished, time, data }]);
  expect(await check()).toBe('spending');
  await save('budget-test', 'budget.ceiling_set', { ...low, ceilingCents: 3 });
  expect(await check()).toBeUndefined();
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
