import { expect, it } from 'vitest';
import type { EventEnvelope } from '@opencrane/events';
import { envelope } from '../src/actor.ts';
import { applyBudget, budgetSummary, costCents, emptyBudget, priceTableId, roundedCents,
  settledUnits, totals, wholeCents, type BudgetState } from '../src/state.ts';

type Scope = { scope: 'paying_group' | 'assistant'; scopeId: string };
const groups = ['group-a', 'group-b', 'group-c'];
const assistants = ['assistant-a', 'assistant-b', 'assistant-c'];
const days = ['2026-11-29', '2026-11-30', '2026-12-01', '2026-12-02'];

/** The walk over every reservation that `totals` used before it kept running sums. */
function referenceUsage(state: BudgetState, now: Date, scope?: Scope) {
  const day = now.toISOString().slice(0, 10), month = day.slice(0, 7);
  let today = 0n, monthly = 0n;
  for (const r of state.reservations) {
    const id = scope?.scope === 'paying_group' ? r.call.payingGroupId : r.call.assistantId;
    if (scope && id !== scope.scopeId) continue;
    if (r.settledCents === undefined) continue;
    const units = settledUnits(r);
    if (r.time.startsWith(day)) today += units;
    if (r.time.startsWith(month)) monthly += units;
  }
  return { today, monthly };
}

function referenceTotals(state: BudgetState, now: Date, scope?: Scope) {
  const usage = referenceUsage(state, now, scope);
  const ceilingCents = scope
    ? state.ceilings.find(c => c.scope === scope.scope && c.scopeId === scope.scopeId)?.ceilingCents
    : state.ceilingCents;
  return { todayCents: roundedCents(usage.today), monthCents: roundedCents(usage.monthly),
    reservedCents: 0, dailyCeilingCents: state.dailyCeilingCents, ceilingCents };
}

/** Small seeded generator so a failing sequence can be replayed from its number. */
function random(seed: number) {
  let value = seed >>> 0;
  return function next(limit: number) {
    value = (value + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(value ^ (value >>> 15), 1 | value);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed);
    return (((mixed ^ (mixed >>> 14)) >>> 0) % limit);
  };
}

function budgetEvent(type: string, payload: unknown, time: string) {
  return envelope('test', 'budget-test', type, payload, undefined, new Date(time));
}

function reserved(index: number, group: string, assistant: string, time: string) {
  const modelCall = { model: 'gpt-6-luna', priceTableId, computerId: 'computer',
    assistantId: assistant, requesterId: 'alice', conversationId: 'conversation',
    turnId: `turn-${index}`, threadId: 'thread', contextDigest: 'a'.repeat(64) };
  return budgetEvent('budget.reserved', { reservationId: `r-${index}`, permitId: `r-${index}`,
    amountCents: 50, payingGroupId: group, assistantId: assistant, modelCall }, time);
}

function settled(index: number, next: (limit: number) => number, time: string) {
  const id = `r-${index}`;
  const kind = next(4);
  if (kind === 0) return budgetEvent('budget.settled', { reservationId: id, permitId: id,
    settledCents: 0, outcome: 'not_dispatched' }, time);
  if (kind === 1) return budgetEvent('budget.settled', { reservationId: id, permitId: id,
    settledCents: 1 + next(40), outcome: 'unknown' }, time);
  // Priced usage leaves fractions of a cent, which must add up before rounding.
  const inputTokens = 1 + next(4000), outputTokens = next(900);
  const usage = { inputTokens, outputTokens, priceTableId };
  const cents = costCents('gpt-6-luna', inputTokens, outputTokens);
  if (cents === 0) return budgetEvent('budget.settled', { reservationId: id, permitId: id,
    settledCents: 0 }, time);
  return budgetEvent('budget.settled', { reservationId: id, permitId: id, settledCents: cents,
    usage }, time);
}

