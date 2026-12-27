import { afterEach, beforeEach, expect, it } from 'vitest';
import { natsFixture } from '@opencrane/nats-broker-fixture';
import { BudgetActor } from '@opencrane/budgets-actor';
import { priceTableId } from '@opencrane/models-pricing';
import { history } from '@opencrane/event-store/event-history';

let nats: Awaited<ReturnType<typeof natsFixture>>;
let actor: BudgetActor;
let clock: Date;
const remedy = '; ask an Owner or Admin or wait for the next UTC budget period';

function now() {
  return clock;
}

function call(turnId: string, payingGroupId = 'group', assistantId = 'assistant') {
  return {
    model: 'gpt-6-luna', priceTableId, computerId: 'computer', assistantId,
    requesterId: 'alice', conversationId: 'conversation', turnId, threadId: turnId,
    payingGroupId, contextDigest: '0'.repeat(64),
  };
}

async function initialise() {
  nats = await natsFixture();
  clock = new Date('2026-10-10T12:00:00Z');
  actor = new BudgetActor(nats.store, 'test', now);
  await actor.start(100, 100, 'group');
}

async function close() {
  await nats.close();
}

beforeEach(initialise);
afterEach(close);

async function spend(cents: number) {
  const id = await actor.beginCall(call('spent'));
  const outputTokens = Math.ceil(cents * 1_000_000_000 / 47_500);
  await actor.effect(id, { inputTokens: 0, outputTokens });
  const rows = await history(nats.store, 'effect-' + id, 'test');
  await actor.settleRecorded(id, rows.at(-1)!.event.id);
}

const limits = [
  { scope: 'global', kind: 'monthly', label: 'Silo spending cap reached (monthly)' },
  { scope: 'global', kind: 'daily', label: 'Silo spending cap reached (daily)' },
  { scope: 'paying_group', kind: 'monthly', label: 'Paying group spending cap reached' },
  { scope: 'assistant', kind: 'monthly', label: 'Assistant spending cap reached' },
] as const;
type Limit = (typeof limits)[number];

async function configure(limit: Limit, ceilingCents: number) {
  if (limit.scope === 'global') {
    const settings = limit.kind === 'daily'
      ? { ceilingCents: actor.state.ceilingCents, dailyCeilingCents: ceilingCents }
      : { ceilingCents };
    await actor.configure({ scope: 'global', ...settings, setBy: 'alice' });
    return;
  }
  const scopeId = limit.scope === 'paying_group' ? 'group' : 'assistant';
  await actor.configure({ scope: limit.scope, scopeId, ceilingCents, setBy: 'alice' });
}

async function keepsSpecificReason(limit: Limit) {
  await configure(limit, 1);
  await spend(1);
  const expectedMessage = limit.label + remedy;
  await expect(actor.beginCall(call('refused'))).rejects.toThrow(expectedMessage);
  const stop = actor.state.stops[0]!;
  expect(stop.reasons).toHaveLength(1);
  expect(stop.reasons[0]).toMatchObject({ scope: limit.scope, kind: limit.kind,
    reason: 'limit_reached', ceilingCents: 1, settledCents: 1, attemptedBoundCents: 0 });
  await expect(actor.beginCall(call('later'))).rejects.toThrow(expectedMessage);
  const rows = await history(nats.store, 'budget-test', 'test');
  expect(rows.at(-1)?.event.data).toEqual({ stopId: stop.id,
    work: { conversationId: 'conversation', turnId: 'later' } });

  await configure(limit, 100);
  clock = new Date('2026-11-01T00:00:00Z');
  actor = new BudgetActor(nats.store, 'test', now);
  await actor.start();
  expect(actor.state.stops[0]).toEqual(stop);
  await expect(actor.beginCall(call('refused'))).rejects.toThrow(expectedMessage);
  await expect(actor.beginCall(call('later'))).rejects.toThrow(expectedMessage);
  await expect(actor.beginCall(call('fresh'))).resolves.toBeTypeOf('string');
}

it.each(limits)('keeps the $scope $kind cap in the reply and saved reason after replay',
  keepsSpecificReason);

async function namesConfigurationStop(limit: Limit) {
  await configure(limit, 0);
  await expect(actor.beginCall(call('refused'))).rejects.toThrow(limit.label + remedy);
  expect(actor.state.stops[0]?.reasons).toEqual([
    expect.objectContaining({ scope: limit.scope, kind: limit.kind, reason: 'zero_ceiling' }),
  ]);
}

it.each(limits)('names the $scope $kind cap when its zero ceiling refuses a turn',
  namesConfigurationStop);

async function namesOnlyApplicableReasons() {
  for (const limit of limits) {
    await configure(limit, 1);
  }
  await spend(1);
  const allReasons = 'Silo spending cap reached (monthly); Silo spending cap reached (daily); ' +
    'Paying group spending cap reached; Assistant spending cap reached' + remedy;
  await expect(actor.beginCall(call('refused'))).rejects.toThrow(allReasons);
  expect(actor.state.stops[0]?.reasons).toHaveLength(4);

  const siloReasons = 'Silo spending cap reached (monthly); ' +
    'Silo spending cap reached (daily)' + remedy;
  const otherCall = call('other', 'other-group', 'other-assistant');
  await expect(actor.beginCall(otherCall)).rejects.toThrow(siloReasons);
  for (const limit of limits) {
    await configure(limit, 100);
  }
  actor = new BudgetActor(nats.store, 'test', now);
  await actor.start();
  await expect(actor.beginCall(otherCall)).rejects.toThrow(siloReasons);
  await expect(actor.beginCall(call('refused'))).rejects.toThrow(allReasons);
}

it('names several caps only when the saved stop reasons apply to that work',
  namesOnlyApplicableReasons);
