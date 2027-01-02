/** @file Name the saved run whose spending limit the budget checks use. */
import type { BudgetState } from '@opencrane/budgets-replay/types';

/** Describe a run with its spending limit, its people and the reason it stopped, if any. */
export type Root = BudgetState['roots'][number];
