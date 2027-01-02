/** @file Check the effect of retiring a provider on existing connections. */
import { expect, it, onTestFinished, vi } from 'vitest';
import type { EventPayload } from '@opencrane/events-definitions/types';
import { getEventDefinition } from '@opencrane/events/event-lookup';
import { parseEventByType } from '@opencrane/events/parse';
import { applyProvider } from '@opencrane/projections-models-providers/state';
import { decisionProvider } from '@opencrane/models-providers-policy';
import { envelope } from '@opencrane/event-store/model-event';
import { managedFixture, provider, credential } from '@opencrane/models-runtime-fixture/managed';
import { data } from '@opencrane/events-envelope/fields';
import { until } from '@opencrane/authz-fixture';

const choice = { kind: 'assistant', dependantId: 'assistant', task: 'chat_turn',
  old: { providerId: 'primary', model: 'gpt-6-luna', state: 'active', bindingSequence: 42 },
  next: { state: 'paused', model: 'gpt-6-luna' } };
const retirement = { ...provider, expectedProviderSequence: 7, choices: [choice] };

function retiredEvent(payload: EventPayload = retirement) {
  return envelope('test', 'provider-primary', 'provider.retired', payload);
}

function rejectsIncompleteRetirementFacts() {
  const definition = getEventDefinition('provider.retired');
  expect(definition).toBeDefined();
  const schema = definition!.dataSchema;
  expect(schema.safeParse(retirement).success).toBe(true);
  const invalidPayloads = [
    { ...retirement, choices: [{ ...choice, old: { ...choice.old, providerId: 'foreign' } }] },
    { ...retirement, choices: [choice, choice] },
    { ...retirement, choices: [{ ...choice, next: { state: 'active', model: 'gpt-6-luna' } }] },
    { ...retirement, choices: [{ ...choice, next: { ...choice.next, providerId: 'other' } }] },
    { ...retirement, choices: [{ ...choice, old: { ...choice.old, bindingSequence: -1 } }] },
    { ...retirement, choices: [{ ...choice, old: { providerId: 'primary',
      model: 'gpt-6-luna', bindingSequence: 42 } }] },
    { ...retirement, silo: 'foreign' },
    { ...retirement, key: 'private-fixture-value' },
    { ...retirement, choices: [{ ...choice, instructions: 'private-fixture-value' }] },
    { ...retirement, choices: [{ ...choice, modelArguments: 'private-fixture-value' }] },
  ];
  for (const payload of invalidPayloads) {
    const result = schema.safeParse(payload);
    expect(result.success).toBe(false);
  }
}
it('accepts only complete, same-connection, unambiguous retirement facts',
  rejectsIncompleteRetirementFacts);

function keepsRetiredMetadataAfterLateResult() {
  const created = envelope('test', 'provider-primary', 'provider.created', {
    ...provider, revision: 1, provider: 'openai', name: 'Primary',
  });
  const saved = envelope('test', 'provider-primary', 'provider.key_saved', {
    ...provider, revision: 2, secretRef: `secret:provider-${'0'.repeat(64)}`,
  });
  const selected = envelope('test', 'provider-primary', 'provider.models_selected', {
    ...provider, models: ['gpt-6-luna'],
  });
  let state = applyProvider(undefined, created, 1);
  state = applyProvider(state, saved, 2);
  state = applyProvider(state, selected, 3);
  const retirementRecord = retiredEvent();
  state = applyProvider(state, retirementRecord, 4);
  const late = envelope('test', 'provider-primary', 'provider.verification_recorded', {
    ...provider, kind: 'reachability', attemptId: 'check', outcome: 'pass',
  });
  state = applyProvider(state, late, 5);
  expect(state).toMatchObject({ name: 'Primary', retired: { changeId: retirementRecord.id },
    reachable: { outcome: 'pass' } });
}
it('folds retirement without losing metadata and does not reactivate on a late result',
  keepsRetiredMetadataAfterLateResult);

async function refusesRetirementBeforeDispatch() {
  const setup = await managedFixture();
  const head = await setup.nats.store.head();
  const checked = await decisionProvider(setup.nats.store, 'test',
    { providerId: 'primary', model: 'gpt-6-luna' }, performance.now() + 2000, head);
  await setup.append('provider-primary', 'provider.retired', retirement);
  await expect(checked.confirm(performance.now() + 2000)).rejects.toThrow('Provider unavailable');
  const refusal = await setup.call();
  expect(refusal.status).toBe(403);
  expect(refusal.text).not.toContain(credential);
  expect(setup.received()).toBe(0);
}
it('refuses a saved retirement at the final dispatch check with a lagging projection',
  refusesRetirementBeforeDispatch);

async function releasesUnsentHoldAfterRetirement() {
  const setup = await managedFixture();
  const append = setup.nats.store.append.bind(setup.nats.store);
  let saved = false;
  async function afterAudit(command: Parameters<typeof append>[0]) {
    const result = await append(command);
    const parsed = parseEventByType(command.event);
    if (!saved && parsed.success && parsed.event.type === 'decision.recorded' &&
        data(parsed.event)['outcome'] === 'allow') {
      saved = true;
      await setup.append('provider-primary', 'provider.retired', retirement);
    }
    return result;
  }
  const spy = vi.spyOn(setup.nats.store, 'append').mockImplementation(afterAudit);
  onTestFinished(spy.mockRestore.bind(spy));
  expect((await setup.call()).status).toBe(503);
  expect(saved).toBe(true);
  expect(setup.received()).toBe(0);
  expect(setup.actor.state.reservations[0]?.settledCents).toBe(0);
}
it('refuses retirement saved after allow audit and releases an unsent hold',
  releasesUnsentHoldAfterRetirement);

async function inFlightRetirement() {
  const setup = await managedFixture();
  function providerReceived() {
    return setup.received() === 1;
  }
  function admissionObserved() {
    return setup.admitted.length === 1;
  }
  setup.hold();
  const pendingCall = setup.call();
  await until(providerReceived);
  await until(admissionObserved);
  expect(setup.actor.state.reservations[0]?.settledCents).toBeUndefined();
  try {
    await setup.append('provider-primary', 'provider.retired', retirement);
    expect(setup.actor.state.reservations[0]?.settledCents).toBeUndefined();
  } finally {
    setup.release();
  }
  const response = await pendingCall;
  expect(response.status).toBe(200);
  expect(response.text).toContain('response.completed');
  await setup.settled();
  expect(setup.received()).toBe(1);
  expect(setup.actor.state.reservations[0]?.settledCents).toBe(1);
  expect((await setup.call()).status).toBe(403);
}
it('finishes a streaming response admitted before retirement and keeps its charge',
  inFlightRetirement);
