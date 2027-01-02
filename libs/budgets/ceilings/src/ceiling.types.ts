/** @file Describe the writer and spending limit fields needed to recover a ceiling command. */

import type { z } from 'zod';

import type { BudgetState } from '@opencrane/budgets-replay/types';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { budgetCeilingSetDataSchema } from '@opencrane/events-budgets/limits';

/** Require the same silo, history and applied state when a command waits in the writer queue. */
export interface CeilingWriter
{
  /** Read the limit history and any later changes for this command. */
  store: EventStore;
  /** Identify the installation whose limit is changing. */
  silo: string;
  /** Stop looking for receipts at the last change this writer applied. */
  state: BudgetState;
}

/** The pre-parse scope may be any string. Keep every other field and its optionality. */
type ProposedCeiling<Limit extends z.input<typeof budgetCeilingSetDataSchema>> = {
  [Field in keyof Limit]: Field extends 'scope' ? string : Limit[Field];
};

/** Check the scope against the matching payer fields before looking for a saved reply. */
export type CeilingInput = ProposedCeiling<z.input<typeof budgetCeilingSetDataSchema>>;

/** Compare only the fields returned by the saved limit validator. */
export type CeilingChange = z.output<typeof budgetCeilingSetDataSchema>;
