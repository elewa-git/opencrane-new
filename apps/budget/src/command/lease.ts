/** @file Probe only the checked-out database session holding the silo's writer lock. */

import { budgetCommandTimeoutMs } from '@opencrane/budgets-commands/transport';
import type { Db } from '@opencrane/projections/db';

const probe = 'SELECT 1';

/** Preserve the installed process's initial session check before its service checks. */
export async function beginPoll(locked: Db): Promise<void>
{
  await locked.query(probe);
}

/** A failed probe stops admission even when another pool connection would still respond. */
export async function checkLease(locked: Db, deadline = Infinity): Promise<void>
{
  const limit = performance.now() + budgetCommandTimeoutMs;
  const options = { deadline: Math.min(deadline, limit) };
  await locked.query(probe, [], options);
}
