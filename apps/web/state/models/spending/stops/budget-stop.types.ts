/** @file Explain which budget limits stopped a conversation turn and how to refresh them. */

import type { Signal } from '@angular/core';
import type { BudgetStopStatus } from '@opencrane/protocol-models-budgets/types';
import type { BudgetStopState } from '@opencrane/protocol-models-spending/values';

/** Read current inputs on every reply, including changes before Angular runs the effect. */
export interface BudgetStopInputs
{
  /** Identify the conversation that contains the stopped work. */
  readonly conversationId: Signal<string>;
  /** Show details only for this turn. */
  readonly turnId: Signal<string>;
  /** Request a fresh status after each connection. */
  readonly reconnectedAt: Signal<string>;
  /** Refresh once when the turn ends. */
  readonly endedAt: Signal<string>;
  /** Discard private amounts when the reader loses access. */
  readonly denied: Signal<boolean>;
  /** Use an explicit time for a check when the host supplies one. */
  readonly now: Signal<string>;
}

/** Only a recorded stop can tell the reader which limits applied. */
export type SavedBudgetStop = Extract<BudgetStopStatus, {
  /** Identify a recorded stop before displaying any private amounts. */
  status: typeof BudgetStopState.Stopped;
}>;

/** Display the remedy supplied with each limit. */
export type StopReason = SavedBudgetStop['reasons'][number];

/** Keep amounts tied to the state of the individual call. */
export type StoppedCall = SavedBudgetStop['calls'][number];

/** Describe the progress of the selected turn. */
export type StoppedExecution = SavedBudgetStop['work'][number]['execution'];
