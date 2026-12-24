import { assert, it } from 'vitest';

import {
  spendingCallsQuerySchema, spendingCallsResponseSchema,
} from '../src/spending.ts';
import {
  spendingEffectsQuerySchema, spendingEffectsResponseSchema,
} from '../src/spending-effects.ts';
import {
  currentEffectsQuerySchema, currentEffectsResponseSchema,
} from '../src/current-effects.ts';

// Use examples from the reports independently of the names in the validators.
const reportExample = {
  Observed: 'effect.observed',
  Pending: 'resolution_pending',
  Success: 'success',
  Settled: 'settled',
} as const;
const page = { sequence: 13, generation: 0, next: null };
const reserved = {
  permitId: 'permit',
  payingGroupId: null,
  assistantId: null,
  reservedAt: '2026-10-03T12:00:00Z',
  heldCents: 10,
  settledCents: 0,
};
const call = {
  ...reserved, reservationId: 'reservation', position: 0,
  day: '2026-10-03', month: '2026-10', evidence: reportExample.Settled,
};
const change = {
  eventId: 'event', permitId: 'permit', position: 5,
  time: '2026-10-03T12:00:01Z', type: reportExample.Observed, outcome: reportExample.Success,
  costCents: 0, settledCents: null, resolvedBy: null, changeRef: null,
};
const current = {
  ...reserved, position: 6, state: reportExample.Pending, conflict: false,
  budgetPosition: 3, effectPosition: 4,
};

const queries = [spendingCallsQuerySchema, spendingEffectsQuerySchema, currentEffectsQuerySchema];
const replies = [
  spendingCallsResponseSchema, spendingEffectsResponseSchema, currentEffectsResponseSchema,
];

function pageLimits()
{
  for (const schema of queries) {
    assert.deepEqual(schema.parse({}), { limit: 20 });
    const full = { limit: '50', continuation: 'x'.repeat(4_000) };
    assert.deepEqual(schema.parse(full), { ...full, limit: 50 });
    for (const limit of [0, 1.5, 51])
      assert.isFalse(schema.safeParse({ limit }).success);
    for (const continuation of ['', 'x'.repeat(4_001)])
      assert.isFalse(schema.safeParse({ continuation }).success);
  }
}

function reportFilters()
{
  const reservation = { payingGroupId: 'team', assistantId: 'agent', month: '2026-10' };
  const permit = { permitId: 'permit' };
  assert.isTrue(spendingCallsQuerySchema.safeParse(reservation).success);
  assert.isFalse(spendingCallsQuerySchema.safeParse(permit).success);
  assert.isTrue(spendingEffectsQuerySchema.safeParse(permit).success);
  assert.isFalse(spendingEffectsQuerySchema.safeParse(reservation).success);
  assert.isFalse(currentEffectsQuerySchema.safeParse(permit).success);
  for (const month of ['2026-1', '2026-00', '2026-13'])
    assert.isFalse(spendingCallsQuerySchema.safeParse({ month }).success);
}

function reportRows()
{
  const calls = { ...page, rows: [call] };
  const changes = { ...page, rows: [change] };
  const charges = { ...page, rows: [current] };
  assert.deepEqual(spendingCallsResponseSchema.parse(calls), calls);
  assert.deepEqual(spendingEffectsResponseSchema.parse(changes), changes);
  assert.deepEqual(currentEffectsResponseSchema.parse(charges), charges);
  for (const schema of replies) {
    const empty = { ...page, rows: [] };
    assert.deepEqual(schema.parse(empty), empty);
    assert.isFalse(schema.safeParse({ ...empty, totals: 0 }).success);
  }
}

function maximumRows()
{
  for (const [schema, row] of [
    [spendingCallsResponseSchema, call],
    [spendingEffectsResponseSchema, change],
    [currentEffectsResponseSchema, current],
  ] as const) {
    const rows: (typeof row)[] = [];
    for (let index = 0; index < 50; index++)
      rows.push(row);
    const report = { ...page, rows };
    assert.isTrue(schema.safeParse(report).success);
    rows.push(row);
    assert.isFalse(schema.safeParse(report).success);
  }
}

function positionRules()
{
  const calls = { ...page, rows: [call], next: '' };
  assert.isTrue(spendingCallsResponseSchema.safeParse(calls).success);
  const empty = { ...page, rows: [], next: '' };
  assert.isFalse(spendingEffectsResponseSchema.safeParse(empty).success);
  assert.isFalse(currentEffectsResponseSchema.safeParse(empty).success);
  const changes = { ...page, rows: [{ ...change, position: 0 }] };
  const charges = { ...page, rows: [{ ...current, position: 0 }] };
  assert.isFalse(spendingEffectsResponseSchema.safeParse(changes).success);
  assert.isFalse(currentEffectsResponseSchema.safeParse(charges).success);
}

function moneyAndPrivacy()
{
  for (const settledCents of [-1, 1.2, Number.MAX_SAFE_INTEGER + 1]) {
    const calls = { ...page, rows: [{ ...call, settledCents }] };
    const changes = { ...page, rows: [{ ...change, settledCents }] };
    const charges = { ...page, rows: [{ ...current, settledCents }] };
    assert.isFalse(spendingCallsResponseSchema.safeParse(calls).success);
    assert.isFalse(spendingEffectsResponseSchema.safeParse(changes).success);
    assert.isFalse(currentEffectsResponseSchema.safeParse(charges).success);
  }
  const calls = { ...page, rows: [{ ...call, prompt: 'private' }] };
  const changes = { ...page, rows: [{ ...change, details: 'private' }] };
  const charges = { ...page, rows: [{ ...current, messages: [] }] };
  assert.isFalse(spendingCallsResponseSchema.safeParse(calls).success);
  assert.isFalse(spendingEffectsResponseSchema.safeParse(changes).success);
  assert.isFalse(currentEffectsResponseSchema.safeParse(charges).success);
}

it('limits every report to 50 rows and 4,000 characters of saved position', pageLimits);
it('accepts only the filters used by each report', reportFilters);
it('preserves zero and missing amounts and rejects private page totals', reportRows);
it('accepts exactly 50 rows and rejects an extra row', maximumRows);
it('keeps the distinct position and continuation rules for each report', positionRules);
it('rejects unsafe cents and private work in each report', moneyAndPrivacy);
