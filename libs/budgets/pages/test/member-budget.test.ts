/** @file Check how a member sees their own model charges, limits and monthly reset. */

import { expect, it } from 'vitest';
import { emptyBudget } from '@opencrane/budgets-replay/snapshot';
import type { BudgetState } from '@opencrane/budgets-replay/types';
import { priceTableId } from '@opencrane/models-pricing';
import { memberBudgetSummary } from '../src/member-budget.ts';

const now = new Date('2026-12-10T12:00:00.000Z');

/** Build a settled call for the selected requester and model. */
function reservation(requesterId: string, model: string, settledCents: number) {
  return {
    id: `${requesterId}-${model}`, amountCents: 100, settledCents,
    time: '2026-12-10T11:00:00.000Z',
    call: {
      requesterId, model, priceTableId, assistantId: 'personal-alice',
      payingGroupId: 'installation-default', computerId: 'computer',
      conversationId: 'chat', turnId: 'turn', threadId: 'thread', contextDigest: '0'.repeat(64),
    },
  };
}

/** Give two assistants different limits under the same payer. */
function budget(): BudgetState {
  const state = emptyBudget();
  state.ceilingCents = 100_000;
  state.defaultPayingGroupId = 'installation-default';
  state.ceilings = [
    { scope: 'paying_group', scopeId: 'installation-default', ceilingCents: 5000 },
    { scope: 'assistant', scopeId: 'personal-alice', ceilingCents: 2000 },
    { scope: 'assistant', scopeId: 'personal-bob', ceilingCents: 1000 },
  ];
  return state;
}

/** Keep other members’ charges out of the summary and sort the models by name. */
function showsPrivateMonthlyBudget(): void {
  const state = budget();
  state.reservations = [
    reservation('alice', 'gpt-6.1-sol', 40),
    reservation('alice', 'gpt-6-luna', 3),
    reservation('bob', 'gpt-6-astra', 900),
  ];
  const summary = memberBudgetSummary(state, 'alice', 'personal-alice', now);
  expect(summary).toEqual({
    limitCents: 2000, usedCents: 43, leftCents: 1957,
    resetAt: '2027-01-01T00:00:00.000Z',
    models: [
      { model: 'gpt-6-luna', usedCents: 3 },
      { model: 'gpt-6.1-sol', usedCents: 40 },
    ],
  });
}
it('shows only the member’s monthly charges on two models and their assigned limit',
  showsPrivateMonthlyBudget);

/** Count known costs even when a charge is disputed and clear them at the month boundary. */
function countsReportedMonthlyCosts(): void {
  const state = budget();
  const pending = { ...reservation('alice', 'gpt-6-luna', 0), settledCents: undefined };
  const unknown = { ...reservation('alice', 'gpt-6.1-sol', 7), outcomeUnknown: true };
  const previousMonth = { ...reservation('alice', 'gpt-6-astra', 900),
    time: '2026-11-30T23:59:59.000Z' };
  state.reservations = [pending, unknown, previousMonth];
  expect(memberBudgetSummary(state, 'alice', 'personal-alice', now)).toMatchObject({
    usedCents: 7, leftCents: 1993,
    models: [{ model: 'gpt-6-luna', usedCents: 0 }, { model: 'gpt-6.1-sol', usedCents: 7 }],
  });
  const january = new Date('2027-01-01T00:00:00.000Z');
  expect(memberBudgetSummary(state, 'alice', 'personal-alice', january)).toMatchObject({
    usedCents: 0, leftCents: 2000, resetAt: '2027-02-01T00:00:00.000Z', models: [],
  });
}
it('counts only reported costs in the current UTC month',
  countsReportedMonthlyCosts);

/** Distinguish a missing limit from a zero allowance. */
function distinguishesMissingAndZeroLimit(): void {
  const state = budget();
  state.defaultPayingGroupId = 'other-group';
  expect(memberBudgetSummary(state, 'charlie', null, now)).toMatchObject({
    limitCents: null, usedCents: 0, leftCents: null, models: [],
  });
  const zeroCeiling = {
    scope: 'assistant' as const, scopeId: 'personal-charlie', ceilingCents: 0,
  };
  state.ceilings.push(zeroCeiling);
  state.reservations = [reservation('charlie', 'gpt-6-luna', 3)];
  expect(memberBudgetSummary(state, 'charlie', 'personal-charlie', now)).toMatchObject({
    limitCents: 0, usedCents: 3, leftCents: 0,
  });
}
it('distinguishes an absent assigned limit from a zero limit and never shows negative money',
  distinguishesMissingAndZeroLimit);

/** Use the default payer when the assistant has no individual limit. */
function usesPayingGroupLimit(): void {
  const state = budget();
  expect(memberBudgetSummary(state, 'charlie', 'personal-charlie', now)).toMatchObject({
    limitCents: 5000, leftCents: 5000,
  });
}
it('uses a paying-group limit when no assistant limit is set', usesPayingGroupLimit);

/** Reject a sum too large for exact euro cents. */
function refusesUnsafeTotal(): void {
  const state = budget();
  state.reservations = [
    reservation('alice', 'gpt-6-luna', Number.MAX_SAFE_INTEGER),
    reservation('alice', 'gpt-6.1-sol', 1),
  ];
  /** Expose the calculation to the throwing assertion. */
  function calculate(): void {
    memberBudgetSummary(state, 'alice', 'personal-alice', now);
  }
  expect(calculate).toThrow('overflow');
}
it('refuses an unsafe sum rather than rounding the member’s money', refusesUnsafeTotal);

/** Keep a larger individual limit within the organisation ceiling. */
function inheritsInstallationLimit(): void {
  const state = emptyBudget();
  state.ceilingCents = 5000;
  state.defaultPayingGroupId = 'installation-default';
  expect(memberBudgetSummary(state, 'alice', 'personal-alice', now)).toMatchObject({
    limitCents: 5000, usedCents: 0, leftCents: 5000,
  });
  const largerCeiling = {
    scope: 'assistant' as const, scopeId: 'personal-alice', ceilingCents: 8000,
  };
  state.ceilings.push(largerCeiling);
  expect(memberBudgetSummary(state, 'alice', 'personal-alice', now)).toMatchObject({
    limitCents: 5000, leftCents: 5000,
  });
  expect(memberBudgetSummary(state, 'charlie', null, now)).toMatchObject({
    limitCents: null, leftCents: null,
  });
}
it('inherits the installation budget for an assigned personal assistant', inheritsInstallationLimit);
