import { Pool, type PoolClient } from 'pg';
import { expect, it, vi } from 'vitest';
import { HandlerRuntime, handlerWorkerConcurrency } from '@opencrane/handlers';
import { dispatcherHandlerNames } from '../src/dispatcher-handlers.ts';
import { reactionWorker } from './support/reaction-worker.ts';

async function workerPoolKeepsRoomForQueueQueries() {
  const setup = await reactionWorker(true);
  const connections = vi.spyOn(Pool.prototype, 'connect');
  const runtimes = vi.spyOn(HandlerRuntime.prototype, 'start');
  await setup.start();
  const queueUrl = setup.storage.queue.options.connectionString;
  function isWorkerPool(pool: unknown): pool is Pool {
    if (!(pool instanceof Pool)) {
      return false;
    }
    return pool.options.connectionString === queueUrl &&
      pool.options.connectionTimeoutMillis === 1000;
  }
  const foundPool = connections.mock.contexts.find(isWorkerPool);
  expect(foundPool, 'The production worker must open its queue database').toBeDefined();
  if (!foundPool) {
    throw new Error('Worker pool unavailable');
  }
  const workerPool = foundPool;
  const clients: PoolClient[] = [];
  async function holdTransaction() {
    const client = await workerPool.connect();
    clients.push(client);
    await client.query('BEGIN');
  }
  const handlerCount = dispatcherHandlerNames(process.env).length;
  // Keep every reaction slot busy, as external calls can do during ordinary work.
  const workerSlots = handlerCount * handlerWorkerConcurrency;
  const reservations: Promise<void>[] = [];
  try {
    for (let index = 0; index < workerSlots; index += 1) {
      reservations.push(holdTransaction());
    }
    const outcomes = await Promise.allSettled(reservations);
    function rejected(outcome: PromiseSettledResult<void>) {
      return outcome.status === 'rejected';
    }
    expect(outcomes.filter(rejected)).toEqual([]);
    const runtime: unknown = runtimes.mock.contexts[0];
    if (!(runtime instanceof HandlerRuntime)) {
      throw new Error('Worker runtime unavailable');
    }
    const jobs = await runtime.boss.fetch('create-assistant');
    expect(jobs).toEqual([]);
    // Fetch and maintenance queries must still get a connection while handlers wait.
    const queues = await workerPool.query('SELECT name FROM pgboss.queue');
    expect(queues.rows.length).toBeGreaterThan(0);
    expect(workerPool.waitingCount).toBe(0);
  } finally {
    for (const client of clients) {
      await client.query('ROLLBACK');
      client.release();
    }
  }
}

it.skipIf(!process.env['PG_TEST_URL'])(
  'keeps queue queries available while every configured reaction slot holds a transaction',
  workerPoolKeepsRoomForQueueQueries,
);
