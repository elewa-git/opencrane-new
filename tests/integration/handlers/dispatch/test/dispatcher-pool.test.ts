/** @file Check the dispatcher lock and job delivery while all worker connections are busy. */

import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { Pool, type PoolClient } from 'pg';
import { it } from 'vitest';

import type { Query } from '@opencrane/projections/db';
import { pgDb } from '@opencrane/projections-database/postgres';

import { dispatch } from '@opencrane/handlers-dispatcher';
import { HandlerRuntime } from '@opencrane/handlers-queue';
import { registerHandler } from '@opencrane/handlers/registration';
import { fixture, logger } from '@opencrane/handlers-fixture';

function unusedReaction(): Promise<void>
{
  return Promise.reject(new Error('This test dispatches jobs without starting reaction workers'));
}

/** Probe the installed lock from a different pool. PostgreSQL releases it after the statement. */
async function canStartAnotherDispatcher(observer: Query): Promise<boolean>
{
  const sql = 'SELECT pg_try_advisory_xact_lock(hashtextextended($1, 0)) AS acquired';
  const key = 'opencrane:projection:handler-dispatcher';
  const probe = await observer.query<{ acquired: boolean }>(sql, [key]);
  const row = probe.rows[0];
  if (!row)
    throw new Error('The dispatcher lock probe returned no row');
  return row.acquired;
}

async function dispatchWithoutSpareConnection()
{
  const services = await fixture();
  const poolOptions = {
    connectionString: services.connectionString,
    max: 2,
    connectionTimeoutMillis: 1000,
  };
  const pool = new Pool(poolOptions);
  const handler = registerHandler('update-openfga', unusedReaction);
  const options = { db: pgDb(pool), logger, silo: 'test', handlers: [handler] };
  const runtime = new HandlerRuntime(options);
  const stop = new AbortController();
  const ready = Promise.withResolvers<void>();
  let task: Promise<void> | undefined;
  let busy: PoolClient | undefined;

  async function markReady()
  {
    // Keep the other connection busy, as a running reaction does under load.
    busy = await pool.connect();
    ready.resolve();
  }

  async function stopDispatcher()
  {
    stop.abort();
    busy?.release();
    busy = undefined;
    if (task)
      await Promise.allSettled([task]);
    task = undefined;
  }

  try
  {
    await runtime.start();
    assert.equal(await canStartAnotherDispatcher(services.db), true);
    const hooks = { ready: markReady };
    task = dispatch(services.nats.dispatcherConnection, runtime, stop.signal, hooks);
    await Promise.race([ready.promise, task]);
    assert.equal(await canStartAnotherDispatcher(services.db), false);
    const id = randomUUID();
    const sequence = await services.append(id);
    await Promise.race([services.checkpoint(sequence), task]);
    const saved = await services.db.query<{ id: string; handler: string }>(
      "SELECT data->>'id' AS id, name AS handler FROM pgboss.job",
    );
    const expected = [{ id, handler: 'update-openfga' }];
    assert.deepEqual(saved.rows, expected);
    assert.equal(pool.totalCount, 2);
    assert.equal(pool.waitingCount, 0);
    await stopDispatcher();
    assert.equal(await canStartAnotherDispatcher(services.db), true);
  }
  finally
  {
    await stopDispatcher();
    await runtime.stop();
    await pool.end();
    await services.close();
  }
}

const databaseTest = it.skipIf(!process.env['PG_TEST_URL']);
databaseTest(
  'queues an event using the reserved dispatcher connection when the pool has no spare slot',
  dispatchWithoutSpareConnection,
);
