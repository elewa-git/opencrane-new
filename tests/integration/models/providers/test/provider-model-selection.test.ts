import { expect, it } from 'vitest';
import { decisionProvider } from '@opencrane/models/decision-provider';
import { managedFixture, provider } from '@opencrane/models-runtime-fixture/managed';

/** Binding a call to a model requires continuous availability through dispatch. */
async function refusesRestoredModel()
{
  const setup = await managedFixture();
  const store = setup.nats.store;
  const head = await store.head();
  const choice = { providerId: 'primary', model: 'gpt-6-luna' };
  const checked = await decisionProvider(store, 'test', choice, Infinity, head);
  const unchanged = { ...provider, revision: 4, models: ['gpt-6.1-sol', choice.model] };
  await setup.append('provider-primary', 'provider.models_selected', unchanged);
  expect(await checked.confirm(Infinity)).toBe(true);
  expect(await checked.confirm(Infinity)).toBe(false);
  const removed = { ...provider, revision: 5, models: ['gpt-6.1-sol'] };
  const restored = { ...provider, revision: 6, models: [choice.model] };
  await setup.append('provider-primary', 'provider.models_selected', removed);
  await setup.append('provider-primary', 'provider.models_selected', restored);
  await expect(checked.confirm(Infinity)).rejects.toThrow('Provider model removed');
  expect(setup.received()).toBe(0);
}

it('refuses a model removed and restored between dispatch checks', refusesRestoredModel);
