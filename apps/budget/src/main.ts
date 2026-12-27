/** @file Hold the silo's writer lease through replay, service startup and shutdown. */

import { BudgetActor } from '@opencrane/models/budget-actor';
import type { Db } from '@opencrane/projections/db';

import { localBudgetPoll } from './usage/poll.ts';

/** Use this payer when the installation supplies no default group. */
const installationPayer = 'installation-default';

/** Supply the writer, its lease and its local usage check only while this process leads. */
export async function runBudget(
  database: Db,
  store: BudgetActor['store'],
  silo: string,
  serve: (
    locked: Db, actor: BudgetActor, poll: ReturnType<typeof localBudgetPoll>,
  ) => Promise<void>,
  waiting?: Parameters<NonNullable<Db['lock']>>[2],
): Promise<void>
{
  let acquired = false;

  /** Replay and initialise this silo before making any private services available. */
  async function startWriter(locked: Db): Promise<void>
  {
    acquired = true;
    const actor = new BudgetActor(store, silo);
    const payer = process.env['DEFAULT_PAYING_GROUP_ID'] ?? installationPayer;
    await actor.start(undefined, undefined, payer);
    const poll = localBudgetPoll(locked, actor);
    await serve(locked, actor, poll);
  }

  if (!database.lock)
    throw new Error('Budget leadership requires a database lease');
  try {
    await database.lock(`budget-leader:${silo}`, startWriter, waiting);
  } catch (failure) {
    // Only a waiting standby may stop quietly. Always report replay and writer failures.
    if (acquired || !waiting?.signal?.aborted)
      throw failure;
  }
}
