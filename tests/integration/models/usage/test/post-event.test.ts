import { afterEach, beforeEach, expect, it } from 'vitest';
import { natsFixture } from '@opencrane/nats-broker-fixture';
import { applyBudget } from '@opencrane/budgets-replay';
import { budgetSummary, totals } from '@opencrane/budgets-replay/totals';
import { BudgetActor } from '@opencrane/budgets-actor';
import { priceTableId } from '@opencrane/models-pricing';
import { envelope } from '@opencrane/event-store/model-event';
import { history } from '@opencrane/event-store/event-history';

let nats: Awaited<ReturnType<typeof natsFixture>>;
let actor: BudgetActor;
let clock: Date;

function now() {
  return clock;
}
function call(turnId: string, payingGroupId = 'sales') {
  return { model: 'gpt-6.1-sol', priceTableId, computerId: 'computer', assistantId: 'assistant',
    requesterId: 'alice', conversationId: 'chat', turnId, threadId: turnId,
    payingGroupId, contextDigest: '0'.repeat(64) };
}

async function setup() {
  nats = await natsFixture();
  clock = new Date('2026-12-13T10:00:00Z');
  actor = new BudgetActor(nats.store, 'test', now);
  await actor.start(100, 100, 'sales');
}

async function close() {
  await nats.close();
}
beforeEach(setup);
afterEach(close);

async function settle(id: string, outputTokens: number, inputTokens = 0) {
  await actor.effect(id, { inputTokens, outputTokens });
  const rows = await history(nats.store, 'effect-' + id, 'test');
  await actor.settleRecorded(id, rows.at(-1)!.event.id);
}

it('lets parallel calls finish over a group ceiling and blocks only its next call', async () => {
  await actor.configure({ scope: 'paying_group', scopeId: 'sales', ceilingCents: 1,
    setBy: 'admin' });
  const first = await actor.beginCall(call('a'));
  const second = await actor.beginCall(call('b'));
  expect(totals(actor.state, now())).toMatchObject({ monthCents: 0, reservedCents: 0 });
  await settle(first, 2000);
  expect(actor.state.stops).toEqual([]);
  await settle(second, 2000);
  expect(await history(nats.store, 'security-' + first, 'test')).toEqual([]);
  expect(totals(actor.state, now())).toMatchObject({ monthCents: 4, reservedCents: 0 });
  actor = new BudgetActor(nats.store, 'test', now);
  await actor.start();
  await expect(actor.beginCall(call('c'))).rejects.toThrow('Paying group spending cap');
  await expect(actor.beginCall(call('d', 'ops'))).resolves.toBeTypeOf('string');
  await actor.configure({ scope: 'paying_group', scopeId: 'sales', ceilingCents: 5,
    setBy: 'admin' });
  await expect(actor.beginCall(call('e'))).resolves.toBeTypeOf('string');
});

it('keeps missing usage pending without spending, then counts late usage only once', async () => {
  await actor.configure({ scope: 'global', dailyCeilingCents: 19, ceilingCents: 100, setBy: 'admin' });
  const first = await actor.beginCall(call('first'));
  await actor.uncertain(first, 'missing_usage');
  await expect(actor.beginCall(call('second'))).resolves.toBeTypeOf('string');
  await settle(first, 0, 100_000);
  await settle(first, 0, 100_000);
  expect(totals(actor.state, now())).toMatchObject({ todayCents: 19, reservedCents: 0 });
  expect(budgetSummary(actor.state, now()).dailyLimitReached).toBe(true);
  await expect(actor.beginCall(call('third'))).rejects.toThrow('daily');
  clock = new Date('2026-12-14T10:00:00Z');
  await expect(actor.beginCall(call('tomorrow'))).resolves.toBeTypeOf('string');
});


it('adds fractions before comparing with a ceiling, even after restart', async () => {
  await actor.configure({ scope: 'global', dailyCeilingCents: 1, ceilingCents: 100, setBy: 'admin' });
  for (let i = 0; i < 10; i++) {
    await settle(await actor.beginCall(call('tiny-' + i)), 100);
  }
  // Ten Sol replies of 100 tokens cost 0.95 cents together.
  expect(totals(actor.state, now()).monthCents).toBe(1);
  expect(budgetSummary(actor.state, now()).dailyLimitReached).toBe(false);
  actor = new BudgetActor(nats.store, 'test', now);
  await actor.start();
  await settle(await actor.beginCall(call('crossing')), 100);
  await expect(actor.beginCall(call('blocked'))).rejects.toThrow('daily');
});

it('attributes a late receipt to the original day even after the monthly reset', async () => {
  await actor.configure({ scope: 'global', dailyCeilingCents: 1, ceilingCents: 1, setBy: 'admin' });
  const earlier = now();
  const first = await actor.beginCall(call('before'));
  clock = new Date('2027-01-01T00:01:00Z');
  await actor.period();
  await settle(first, 2000);
  expect(totals(actor.state, earlier)).toMatchObject({ todayCents: 2, monthCents: 2 });
  expect(totals(actor.state, now())).toMatchObject({ todayCents: 0, monthCents: 0 });
  await expect(actor.beginCall(call('now'))).resolves.toBeTypeOf('string');
});

