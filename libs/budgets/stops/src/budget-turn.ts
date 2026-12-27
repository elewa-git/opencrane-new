/** @file Check delegated work and explain stops from a running summary of the silo budget. */

import { applyBudget } from '@opencrane/budgets-replay';
import { budgetStopId } from '@opencrane/budgets-replay/active-stops';
import { matchesScope } from '@opencrane/budgets-replay/limit-coverage';
import { emptyBudget } from '@opencrane/budgets-replay/snapshot';
import type { BudgetState } from '@opencrane/budgets-replay/types';
import type { StoredEvent } from '@opencrane/event-store/contract';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { readStreamSummary, type SummaryKind } from '@opencrane/event-store-reads-summary';
import { SettlementOutcome } from '@opencrane/events-budgets/settlements';
import type { nativeDelegationTask } from '@opencrane/events-computers/delegation';
import type { computerTurnStartedDataSchema } from '@opencrane/events-computers-turns';
import { BudgetEventType } from '@opencrane/events-fields/budget';
import type { BudgetStopStatus } from '@opencrane/protocol-models-budgets/types';
import { BudgetStopCallState, type BudgetStopState } from '@opencrane/protocol-models-spending/values';

import type { BudgetStopQuery } from './budget-stop.types.ts';

type Descendant = Extract<ReturnType<typeof computerTurnStartedDataSchema.parse>,
  { task: typeof nativeDelegationTask }>;

type TurnBudget = BudgetState & { callPositions: Map<string, number> };
type Reservation = BudgetState['reservations'][number];
type StoppedCall = Extract<BudgetStopStatus,
  { status: typeof BudgetStopState.Stopped }>['calls'][number];

/** Report the same refusal for a stopped run and a mismatch in the work it covers. */
const refusedAllowance = 'Descendant allowance refused';

/** Bound the number of silo summaries retained per event store. */
const retainedSummaries = 4;

/**
 * Keep call positions alongside spending so the turn history can show calls in their original
 * order.
 */
function emptyTurnBudget(): TurnBudget
{
  const state = emptyBudget();
  const callPositions = new Map<string, number>();
  return { ...state, callPositions };
}

/** Track the first saved position for paid and free calls while replaying budget changes. */
function addBudget(state: TurnBudget, row: StoredEvent)
{
  applyBudget(state, row.event, row.sequence);
  if (row.event.type === BudgetEventType.Reserved) {
    const reservation = state.reservations.at(-1)!;
    state.callPositions.set(reservation.id, row.sequence);
  } else if (row.event.type === BudgetEventType.CallDispatchAdmitted) {
    const dispatch = state.dispatches.at(-1)!;
    if (dispatch.reservationId === undefined)
      state.callPositions.set(dispatch.callId, row.sequence);
  }
}
/** Retain call positions with each silo’s budget while a turn is in progress. */
const turnBudget: SummaryKind<TurnBudget> = {
  name: 'turn-budget-stops',
  keep: retainedSummaries,
  empty: emptyTurnBudget,
  add: addBudget,
};

/**
 * Confirm that delegated work still belongs to its original run before allowing it to share that
 * run’s budget.
 */
export function requireDescendantAllowance(store: EventStore, silo: string,
  binding: Descendant, deadline: number)
{
  /**
   * Reject stopped or mismatched runs, including a change to the requester, computer or paying
   * group.
   */
  function check(state: BudgetState)
  {
    /**
     * Locate the run named in the child’s saved admission so another run cannot lend its
     * allowance.
     */
    function matches(root: BudgetState['roots'][number])
    {
      return root.rootId === binding.rootId;
    }
    const root = state.roots.find(matches);
    if (!root || root.stop || root.turnId !== binding.rootTurnId ||
        root.threadId !== binding.rootThreadId) {
      throw new Error(refusedAllowance);
    }
    const fields = ['requesterId', 'conversationId', 'assistantId', 'computerId',
      'generation', 'payingGroupId'] as const;
    for (const field of fields) {
      if (root[field] !== binding[field]) {
        throw new Error(refusedAllowance);
      }
    }
  }
  return readStreamSummary(store, silo, `budget-${silo}`, turnBudget, deadline, check);
}

/**
 * Check whether a spending stop applies to this turn without rereading the entire log on every
 * access renewal.
 */
