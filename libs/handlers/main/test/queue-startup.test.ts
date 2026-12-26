import { expect, it, vi } from 'vitest';
import { type Query } from '@opencrane/projections/db';
import { HandlerRuntime } from '../src/queue.ts';
import { registerHandler } from '../src/registration.ts';
import { fixture, logger } from './helpers.ts';

async function failedSettingsReloadStopsStartup() {
  const services = await fixture();
  const failure = new Error('Injected queue settings read failure');
  let reloading = false;
  let failedReads = 0;
  async function query<Row extends Record<string, unknown>>(sql: string, values?: unknown[]) {
    if (reloading && sql.includes('q.retry_limit as "retryLimit"')) {
      failedReads += 1;
      throw failure;
    }
    return services.db.query<Row>(sql, values);
  }
  async function noWork(_event: unknown, transaction: Query) {
    await transaction.query('SELECT 1');
  }
  const handlers = [registerHandler('update-members', noWork)];
  const db = { ...services.db, query };
  const options = { db, logger, silo: 'test', handlers };
  const runtime = new HandlerRuntime(options);
  const stop = runtime.boss.stop.bind(runtime.boss);
  async function stopBeforeReload(...args: Parameters<typeof stop>) {
    await stop(...args);
    reloading = true;
  }
  const stopping = vi.spyOn(runtime.boss, 'stop');
  stopping.mockImplementation(stopBeforeReload);
  const pollers = vi.spyOn(runtime.boss, 'work');
  let ready = false;
  async function startWorker() {
    await runtime.start();
    await runtime.work();
    ready = true;
  }
  try {
    await expect(startWorker()).rejects.toBe(failure);
    expect(failedReads).toBe(1);
    expect(pollers).not.toHaveBeenCalled();
    expect(ready).toBe(false);
  } finally {
    reloading = false;
    await runtime.stop();
    await services.close();
  }
}

it.skipIf(!process.env['PG_TEST_URL'])(
  'reports a failed queue settings reload before starting pollers or becoming ready',
  failedSettingsReloadStopsStartup,
);
