/** @file Probe only the checked-out database session holding the silo's writer lock. */

import { budgetCommandTimeoutMs } from '@opencrane/budgets-commands/transport';
import type { Db } from '@opencrane/projections/db';

const probe = 'SELECT 1';

/** A failed probe stops admission even when another pool connection would still respond. */
export async function checkLease(locked: Db): Promise<void>
{
  const options = { deadline: performance.now() + budgetCommandTimeoutMs };
  await locked.query(probe, [], options);
}