export function turnBudgetStop(store: EventStore, silo: string,
  work: Parameters<typeof budgetStopId>[1], admittedAt: number, deadline: number)
{
  /**
   * Use the turn’s admission position to distinguish earlier restrictions from stops imposed
   * while work was running.
   */
  function takeStop(state: BudgetState)
  {
    const now = new Date();
    return budgetStopId(state, work, now, admittedAt);
  }
  // Read history before checking access, then read only new events during renewal.
  return readStreamSummary(store, silo, `budget-${silo}`, turnBudget, deadline, takeStop);
}

/**
 * Explain a turn’s saved or current spending stop and list its calls in the order they occurred.
 */
export function turnBudgetStopDetails(store: EventStore, silo: string,
  query: BudgetStopQuery, deadline: number)
{
  const { work, admittedAt, recordedStopId } = query;
  /**
   * Read the stop and its calls from the same budget position. Treat a missing referenced stop as
   * an error.
   */
  function takeDetails(state: TurnBudget, position: number)
  {
    const stopId = recordedStopId ?? budgetStopId(state, work, new Date(), admittedAt);
    /** Find the exact stop recorded for this turn even if newer stops have since been saved. */
    function hasId(stop: BudgetState['stops'][number])
    {
      return stop.id === stopId;
    }
    const saved = state.stops.find(hasId);
    if (stopId && !saved)
      throw new Error('Saved stop unavailable');
    if (!saved)
      return { position, stop: undefined, calls: [] };
    /** Show only reasons that apply to this turn’s assistant, paying group or installation. */
    function applies(reason: BudgetState['stops'][number]['reasons'][number])
    {
      return matchesScope(reason, work);
    }
    const reasons = saved.reasons.filter(applies);
    const applicable = { ...saved, reasons };
    const stop = structuredClone(applicable);
    const calls = savedCalls(state, work);
    return { position, stop, calls };
  }
  return readStreamSummary(store, silo, `budget-${silo}`, turnBudget, deadline, takeDetails);
}

/**
 * Keep a possible send visible after expiry so the user can distinguish an uncertain call from
 * one that was never sent.
 */
function callStatus(reservation: Reservation | undefined, dispatched: boolean): StoppedCall['status']
{
  if (reservation?.settledCents !== undefined) {
    if (reservation.outcomeUnknown)
      return BudgetStopCallState.PossiblySent;
    if (reservation.outcome === SettlementOutcome.NotDispatched)
      return BudgetStopCallState.Released;
    return BudgetStopCallState.Charged;
  }
  // Treat admission as a possible send even after its permission expires.
  if (dispatched)
    return BudgetStopCallState.PossiblySent;
  if (reservation?.expired)
    return BudgetStopCallState.Released;
  return BudgetStopCallState.Held;
}

/**
 * Show a stopped call’s recorded charge and avoid presenting an unfinished call as money held.
 */
function callDetails(reference: string, reservation: Reservation | undefined,
  dispatched: boolean): StoppedCall
{
  const status = callStatus(reservation, dispatched);
  if (status === BudgetStopCallState.Charged)
    return { reference, status, chargedCents: reservation!.settledCents! };
  if (status === BudgetStopCallState.Held || status === BudgetStopCallState.PossiblySent) {
    return { reference, status, heldCents: 0 };
  }
  return { reference, status };
}

/** Combine paid and free calls for one stopped turn without counting a paid dispatch twice. */
function savedCalls(state: TurnBudget, work: Parameters<typeof budgetStopId>[1])
{
  const calls: StoppedCall[] = [];
  /** Keep calls from other turns out of this conversation’s spending explanation. */
  function matches(call: Reservation['call'])
  {
    return call.conversationId === work.conversationId && call.turnId === work.turnId;
  }
  for (const reservation of state.reservations) {
    if (!matches(reservation.call))
      continue;
    /** Check whether this permit could have been used even if no charge has arrived yet. */
    function admitted(dispatch: BudgetState['dispatches'][number])
    {
      return dispatch.reservationId === reservation.id;
    }
    const dispatched = state.dispatches.some(admitted);
    const call = callDetails(reservation.id, reservation, dispatched);
    calls.push(call);
  }
  for (const dispatch of state.dispatches) {
    if (dispatch.reservationId !== undefined || !matches(dispatch.modelCall))
      continue;
    const call = callDetails(dispatch.callId, undefined, true);
    calls.push(call);
  }
  /** Sort by saved position so late receipts cannot reorder the calls in a turn. */
  function earlier(first: StoppedCall, second: StoppedCall)
  {
    return state.callPositions.get(first.reference)! - state.callPositions.get(second.reference)!;
  }
  calls.sort(earlier);
  return calls;
}
