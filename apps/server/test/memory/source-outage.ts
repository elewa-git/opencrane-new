/** @file Simulate a failed source lookup while the saved fact remains readable. */
import { vi } from 'vitest';

import type { Query } from '@opencrane/projections/db';

/** Fail only message lookups. Restore the returned spy after the request. */
export function interruptMessageReads(database: Query)
{
  const query = database.query.bind(database);

  /** Keep membership and fact reads on the real database with their original deadlines. */
  function read<Parameter>(sql: string, values?: Parameter[], options?: Parameters<Query['query']>[2])
  {
    if (sql.includes('conversation_feed'))
      throw new Error('Message lookup unavailable');
    return query(sql, values, options);
  }

  const spy = vi.spyOn(database, 'query');
  spy.mockImplementation(read);
  return spy;
}
