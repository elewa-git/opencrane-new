/** @file Run one ordered pass over usage, the spending period and expiring reservations. */

import type { BudgetActor } from '@opencrane/models/budget-actor';
import type { Db } from '@opencrane/projections/db';

import { beginPoll, checkLease } from '../command/lease.ts';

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
  const begin = orderedPoll(writer, probe, listener);

  /** Read from the bound Gateway only after checking the private listener's lease. */
  async function poll()
  {
    const read = await begin();
    await read(ingest);
  }

  return poll;
}

/** Bind the installed writer to its only local reader. The launcher supplies the schedule. */
export function localBudgetPoll(locked: Db, writer: PollWriter)
{
  let failure: Error | undefined;

  /** Stop admission before draining the child if this particular session failed. */
  function lostLease()
  {
    return failure !== undefined;
  }

  /** Losing the writer session is fatal even when the launcher tolerates broker outages. */
  async function requireLeadership(probe: typeof checkLease)
  {
    if (failure)
      throw failure;
    try
    {
      await probe(locked);
    }
    catch (cause)
    {
      failure = new Error('Budget writer lease unavailable', { cause });
      throw failure;
    }
  }

  const start = requireLeadership.bind(undefined, beginPoll);
  const verify = requireLeadership.bind(undefined, checkLease);
  const begin = orderedPoll(writer, verify, undefined, start);
  return { begin, lostLease };
}

/** Let only one reader advance the cursor and finish delivery before changing reservations. */
function orderedPoll(
  writer: PollWriter,
  checkSession: () => Promise<void>,
  listener: { requireIdle: () => void } | undefined,
  start = checkSession,
)
{
  let active = false;

  /** Let the launcher check its services after the lease, before reading the broker. */
  async function begin()
  {
    if (active)
      throw new Error('Budget poll already in progress');
    active = true;
    try
    {
      await start();
    }
    catch (failure)
    {
      active = false;
      throw failure;
    }

    let pending = true;

    /** Read once per successful lease check. Leave the cursor at the last saved report. */
    async function read(ingest: () => Promise<void>)
    {
      if (!pending)
        throw new Error('Budget poll already used');
      pending = false;
      try
      {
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

    return read;
  }

  return begin;
}
