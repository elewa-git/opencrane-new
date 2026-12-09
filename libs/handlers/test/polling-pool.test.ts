import { expect, it } from 'vitest';
import { Pool, type PoolClient } from 'pg';
import { pgDb, type Query } from '@opencrane/projections';
import { HandlerRuntime, handlerWorkerConcurrency, registerHandler } from '../src/index.ts';
import { fixture, logger, until } from './helpers.ts';

async function emptyQueuesLeaveRoomForOtherQueries() {
  const services = await fixture();
  const poolOptions = { connectionString: services.connectionString,
    max: 10, connectionTimeoutMillis: 1000 };
  const pool = new Pool(poolOptions);
  const workerDb = pgDb(pool);
  const held = Promise.withResolvers<void>();
  let polling = 0;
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
    if (sql.includes('strict_fifo_heads AS MATERIALIZED')) {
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
    await runtime.work();
    await until(pollsStarted);
    // Keep slow empty polls open together; unrelated queue work must still progress.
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

it.skipIf(!process.env['PG_TEST_URL'])(
  'leaves room for other queries while three empty queues have slow polls',
  emptyQueuesLeaveRoomForOtherQueries,
);
