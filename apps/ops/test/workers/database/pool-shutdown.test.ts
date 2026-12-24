/** @file Pin shutdown order and causes when dispatcher pools cannot close. */
import { Pool } from 'pg';
import { expect, it, vi } from 'vitest';

import { connectDispatcherDb } from '../../../src/dispatcher/dispatcher-database.ts';

const driverMessage = 'driver stopped';

/** Report an unexpected connection attempt without swallowing its cause. */
function unexpectedConnection(error: Error): never
{
  throw error;
}

/** Both pools must start closing before the first result becomes available. */
async function reportBothFailures()
{
  const client = connectDispatcherDb('postgres://localhost/unused', unexpectedConnection, {});
  const reactions = Promise.withResolvers<void>();
  const poolError = new Error('Reaction pool unavailable');
  const queries = Promise.withResolvers<void>();
  const shutdown: { end(): Promise<void> } = Pool.prototype;
  const close = vi.spyOn(shutdown, 'end');

  /** Hold the reaction pool while the independent queue pool closes. */
  function waitForReactions()
  {
    return reactions.promise;
  }

  /** Exercise a driver that rejects with a message instead of an Error. */
  function rejectQueries()
  {
    return queries.promise;
  }
  close.mockImplementationOnce(waitForReactions);
  close.mockImplementationOnce(rejectQueries);

  try
  {
    const closing = client.close();
    const attempts = expect(close);
    attempts.toHaveBeenCalledTimes(2);
    queries.reject(driverMessage);
    reactions.reject(poolError);
    const failed = expect(closing);
    await failed.rejects.toBeInstanceOf(AggregateError);
    const first = expect(closing);
    await first.rejects.toHaveProperty('errors.0', poolError);
    const second = expect(closing);
    await second.rejects.toHaveProperty('errors.1.cause', driverMessage);
  }
  finally
  {
    queries.resolve();
    reactions.resolve();
    close.mockRestore();
  }
}

it('closes both pools concurrently and reports each cause in pool order', reportBothFailures);
