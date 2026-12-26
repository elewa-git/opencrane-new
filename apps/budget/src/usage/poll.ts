/** @file Run one ordered pass over usage, the spending period and expiring reservations. */

import type { BudgetActor } from '@opencrane/models/budget-actor';
import type { Db } from '@opencrane/projections/db';

import { checkLease } from '../command/lease.ts';

type PollWriter = Pick<BudgetActor, 'period' | 'expire'> & {
  readonly store: Pick<BudgetActor['store'], 'head'>;
};

/** Bind one reader to the current writer inside its lease. The caller owns the poll schedule. */
export function budgetPoll(
  locked: Db, writer: PollWriter, ingest: () => Promise<void>, requireIdle: () => void,
)
{
  let active = false;

  /** Stop on the first failure and keep the reader's cursor at its last saved report. */
  async function poll()
  {
    if (active)
      throw new Error('Budget poll already in progress');
    active = true;
    try
    {
      await checkLease(locked);
      await writer.store.head();
      await ingest();
      await checkLease(locked);
      requireIdle();
      await writer.period();
      await checkLease(locked);
      requireIdle();
      await writer.expire();
    }
    finally
    {
      active = false;
    }
  }

  return poll;
}