function ceiling(next: (limit: number) => number, time: string) {
  if (next(2) === 0) {
    return budgetEvent('budget.ceiling_set', { scope: 'global', ceilingCents: 50 + next(400),
      dailyCeilingCents: 20 + next(200), setBy: 'admin' }, time);
  }
  const scope = next(2) === 0 ? 'paying_group' : 'assistant';
  const scopeId = scope === 'paying_group' ? groups[next(3)] : assistants[next(3)];
  return budgetEvent('budget.ceiling_set', { scope, scopeId, ceilingCents: next(300),
    setBy: 'admin' }, time);
}

/**
 * Build one sequence of reserve, settle, re-settle, expire, unknown-outcome, ceiling and
 * period-start events over two months and three payers and assistants.
 */
function sequence(seed: number) {
  const next = random(seed);
  const events: EventEnvelope[] = [];
  let count = 0;
  const open: number[] = [], closed: number[] = [];
  const length = 5 + next(40);
  for (let step = 0; step < length; step++) {
    const time = `${days[next(days.length)]}T${String(next(24)).padStart(2, '0')}:00:00.000Z`;
    const action = next(10);
    if (action < 4 || (!open.length && !closed.length)) {
      events.push(reserved(count, groups[next(3)]!, assistants[next(3)]!, time));
      open.push(count++);
    } else if (action < 7 && open.length) {
      const index = open.splice(next(open.length), 1)[0]!;
      events.push(settled(index, next, time));
      closed.push(index);
    } else if (action === 7 && closed.length) {
      // A second report for the same call keeps the larger charge.
      events.push(settled(closed[next(closed.length)]!, next, time));
    } else if (action === 8 && open.length) {
      const id = `r-${open[next(open.length)]}`;
      events.push(budgetEvent('budget.reservation_expired', { reservationId: id }, time));
    } else if (next(2) === 0) {
      events.push(ceiling(next, time));
    } else {
      events.push(budgetEvent('budget.period_started', { periodStart: `${time.slice(0, 7)}-01T00:00:00.000Z` }, time));
    }
  }
  return events;
}

const clocks = [new Date('2026-11-30T23:30:00.000Z'), new Date('2026-12-01T00:30:00.000Z'),
  new Date('2026-12-02T12:00:00.000Z')];
const scopes: (Scope | undefined)[] = [undefined,
  ...groups.map(scopeId => ({ scope: 'paying_group' as const, scopeId })),
  ...assistants.map(scopeId => ({ scope: 'assistant' as const, scopeId }))];

function expectSameTotals(state: BudgetState) {
  for (const now of clocks) {
    for (const scope of scopes) {
      expect(totals(state, now, scope)).toEqual(referenceTotals(state, now, scope));
    }
    const global = referenceUsage(state, now);
    expect(budgetSummary(state, now)).toMatchObject({
      monthlyLimitReached: wholeCents(global.monthly) >= state.ceilingCents,
      dailyLimitReached: wholeCents(global.today) >= state.dailyCeilingCents,
    });
  }
}

function matchesReferenceWalk() {
  for (let seed = 1; seed <= 1000; seed++) {
    const state = emptyBudget();
    const events = sequence(seed);
    const next = random(seed * 7919);
    for (const [position, event] of events.entries()) {
      applyBudget(state, event, position + 1);
      // Read totals between some events so later changes update sums that already exist.
      if (next(4) === 0) expectSameTotals(state);
    }
    expectSameTotals(state);
  }
}
it('keeps totals equal to the full walk over 1,000 generated budget histories',
  matchesReferenceWalk);

function followsReplacedReservationList() {
  const state = emptyBudget();
  for (const [position, event] of sequence(42).entries()) applyBudget(state, event, position + 1);
  expectSameTotals(state);
  // Callers such as the member summary pass a filtered copy of the list.
  state.reservations = state.reservations.filter(r => r.call.assistantId === 'assistant-a');
  expectSameTotals(state);
  state.reservations = [];
  expectSameTotals(state);
}
it('counts a filtered or replaced reservation list on its own', followsReplacedReservationList);

