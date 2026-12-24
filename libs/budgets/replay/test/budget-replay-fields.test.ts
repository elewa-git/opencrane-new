import { expect, it } from 'vitest';
import { z } from 'zod';
import { event } from '@opencrane/event-store/testing';
import { checkedManagedReservation } from '@opencrane/budgets-reservations';
import { emptyBudget } from '../src/snapshot.ts';
import { applyBudget } from '../src/state.ts';
import { priceTableId } from '@opencrane/models-pricing';

const call = {
  model: 'gpt-6-luna', priceTableId, computerId: 'computer', assistantId: 'assistant',
  requesterId: 'alice', conversationId: 'chat', turnId: 'turn', threadId: 'thread',
  contextDigest: 'a'.repeat(64),
};
const reserved = event('hold', 'budget-test', 'budget.reserved');
const hold = {
  reservationId: 'original', amountCents: 3, modelCall: call, payingGroupId: 'sales',
};
const saved = { ...reserved, data: hold };
const settled = event('charge', 'budget-test', 'budget.settled');
const receipt = { reservationId: 'original', settledCents: 2 };

/** Older reservations bind the team on the event, even when the call does not name it. */
function restoresSavedPayer()
{
  const mismatched = { ...call, payingGroupId: 'other' };
  const damaged = { ...call, payingGroupId: null };
  for (const modelCall of [call, mismatched, damaged])
  {
    const state = emptyBudget();
    const data = { ...hold, modelCall };
    applyBudget(state, { ...reserved, data }, 9);
    expect(state.sequence).toBe(9);
    expect(state.reservations).toHaveLength(1);
    const expected = {
      id: 'original', amountCents: 3, time: reserved.time,
      dispatchGate: undefined, rootId: undefined, retryDigest: undefined, bodyDigest: undefined,
      accessExpiresAt: undefined, call: { ...call, payingGroupId: 'sales' },
    };
    expect(state.reservations[0]).toStrictEqual(expected);
  }
}

it('uses the original payer for legacy reservations', restoresSavedPayer);

/** Do not silently discard a field whose meaning the current budget reader cannot establish. */
function refusesUnrecognisedCall()
{
  const state = emptyBudget();
  const modelCall = { ...call, extra: 1 };
  const data = { ...hold, modelCall };
  function restore()
  {
    applyBudget(state, { ...reserved, data }, 3);
  }
  expect(restore).toThrow(z.ZodError);
  expect(state.reservations).toHaveLength(0);
}

it('rejects an unrecognised saved call field', refusesUnrecognisedCall);

/** Check the complete saved call before relying on the one-use dispatch gate. */
function checksManagedCall()
{
  const modelCall = {
    ...call, requestId: 'request', generation: 1, providerId: 'provider', bindingSequence: 2,
  };
  const data = { ...hold, modelCall, dispatchGate: 1 };
  expect(checkedManagedReservation({ ...reserved, data })).toBe(true);
  for (const dispatchGate of ['1', null, false, 0, undefined])
  {
    const invalid = { ...data, dispatchGate };
    expect(checkedManagedReservation({ ...reserved, data: invalid })).toBe(false);
  }
  const incomplete = { ...call, providerId: 'provider' };
  function checkBeforeGate()
  {
    checkedManagedReservation({ ...reserved, data: { ...hold, modelCall: incomplete } });
  }
  expect(checkBeforeGate).toThrow('Provider and binding position must appear together');
}

it('requires a complete managed call and a numeric one-use gate', checksManagedCall);

/** Reject malformed containers after taking the position, even for an unrecognised budget event. */
function keepsSequence()
{
  const state = emptyBudget();
  function invalidRecord()
  {
    applyBudget(state, { ...reserved, type: 'budget.unrecognised', data: null }, 7);
  }
  expect(invalidRecord).toThrow(z.ZodError);
  expect(state.sequence).toBe(7);
  applyBudget(state, { ...reserved, type: 'effect.observed', data: null }, 8);
  expect(state.sequence).toBe(7);
}

it('checks a budget record after keeping its position and ignores other streams', keepsSequence);

/** Reject a missing hold before interpreting any receipt values. */
function refusesMissingHold()
{
  const state = emptyBudget();
  for (const type of ['budget.reservation_expired', 'budget.settled'])
  {
    const data = { reservationId: null, settledCents: -1, usage: false };
    function changeHold()
    {
      applyBudget(state, { ...settled, type, data });
    }
    expect(changeHold).toThrow('Unknown reservation');
  }
}

it('looks up the reservation before checking a charge', refusesMissingHold);

/** A delayed receipt can settle an expired call without reducing its largest charge. */
function keepsLargerCharge()
{
  const state = emptyBudget();
  applyBudget(state, saved, 2);
  const expired = event('expiry', 'budget-test', 'budget.reservation_expired');
  applyBudget(state, { ...expired, data: { reservationId: 'original' } }, 3);
  applyBudget(state, { ...settled, data: receipt }, 4);
  const smaller = { ...receipt, settledCents: 0, outcome: 'unknown' };
  applyBudget(state, { ...settled, data: smaller }, 5);
  const expected = { expired: true, settledCents: 2, outcome: 'unknown', outcomeUnknown: true };
  expect(state.reservations[0]).toMatchObject(expected);
  const larger = { ...receipt, settledCents: 5, outcome: 'unsupported' };
  function damagedOutcome()
  {
    applyBudget(state, { ...settled, data: larger }, 6);
  }
  expect(damagedOutcome).toThrow(z.ZodError);
  expect(state.reservations[0]).toMatchObject({ ...expected, settledCents: 5 });
}

it('applies the largest exact charge before checking the latest outcome', keepsLargerCharge);

/** A missing daily setting keeps its original configuration id and limit. */
function keepsDailyLimit()
{
  const state = emptyBudget();
  const opening = event('open', 'budget-test', 'budget.ceiling_set');
  const data = {
    scope: 'global', ceilingCents: 100, dailyCeilingCents: 12, defaultPayingGroupId: 'team',
  };
  applyBudget(state, { ...opening, data }, 1);
  const monthly = { scope: 'global', ceilingCents: 90 };
  applyBudget(state, { ...opening, id: 'change', data: monthly }, 2);
  const prior = { kind: 'daily', ceilingCents: 12, configurationId: 'open' };
  expect(state.limits).toContainEqual(expect.objectContaining(prior));
  expect(state.ceilingCents).toBe(90);
  expect(state.dailyCeilingCents).toBe(12);
  expect(state.defaultPayingGroupId).toBe('team');
  const damaged = { ...monthly, ceilingCents: 60, defaultPayingGroupId: false };
  function changeDefault()
  {
    applyBudget(state, { ...opening, id: 'bad', data: damaged }, 3);
  }
  expect(changeDefault).toThrow(z.ZodError);
  expect(state.ceilingCents).toBe(60);
  expect(state.defaultPayingGroupId).toBe('team');
}

it('preserves older daily limits and checks a new payer last', keepsDailyLimit);
