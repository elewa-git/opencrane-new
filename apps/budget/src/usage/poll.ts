/** @file Run one ordered pass over usage, the spending period and expiring reservations. */

import type { BudgetActor } from '@opencrane/models/budget-actor';
import type { Db } from '@opencrane/projections/db';

import { checkLease } from '../command/lease.ts';

type PollWriter = Pick<BudgetActor, 'period' | 'expire'> & {
  readonly store: Pick<BudgetActor['store'], 'head'>;
};

/** Refuse a month change or expiry while an authenticated report is still arriving. */
export function budgetPoll(
  locked: Db, writer: PollWriter, ingest: () => Promise<void>, requireIdle: () => void,
)
{
  const probe = checkLease.bind(undefined, locked);
  const listener = { requireIdle };
  const poll = orderedPoll(writer, probe, listener);
  return poll.bind(undefined, ingest);
}

/** Bind the installed writer to its only local reader. The launcher supplies the schedule. */
export function localBudgetPoll(locked: Db, writer: PollWriter)
{
  /** Losing the writer session is fatal even when the launcher tolerates broker outages. */
  async function requireLeadership()
  {
    try
    {
      await checkLease(locked);
    }
    catch (cause)
    {
      throw new Error('Budget writer lease unavailable', { cause });
    }
  }

  return orderedPoll(writer, requireLeadership, undefined);
}

/** Let only one reader advance the cursor and finish delivery before changing reservations. */
function orderedPoll(
  writer: PollWriter,
  checkSession: () => Promise<void>,
  listener: { requireIdle: () => void } | undefined,
)
{
  let active = false;

  /** Stop on the first failure and keep the reader's cursor at its last saved report. */
  async function poll(ingest: () => Promise<void>)
  {
    if (active)
      throw new Error('Budget poll already in progress');
    active = true;
    try
    {
      await checkSession();
      await writer.store.head();
      await ingest();
      await checkSession();
      listener?.requireIdle();
      await writer.period();
      await checkSession();
      listener?.requireIdle();
      await writer.expire();
    }
    finally
    {
      active = false;
    }
  }

  return poll;
}
