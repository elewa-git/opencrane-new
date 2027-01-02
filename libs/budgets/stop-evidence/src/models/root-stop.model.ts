/** @file Describe why a run must stop spending and the saved event that proves it. */
import type { BudgetSourceStopReason } from '@opencrane/events-budgets/roots';
import type { StoredEvent } from '@opencrane/event-store/contract';
import type { RoutineState } from '@opencrane/events-routines-state/models/routine-state';
import type { BudgetState } from '@opencrane/budgets-replay/types';

/** Describe the run being stopped, including the people and assistant it was opened for. */
export type Root = BudgetState['roots'][number];
/** Name why the run must stop. Each reason needs its own kind of saved event as proof. */
export type RootStopReason = typeof BudgetSourceStopReason[keyof typeof BudgetSourceStopReason];
/** Keep the saved event that caused the stop, with the routine as it stood once it was applied. */
export type StopEvidence = StoredEvent & {
  /** Identify the run that was active. Only stops caused by a routine have this. */
  routine?: RoutineState;
};
