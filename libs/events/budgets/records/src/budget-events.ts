/** @file Register the silo's budget events and provide the examples checked during replay. */

import {
  budgetCeilingSetDataSchema,
  budgetExhaustedDataSchema,
  budgetPeriodStartedDataSchema,
} from '@opencrane/events-budgets/limits';
import {
  budgetRootAllowanceSetDataSchema,
  budgetRootStoppedDataSchema,
  BudgetRootStopReason,
} from '@opencrane/events-budgets/roots';
import {
  budgetReservationExpiredDataSchema,
  budgetSettledDataSchema,
} from '@opencrane/events-budgets/settlements';
import { event } from '@opencrane/events-definitions';
import { BudgetEventType, BudgetScope } from '@opencrane/events-fields/budget';

import {
  budgetCallDispatchAdmittedDataSchema,
  budgetReservedDataSchema,
} from './budget-reservations.ts';

const budgetStream = 'budget';

/** Keep the allowance, spending and stop records in catalogue order. */
export const budgetEvents = [
  event(
    BudgetEventType.RootAllowanceSet,
    budgetStream,
    'The actor fixed a turn spending allowance.',
    budgetRootAllowanceSetDataSchema,
    {
      rootId: 'root_1',
      requesterId: 'member_1',
      conversationId: 'conversation_1',
      turnId: 'turn_1',
      threadId: 'thread_1',
      assistantId: 'assistant_1',
      computerId: 'computer_1',
      generation: 1,
      payingGroupId: 'group_1',
      allowanceCents: 1_000,
    },
  ),
  event(
    BudgetEventType.RootStopped,
    budgetStream,
    'The actor permanently stopped root reservations.',
    budgetRootStoppedDataSchema,
    {
      rootId: 'root_1',
      reason: BudgetRootStopReason.AllowanceExhausted,
      attemptedBoundCents: 651,
      availableCents: 650,
    },
  ),
  event(
    BudgetEventType.CeilingSet,
    budgetStream,
    'An admin set a EUR ceiling in cents (global, paying group, or assistant).',
    budgetCeilingSetDataSchema,
    { scope: BudgetScope.Organisation, ceilingCents: 500000, setBy: 'mem_1' },
  ),
  event(
    BudgetEventType.Reserved,
    budgetStream,
    'The budget actor reserved a call cost and optionally bound a rooted retry.',
    budgetReservedDataSchema,
    {
      reservationId: 'res_1',
      rootId: 'root_1',
      retryDigest: 'a'.repeat(64),
      bodyDigest: 'b'.repeat(64),
      permitId: 'permit_1',
      amountCents: 200,
      payingGroupId: 'team_1',
      assistantId: 'asst_1',
    },
  ),
  event(
    BudgetEventType.ReservationExpired,
    budgetStream,
    'The budget actor closed an expired reservation to new sends without releasing money.',
    budgetReservationExpiredDataSchema,
    { reservationId: 'res_1' },
  ),
  event(
    BudgetEventType.CallDispatchAdmitted,
    budgetStream,
    'The budget actor admitted one call for a single gateway send.',
    budgetCallDispatchAdmittedDataSchema,
    {
      rootId: 'root_1',
      callId: 'call_1',
      decisionId: 'decision_1',
      bodyDigest: '0'.repeat(64),
      reservationId: 'res_1',
      modelCall: {
        model: 'gpt-6-luna',
        priceTableId: 'tariff',
        computerId: 'computer_1',
        assistantId: 'assistant_1',
        requesterId: 'member_1',
        conversationId: 'conversation_1',
        turnId: 'turn_1',
        threadId: 'thread_1',
        payingGroupId: 'group_1',
        contextDigest: '0'.repeat(64),
      },
    },
  ),
  event(
    BudgetEventType.Settled,
    budgetStream,
    'The budget actor settled a reservation against its observed effect.',
    budgetSettledDataSchema,
    { reservationId: 'res_1', permitId: 'permit_1', settledCents: 180 },
  ),
  event(
    BudgetEventType.PeriodStarted,
    budgetStream,
    'A new monthly budget period started.',
    budgetPeriodStartedDataSchema,
    { periodStart: '2026-10-01T00:00:00.000Z' },
  ),
  event(
    BudgetEventType.Exhausted,
    budgetStream,
    'A budget ceiling was reached; affected work stops.',
    budgetExhaustedDataSchema,
    { scope: BudgetScope.Assistant, scopeId: 'asst_1' },
  ),
];
