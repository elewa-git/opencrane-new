import { assert, expect, it, vi } from 'vitest';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import type { Query } from '@opencrane/projections/db';
import { HandlerRuntime } from '@opencrane/handlers-queue';
import type { QueueRow, QueueValue } from '@opencrane/handlers/queue.types';
import { registerHandler } from '@opencrane/handlers/registration';
import { fixture, logger } from '@opencrane/handlers-fixture';

async function failedSettingsReloadStopsStartup(failure: Error | string | undefined)
{
  const services = await fixture();
  const query = services.db.query.bind(services.db);
  let reloading = false;
  const failedRead = vi.fn<() => Promise<never>>();
  failedRead.mockRejectedValue(failure);
  async function readSettings(sql: string, values?: QueueValue[])
  {
    if (reloading && sql.includes('q.retry_limit as "retryLimit"')) {
      return failedRead();
    }
    return query<QueueRow>(sql, values);
  }
  const queueDatabase: { query: typeof readSettings } = services.db;
  const queries = vi.spyOn(queueDatabase, 'query');
  queries.mockImplementation(readSettings);
  async function noWork(_event: EventEnvelope, transaction: Query)
  {
    await transaction.query('SELECT 1');
  }
  const handlers = [registerHandler('update-members', noWork)];
  const db = services.db;
  const options = { db, logger, silo: 'test', handlers };
  const runtime = new HandlerRuntime(options);
  const stop = runtime.boss.stop.bind(runtime.boss);
  async function stopBeforeReload(...args: Parameters<typeof stop>)
  {
    await stop(...args);
    reloading = true;
  }
  const stopping = vi.spyOn(runtime.boss, 'stop');
  stopping.mockImplementation(stopBeforeReload);
  const pollers = vi.spyOn(runtime.boss, 'work');
  let ready = false;
  async function startWorker()
  {
    await runtime.start();
    await runtime.work();
    ready = true;
  }
  try {
    await expect(startWorker()).rejects.toBe(failure);
    assert.lengthOf(failedRead.mock.calls, 1);
    assert.isEmpty(pollers.mock.calls);
    assert.isFalse(ready);
  } finally {
    queries.mockRestore();
    stopping.mockRestore();
    pollers.mockRestore();
    await runtime.stop();
    await services.close();
  }
}

function rejectDatabaseError()
{
  const failure = new Error('Injected queue settings read failure');
  return failedSettingsReloadStopsStartup(failure);
}

function rejectTextFailure()
{
  return failedSettingsReloadStopsStartup('Settings unavailable');
}

function rejectMissingReason()
{
  return failedSettingsReloadStopsStartup(undefined);
}

const databaseTest = it.skipIf(!process.env['PG_TEST_URL']);
databaseTest(
  'reports a failed queue settings reload before starting pollers or becoming ready',
  rejectDatabaseError,
);
databaseTest('preserves a text failure from the settings query', rejectTextFailure);
databaseTest('refuses startup even when the settings query rejects without a reason',
  rejectMissingReason);
