/** @file Remember the last saved limit as the budget writer replays the stream. */

import { applyBudget } from '@opencrane/budgets-replay';
import type { BudgetState } from '@opencrane/budgets-replay/types';
import type { StoredEvent } from '@opencrane/event-store/contract';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { BudgetEventType } from '@opencrane/events-fields/budget';

import { ceilingReceipt } from './ceiling-command.ts';

/** Rebuild the latest limit receipt, including any stop saved after the limit. */
export class CeilingReceiptRecovery
{
  private lastCeiling: StoredEvent | undefined;

  /** Replay changes in order and remember the last recorded limit for recovery. */
  apply(event: EventEnvelope, sequence: number, state: BudgetState)
  {
    applyBudget(state, event, sequence);
    if (event.type === BudgetEventType.CeilingSet) {
      this.lastCeiling = { event, sequence };
    }
  }

  /** Use the recovered limit and any stop that was recorded after it. */
  receipt(state: BudgetState)
  {
    return ceilingReceipt(this.lastCeiling!, state);
  }
}
