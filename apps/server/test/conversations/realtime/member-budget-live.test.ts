import { once } from 'node:events';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { until } from '@opencrane/authz/testing';
import { serverMessageSchema } from '@opencrane/protocol/messages';
import type { MemberBudget } from '@opencrane/protocol-models-budgets/types';
import { chatContextFixture } from '../../support/conversations/chat-context-fixture.ts';

let fixture: Awaited<ReturnType<typeof chatContextFixture>>;

async function setup(): Promise<void> {
  fixture = await chatContextFixture();
  await fixture.assistant('personal-alice', 'alice');
  await fixture.assistant('personal-bob', 'bob');
  await fixture.budgetLimit('personal-alice', 2000);
  await fixture.budgetLimit('personal-bob', 1000);
}
beforeEach(setup, 120_000);

async function cleanup(): Promise<void> {
  await fixture?.close();
}
afterEach(cleanup);

function latestBudget(messages: unknown[]): MemberBudget | undefined {
  const parsed = serverMessageSchema.safeParse(messages.at(-1));
  if (!parsed.success || parsed.data.type !== 'context') {
    return undefined;
  }
  return parsed.data.budget;
}

async function deliversPrivateUpdates(): Promise<void> {
  const alice = await fixture.connect('identity-alice', true);
  await alice.firstOutcome;
  expect(latestBudget(alice.messages)).toMatchObject({
    limitCents: 2000, usedCents: 0, leftCents: 2000, models: [],
  });
  await fixture.charge('bob', 'gpt-6-astra', 900);
  await fixture.charge('alice', 'gpt-6.1-sol', 40);
  await fixture.charge('alice', 'gpt-6-luna', 3);
  function chargesArrived(): boolean {
    return latestBudget(alice.messages)?.usedCents === 43;
  }
  await until(chargesArrived);
  expect(latestBudget(alice.messages)).toMatchObject({
    limitCents: 2000, usedCents: 43, leftCents: 1957,
    models: [{ model: 'gpt-6-luna', usedCents: 3 }, { model: 'gpt-6.1-sol', usedCents: 40 }],
  });
  const bob = await fixture.connect('identity-bob', true);
  await bob.firstOutcome;
  expect(latestBudget(bob.messages)).toMatchObject({
    limitCents: 1000, usedCents: 900, leftCents: 100,
    models: [{ model: 'gpt-6-astra', usedCents: 900 }],
  });
  const closed = once(alice.socket, 'close');
  await fixture.remove('alice');
  expect((await closed)[0]).toBe(1008);
}
it('updates the existing socket with only the signed-in member’s budget and charges',
  deliversPrivateUpdates);

async function deliversMissingLimit(): Promise<void> {
  await fixture.join('charlie', 'identity-charlie');
  const charlie = await fixture.connect('identity-charlie', true);
  await charlie.firstOutcome;
  expect(latestBudget(charlie.messages)).toMatchObject({
    limitCents: null, usedCents: 0, leftCents: null, models: [],
  });
}
it('reports no assigned limit without exposing another assistant’s budget', deliversMissingLimit);
