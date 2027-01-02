/** @file Replay the budget records used to check spending in the browser demo. */
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { EventSource } from '@opencrane/events-envelope';
import { BudgetEventType } from '@opencrane/events-fields/budget';

type DemoReservation = {
  amountCents: number;
  modelCall: { turnId: string };
};

/** Distinguish a missing provider reply from a call that never left the gateway. */
const SettlementOutcome = {
  Uncertain: 'unknown',
  NotDispatched: 'not_dispatched',
} as const;

type DemoSettlement = {
  settledCents: number;
  outcome?: typeof SettlementOutcome[keyof typeof SettlementOutcome];
};

const recordedAt = '2026-10-01T00:00:00Z';
const chargedTurn = { turnId: 'turn-1' };

/** Return a complete record so the same reader can inspect live or recorded spending. */
function row(sequence: number, type: string, reservationId: string,
  extra: DemoReservation | DemoSettlement): StoredEvent
{
  const data = { reservationId, ...extra };
  const event = {
    id: 'demo-budget-' + sequence, silo: 'dev', subject: 'budget-dev', source: EventSource.Models,
    type, data, time: recordedAt, correlation: {},
  };
  return { sequence, event };
}

/** Include earlier and unrelated calls so the demo has to select just the current turn. */
export function spendingRecording(callCount: () => number, failFinalRead = false):
  Pick<EventStore, 'head' | 'readStream'>
{
  let reads = 0;
  const initialPosition = 10;

  /** Mark the end of the history that predates the current demo. */
  async function head()
  {
    return initialPosition;
  }

  /** Make the final read fail on request so the demo must report missing evidence. */
  async function* readStream()
  {
    reads += 1;
    const previous = { amountCents: 99, modelCall: { turnId: 'old' } };
    yield row(5, BudgetEventType.Reserved, 'old-call', previous);
    if (callCount() === 0)
      return;
    const charged = { amountCents: 20, modelCall: chargedTurn };
    yield row(11, BudgetEventType.Reserved, 'charged-call', charged);
    if (failFinalRead && reads === 3)
      throw new Error('Recording store unavailable');
    const held = { amountCents: 25, modelCall: chargedTurn };
    yield row(12, BudgetEventType.Reserved, 'held-call', held);
    yield row(13, BudgetEventType.Settled, 'charged-call', { settledCents: 4 });
    const uncertain: DemoSettlement = { settledCents: 0, outcome: SettlementOutcome.Uncertain };
    yield row(14, BudgetEventType.Settled, 'held-call', uncertain);
    const unrelated = { amountCents: 90, modelCall: { turnId: 'unrelated-turn' } };
    yield row(15, BudgetEventType.Reserved, 'other-user', unrelated);
    const unsent = { amountCents: 10, modelCall: chargedTurn };
    yield row(16, BudgetEventType.Reserved, 'unsent-call', unsent);
    const cancelled: DemoSettlement = { settledCents: 0, outcome: SettlementOutcome.NotDispatched };
    yield row(17, BudgetEventType.Settled, 'unsent-call', cancelled);
  }

  return { head, readStream };
}