function refusesOnlyScopesOfUnpricedCharge() {
  const state = emptyBudget();
  for (const [position, event] of sequence(7).entries()) applyBudget(state, event, position + 1);
  const now = clocks[2]!;
  expect(totals(state, now)).toEqual(referenceTotals(state, now));
  const broken = { ...state.reservations[0]!, settledCents: 1, time: '2026-12-02T01:00:00.000Z',
    usage: { inputTokens: 1, outputTokens: 1, priceTableId: 'retired-table' },
    call: { ...state.reservations[0]!.call, payingGroupId: 'group-x', assistantId: 'assistant-x' } };
  state.reservations = [...state.reservations, broken];
  expect(() => referenceTotals(state, now)).toThrow('Settlement tariff changed');
  expect(() => totals(state, now)).toThrow('Settlement tariff changed');
  expect(() => totals(state, now, { scope: 'assistant', scopeId: 'assistant-x' }))
    .toThrow('Settlement tariff changed');
  expect(() => totals(state, now, { scope: 'paying_group', scopeId: 'group-x' }))
    .toThrow('Settlement tariff changed');
  // Other payers and assistants never priced that call before either.
  for (const scope of scopes.slice(1)) {
    expect(totals(state, now, scope)).toEqual(referenceTotals(state, now, scope));
  }
}
it('refuses reads only for the scopes of a charge whose price cannot be rebuilt',
  refusesOnlyScopesOfUnpricedCharge);

function recountsReplacedLastCall() {
  const state = emptyBudget();
  for (const [position, event] of sequence(11).entries()) applyBudget(state, event, position + 1);
  expectSameTotals(state);
  const last = state.reservations.length - 1;
  state.reservations[last] = { ...state.reservations[last]!, settledCents: 77,
    usage: undefined, time: '2026-12-02T03:00:00.000Z' };
  expectSameTotals(state);
}
it('counts the list again when its last counted call was replaced', recountsReplacedLastCall);

function settledHistory(size: number) {
  const state = emptyBudget();
  // Build the list directly, as saved state would load it; the walk above covers applyBudget.
  const template = { ...state, reservations: [] as BudgetState['reservations'] };
  applyBudget(template, reserved(0, groups[0]!, assistants[0]!, `${days[0]}T10:00:00.000Z`), 1);
  const first = template.reservations[0]!;
  for (let index = 0; index < size; index++) {
    state.reservations.push({ ...first, id: `r-${index}`, settledCents: 1 + (index % 7),
      time: `${days[index % days.length]}T10:00:00.000Z`,
      call: { ...first.call, payingGroupId: groups[index % 3]!, assistantId: assistants[index % 3]!,
        turnId: `turn-${index}` } });
  }
  return state;
}

/** Time batches of calls so one garbage collection pause cannot decide the result. */
function percentile95(state: BudgetState, now: Date) {
  const scope = { scope: 'paying_group' as const, scopeId: 'group-b' };
  const samples: number[] = [];
  for (let batch = 0; batch < 60; batch++) {
    const started = performance.now();
    for (let call = 0; call < 20; call++) {
      totals(state, now);
      totals(state, now, scope);
    }
    samples.push(performance.now() - started);
  }
  samples.sort((left, right) => left - right);
  return samples[Math.floor(samples.length * 0.95)]!;
}

function staysFlatWithHistory() {
  const now = clocks[2]!;
  const small = settledHistory(1_000), large = settledHistory(100_000);
  // Warm both paths so the first measurement does not include compilation.
  percentile95(small, now);
  percentile95(large, now);
  const smallTime = percentile95(small, now), largeTime = percentile95(large, now);
  expect(totals(large, now)).toEqual(referenceTotals(large, now));
  console.log(JSON.stringify({ callsPerSample: 40, p95Milliseconds: { calls1000: smallTime,
    calls100000: largeTime } }));
  expect(largeTime).toBeLessThanOrEqual(Math.max(2 * smallTime, 0.5));
}
it('keeps the 95th percentile of totals at 100,000 calls within twice that at 1,000',
  staysFlatWithHistory, 120_000);
