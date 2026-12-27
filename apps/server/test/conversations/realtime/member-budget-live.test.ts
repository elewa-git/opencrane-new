/** @file Check which budget details each member receives on their own live connection. */
import assert from 'node:assert/strict';
import type { z } from 'zod';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { until } from '@opencrane/authz/testing';
import { serverMessageSchema } from '@opencrane/protocol-connection-socket';
import type { MemberBudget } from '@opencrane/protocol-models-budgets/types';
import type { messageJsonSchema } from '@opencrane/protocol-json';
import { socketClose } from '../../support/sockets/socket-close.ts';
import { chatContextFixture } from '../../support/conversations/chat-context-fixture.ts';

/** Check the wire name independently of the contract used to read the reply. */
const contextReply = 'context';

let fixture: Awaited<ReturnType<typeof chatContextFixture>>;

async function setup(): Promise<void>
{
  fixture = await chatContextFixture();
  await fixture.assistant('personal-alice', 'alice');
  await fixture.assistant('personal-bob', 'bob');
  await fixture.budgetLimit('personal-alice', 2000);
  await fixture.budgetLimit('personal-bob', 1000);
}
beforeEach(setup, 120_000);

async function cleanup(): Promise<void>
{
  await fixture?.close();
}
afterEach(cleanup);

function latestBudget(messages: z.output<typeof messageJsonSchema>[]): MemberBudget | undefined
{
  const latest = messages.at(-1);
  const parsed = serverMessageSchema.safeParse(latest);
  if (!parsed.success || parsed.data.type !== contextReply)
    return undefined;
  return parsed.data.budget;
}

async function deliversPrivateUpdates(): Promise<void>
{
  const alice = await fixture.connect('identity-alice', true);
  await alice.firstOutcome;
  const initial = expect(latestBudget(alice.messages));
  initial.toMatchObject({
    limitCents: 2000, usedCents: 0, leftCents: 2000, models: [],
  });
  await fixture.charge('bob', 'gpt-6-astra', 900);
  await fixture.charge('alice', 'gpt-6.1-sol', 40);
  await fixture.charge('alice', 'gpt-6-luna', 3);
  function chargesArrived(): boolean
  {
    return latestBudget(alice.messages)?.usedCents === 43;
  }
  await until(chargesArrived);
  const charged = expect(latestBudget(alice.messages));
  charged.toMatchObject({
    limitCents: 2000, usedCents: 43, leftCents: 1957,
    models: [{ model: 'gpt-6-luna', usedCents: 3 }, { model: 'gpt-6.1-sol', usedCents: 40 }],
  });
  const bob = await fixture.connect('identity-bob', true);
  await bob.firstOutcome;
  const other = expect(latestBudget(bob.messages));
  other.toMatchObject({
    limitCents: 1000, usedCents: 900, leftCents: 100,
    models: [{ model: 'gpt-6-astra', usedCents: 900 }],
  });
  const closed = socketClose(alice.socket);
  await fixture.remove('alice');
  const [code] = await closed;
  assert.equal(code, 1008);
}
it('updates the existing socket with only the signed-in member’s budget and charges',
  deliversPrivateUpdates);

async function deliversMissingLimit(): Promise<void>
{
  await fixture.join('charlie', 'identity-charlie');
  const charlie = await fixture.connect('identity-charlie', true);
  await charlie.firstOutcome;
  const missing = expect(latestBudget(charlie.messages));
  missing.toMatchObject({
    limitCents: null, usedCents: 0, leftCents: null, models: [],
  });
}
it('reports no assigned limit without exposing another assistant’s budget', deliversMissingLimit);
