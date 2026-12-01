import { expect, it } from 'vitest';
import { emptyBudget, priceTableId, type BudgetState } from '../src/state.ts';
import { memberBudgetSummary } from '../src/member-budget.ts';

const now = new Date('2026-12-10T12:00:00.000Z');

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

it('shows only the member’s monthly charges on two models and their assigned limit', () => {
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
});
