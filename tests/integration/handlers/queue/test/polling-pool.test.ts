import { expect, it } from 'vitest';
import { Pool, type PoolClient } from 'pg';
import { pgDb } from '@opencrane/projections-database/postgres';
import type { Query } from '@opencrane/projections/db';
import { HandlerRuntime, handlerWorkerConcurrency } from '@opencrane/handlers-queue';
import { registerHandler } from '@opencrane/handlers/registration';
import { fixture, logger, until } from '@opencrane/handlers-fixture';

async function emptyQueuesLeaveRoomForOtherQueries(operation: 'poll' | 'settings') {
  const services = await fixture();
  const poolOptions = { connectionString: services.connectionString,
    max: 10, connectionTimeoutMillis: 1000 };
  const pool = new Pool(poolOptions);
  const workerDb = pgDb(pool);
  const held = Promise.withResolvers<void>();
  let polling = 0;
  let workersStarted = false;
  async function holdPoll<Row extends Record<string, unknown>>(sql: string, values?: unknown[]) {
    polling += 1;
    const client = await pool.connect();
    try {
      await held.promise;
      return await client.query<Row>(sql, values);
    } finally {
      client.release();
    }
  }
  function query<Row extends Record<string, unknown>>(sql: string, values?: unknown[]) {
    const slowPoll = operation === 'poll' && sql.includes('strict_fifo_heads AS MATERIALIZED');
    const slowSettings = operation === 'settings' && workersStarted &&
      sql.includes('q.retry_limit as "retryLimit"');
    if (slowPoll || slowSettings) {
      return holdPoll<Row>(sql, values);
    }
    return workerDb.query<Row>(sql, values);
  }
  const database = { ...workerDb, query };
  async function noWork(_event: unknown, transaction: Query) {
    await transaction.query('SELECT 1');
  }
  const handlers = [registerHandler('update-members', noWork),
    registerHandler('seed-ownership', noWork), registerHandler('create-assistant', noWork)];
  if (operation === 'settings') {
    handlers.push(registerHandler('claim-computer', noWork));
    handlers.push(registerHandler('seed-model-grants', noWork));
  }
  const runtimeOptions = { db: database, logger, silo: 'test', handlers };
  const runtime = new HandlerRuntime(runtimeOptions);
  let dispatcher: PoolClient | undefined;
  function pollsStarted() {
    return Promise.resolve(polling === handlers.length * handlerWorkerConcurrency);
  }
  try {
    await runtime.start();
    // Reserve the connection that dispatch holds while waiting for events.
    dispatcher = await pool.connect();
    workersStarted = true;
    await runtime.work();
    if (operation === 'poll') {
      await until(pollsStarted);
    }
    // Keep slow queue reads open together; unrelated work must still progress.
    const result = await workerDb.query('SELECT 1 AS available');
    expect(result.rows[0]?.['available']).toBe(1);
  } finally {
    held.resolve();
    dispatcher?.release();
    await runtime.stop();
    await pool.end();
    await services.close();
  }
}

function slowPolls() {
  return emptyQueuesLeaveRoomForOtherQueries('poll');
}

function coldQueueSettings() {
  return emptyQueuesLeaveRoomForOtherQueries('settings');
}

it.skipIf(!process.env['PG_TEST_URL'])(
  'leaves room for other queries while three empty queues have slow polls',
  slowPolls,
);

it.skipIf(!process.env['PG_TEST_URL'])(
  'loads new queue settings before concurrent pollers can exhaust the pool',
  coldQueueSettings,
);