it('keeps the higher of two sub-cent receipts once through redelivery', async () => {
  const id = await actor.beginCall(call('conflict'));
  await settle(id, 800);
  await settle(id, 200);
  const before = await nats.store.head('budget-test');
  const reports = await history(nats.store, 'effect-' + id, 'test');
  for (const row of reports) await actor.settleRecorded(id, row.event.id);
  expect(await nats.store.head('budget-test')).toBe(before);
  expect(actor.state.reservations[0]).toMatchObject({
    settledCents: 1, usage: { inputTokens: 0, outputTokens: 800, priceTableId }, outcomeUnknown: true,
  });
});

it('rejects a settlement that disagrees with the reserved tariff or the reported tokens', async () => {
  const id = await actor.beginCall(call('original'));
  const receipt = { permitId: id, reservationId: id, settledCents: 1 };
  const usage = { inputTokens: 0, outputTokens: 800, priceTableId };
  const wrongTariff = envelope('test', 'budget-test', 'budget.settled',
    { ...receipt, usage: { ...usage, priceTableId: 'other' } }, 'wrong-tariff', clock);
  const wrongAmount = envelope('test', 'budget-test', 'budget.settled',
    { ...receipt, usage, settledCents: 2 }, 'wrong-amount', clock);
  expect(() => applyBudget(actor.state, wrongTariff)).toThrow('Settlement tariff changed');
  expect(() => applyBudget(actor.state, wrongAmount)).toThrow('Settlement amount does not match usage');
  expect(totals(actor.state, now()).monthCents).toBe(0);
});

it('replays an old refusal derived from a hold without blocking fresh calls', async () => {
  const old = envelope('test', 'budget-test', 'budget.reserved', {
    reservationId: 'old', permitId: 'old', amountCents: 5, payingGroupId: 'sales',
    assistantId: 'assistant', modelCall: call('old'),
  }, 'old', clock);
  const config = envelope('test', 'budget-test', 'budget.ceiling_set', {
    scope: 'paying_group', scopeId: 'sales', ceilingCents: 5, setBy: 'admin',
  }, 'previous-limit', clock);
  const refused = envelope('test', 'budget-test', 'budget.exhausted', {
    stopId: config.id, work: { conversationId: 'chat', turnId: 'refused' },
  }, 'old-refusal', clock);
  await nats.seed([old, config, refused]);
  actor = new BudgetActor(nats.store, 'test', now);
  await actor.start();
  await expect(actor.beginCall(call('refused'))).rejects.toThrow('spending cap');
  await expect(actor.beginCall(call('fresh'))).resolves.toBeTypeOf('string');
  expect(totals(actor.state, now())).toMatchObject({ monthCents: 0, reservedCents: 0 });
});

it('keeps a turn rejected by an old estimate closed and admits new work', async () => {
  const limit = actor.state.limits[0]!;
  const refusal = envelope('test', 'budget-test', 'budget.exhausted', {
    reasons: [{ ...limit, reason: 'bound_refused', attemptedBoundCents: 101 }],
    work: { conversationId: 'chat', turnId: 'refused' },
  }, 'estimate', clock);
  await nats.seed([refusal]);
  actor = new BudgetActor(nats.store, 'test', now);
  await actor.start();
  await expect(actor.beginCall(call('refused'))).rejects.toThrow('spending cap');
  await expect(actor.beginCall(call('fresh'))).resolves.toBeTypeOf('string');
});

it.each([
  { usage: { inputTokens: 0, outputTokens: 100_000, priceTableId: 'unrelated' } },
  { usage: { inputTokens: 0, outputTokens: 20, priceTableId } },
  { usage: { inputTokens: 0, outputTokens: 0, cachedInputTokens: 1, priceTableId } },
  { tool: 'gpt-6-astra' },
  { computerId: 'other' },
])('keeps a mismatched report for review without inflating a valid charge %o', async patch => {
  const id = await actor.beginCall(call('disputed'));
  const invalid = envelope('test', 'effect-' + id, 'effect.observed', {
    permitId: id, computerId: 'computer', tool: 'gpt-6.1-sol', destination: 'openai',
    outcome: 'success', costCents: 95, usage: { inputTokens: 0, outputTokens: 100_000, priceTableId },
    ...patch,
  }, 'invalid-observation', clock);
  await nats.seed([invalid]);
  await actor.settleRecorded(id, invalid.id);
  expect(actor.state.reservations[0]?.settledCents).toBeUndefined();
  await settle(id, 800);
  expect(actor.state.reservations[0]).toMatchObject({
    settledCents: 1, usage: { inputTokens: 0, outputTokens: 800, priceTableId }, outcomeUnknown: true,
  });
  expect(totals(actor.state, now()).monthCents).toBe(1);
});
