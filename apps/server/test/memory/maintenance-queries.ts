/** @file Check that a maintenance read bounds every database lookup used to decide access. */
import { assert, vi } from 'vitest';

import type { Query } from '@opencrane/projections/db';

/** Record the real queries for one request. Restore the database method in a finally block. */
export function trackMaintenanceQueries(database: Query)
{
  const statements: string[] = [];
  const unbounded: string[] = [];
  const run = database.query.bind(database);

  /** Pass the original limits through to PostgreSQL so a missing deadline remains visible. */
  function record<Parameter>(sql: string, values?: Parameter[], options?: Parameters<Query['query']>[2])
  {
    statements.push(sql);
    if (options?.deadline === undefined)
      unbounded.push(sql);
    return run(sql, values, options);
  }

  const spy = vi.spyOn(database, 'query');
  spy.mockImplementation(record);

  /** Require evidence of each access check even if the server returned a successful response. */
  function checkDeadlines()
  {
    assert.deepEqual(unbounded, []);
    for (const table of ['projection_checkpoints', 'groups', 'computers'])
    {
      /** Find the lookup without depending on how the query is formatted. */
      function readsTable(sql: string)
      {
        return sql.includes(table);
      }
      const seen = statements.some(readsTable);
      assert.isTrue(seen, `Expected an access check using ${table}`);
    }
  }

  /** Finish observing this request before testing another reader. */
  function restore()
  {
    spy.mockRestore();
  }

  return { checkDeadlines, restore };
}

/** Pause the history lookup until the test has removed the reader from the team. */
export function holdMaintenanceRead(database: Query)
{
  const run = database.query.bind(database);
  const started = Promise.withResolvers<void>();
  const held = Promise.withResolvers<void>();

  /** Leave access checks free to observe a change in membership during a slow load. */
  async function read<Parameter>(
    sql: string, values?: Parameter[], options?: Parameters<Query['query']>[2],
  )
  {
    if (sql.includes('SELECT run.event_id'))
    {
      started.resolve();
      await held.promise;
    }
    return run(sql, values, options);
  }

  const spy = vi.spyOn(database, 'query');
  spy.mockImplementation(read);

  /** Stop delaying later maintenance requests. */
  function restore()
  {
    spy.mockRestore();
  }

  return { started: started.promise, release: held.resolve, restore };
}
