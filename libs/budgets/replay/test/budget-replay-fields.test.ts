/** @file Pin legacy payer attribution, invalid records and updates applied before a replay failure. */

import assert from 'node:assert/strict';

import { expect, it } from 'vitest';
import { z } from 'zod';

import { checkedManagedReservation } from '@opencrane/budgets-reservations';
import { event } from '@opencrane/event-store/testing';
import { priceTableId } from '@opencrane/models-pricing';

import { emptyBudget } from '../src/snapshot.ts';
import { applyBudget } from '../src/state.ts';

/** Use saved event names independent of the production validators. */
const RecordType = {
  Unrecognised: 'budget.unrecognised',
  OtherStream: 'effect.observed',
  Expired: 'budget.reservation_expired',
  Settled: 'budget.settled',
  Reserved: 'budget.reserved',
  Limit: 'budget.ceiling_set',
} as const;

/** Distinguish a valid uncertain outcome from a damaged value in the event log. */
const ReceiptOutcome = {
  Pending: 'unknown',
  Invalid: 'unsupported',
} as const;

/** Check that a monthly change leaves the earlier daily limit intact. */
const Limit = {
  Organisation: 'global',
  Daily: 'daily',
} as const;

const call = {
  model: 'gpt-6-luna', priceTableId, computerId: 'computer', assistantId: 'assistant',
  requesterId: 'alice', conversationId: 'chat', turnId: 'turn', threadId: 'thread',
  contextDigest: 'a'.repeat(64),
};
const reserved = event('hold', 'budget-test', RecordType.Reserved);
const hold = {
  reservationId: 'original', amountCents: 3, modelCall: call, payingGroupId: 'sales',
};
const saved = { ...reserved, data: hold };
const settled = event('charge', 'budget-test', RecordType.Settled);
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
    assert.equal(state.sequence, 9);
    assert.equal(state.reservations.length, 1);
    const expected = {
      id: 'original', amountCents: 3, time: reserved.time,
      dispatchGate: undefined, rootId: undefined, retryDigest: undefined, bodyDigest: undefined,
      accessExpiresAt: undefined, call: { ...call, payingGroupId: 'sales' },
    };
    assert.deepEqual(state.reservations[0], expected);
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
  assert.throws(restore, z.ZodError);
  assert.equal(state.reservations.length, 0);
}

it('rejects an unrecognised saved call field', refusesUnrecognisedCall);

/** Check the complete saved call before relying on the one-use dispatch gate. */
function checksManagedCall()
{
  const modelCall = {
    ...call, requestId: 'request', generation: 1, providerId: 'provider', bindingSequence: 2,
  };
  const data = { ...hold, modelCall, dispatchGate: 1 };
  const admitted = { ...reserved, data };
  assert.equal(checkedManagedReservation(admitted), true);
  for (const dispatchGate of ['1', null, false, 0, undefined])
  {
    const invalid = { ...data, dispatchGate };
    const invalidHold = { ...reserved, data: invalid };
    assert.equal(checkedManagedReservation(invalidHold), false);
  }
  const incomplete = { ...call, providerId: 'provider' };
  function checkBeforeGate()
  {
    checkedManagedReservation({ ...reserved, data: { ...hold, modelCall: incomplete } });
  }
  const cause = { message: /Provider and binding position must appear together/u };
  assert.throws(checkBeforeGate, cause);
}

it('requires a complete managed call and a numeric one-use gate', checksManagedCall);

/** Reject malformed containers after taking the position, even for an unrecognised budget event. */
function keepsSequence()
{
  const state = emptyBudget();
  function invalidRecord()
  {
    applyBudget(state, { ...reserved, type: RecordType.Unrecognised, data: null }, 7);
  }
  assert.throws(invalidRecord, z.ZodError);
  assert.equal(state.sequence, 7);
  applyBudget(state, { ...reserved, type: RecordType.OtherStream, data: null }, 8);
  assert.equal(state.sequence, 7);
}

it('checks a budget record after keeping its position and ignores other streams', keepsSequence);

/** Reject a missing hold before interpreting any receipt values. */
function refusesMissingHold()
{
  const state = emptyBudget();
  for (const type of [RecordType.Expired, RecordType.Settled])
  {
    const data = { reservationId: null, settledCents: -1, usage: false };
    function changeHold()
    {
      applyBudget(state, { ...settled, type, data });
    }
    assert.throws(changeHold, { message: /Unknown reservation/u });
  }
}

it('looks up the reservation before checking a charge', refusesMissingHold);

/** A delayed receipt can settle an expired call without reducing its largest charge. */
function keepsLargerCharge()
{
  const state = emptyBudget();
  applyBudget(state, saved, 2);
  const expired = event('expiry', 'budget-test', RecordType.Expired);
  applyBudget(state, { ...expired, data: { reservationId: 'original' } }, 3);
  applyBudget(state, { ...settled, data: receipt }, 4);
  const smaller = { ...receipt, settledCents: 0, outcome: ReceiptOutcome.Pending };
  applyBudget(state, { ...settled, data: smaller }, 5);
  const expected = {
    expired: true, settledCents: 2, outcome: ReceiptOutcome.Pending, outcomeUnknown: true,
  };
  const savedCharge = expect(state.reservations[0]);
  savedCharge.toMatchObject(expected);
  const larger = { ...receipt, settledCents: 5, outcome: ReceiptOutcome.Invalid };
  function damagedOutcome()
  {
    applyBudget(state, { ...settled, data: larger }, 6);
  }
  assert.throws(damagedOutcome, z.ZodError);
  const appliedCharge = expect(state.reservations[0]);
  appliedCharge.toMatchObject({ ...expected, settledCents: 5 });
}

it('applies the largest exact charge before checking the latest outcome', keepsLargerCharge);

/** A missing daily setting keeps its original configuration id and limit. */
function keepsDailyLimit()
{
  const state = emptyBudget();
  const opening = event('open', 'budget-test', RecordType.Limit);
  const data = {
    scope: Limit.Organisation, ceilingCents: 100, dailyCeilingCents: 12, defaultPayingGroupId: 'team',
  };
  applyBudget(state, { ...opening, data }, 1);
  const monthly = { scope: Limit.Organisation, ceilingCents: 90 };
  applyBudget(state, { ...opening, id: 'change', data: monthly }, 2);
  const prior = { kind: Limit.Daily, ceilingCents: 12, configurationId: 'open' };
  /** Match all three saved fields without depending on the order of limits. */
  function matchesDaily(limit: typeof state.limits[number])
  {
    return limit.kind === prior.kind && limit.ceilingCents === prior.ceilingCents &&
      limit.configurationId === prior.configurationId;
  }
  assert.equal(state.limits.some(matchesDaily), true);
  assert.equal(state.ceilingCents, 90);
  assert.equal(state.dailyCeilingCents, 12);
  assert.equal(state.defaultPayingGroupId, 'team');
  const damaged = { ...monthly, ceilingCents: 60, defaultPayingGroupId: false };
  function changeDefault()
  {
    applyBudget(state, { ...opening, id: 'bad', data: damaged }, 3);
  }
  assert.throws(changeDefault, z.ZodError);
  assert.equal(state.ceilingCents, 60);
  assert.equal(state.defaultPayingGroupId, 'team');
}

it('preserves older daily limits and checks a new payer last', keepsDailyLimit);
