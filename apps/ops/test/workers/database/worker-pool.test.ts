import { Pool, type PoolClient } from 'pg';
import { expect, it, vi } from 'vitest';
import { HandlerRuntime, handlerWorkerConcurrency } from '@opencrane/handlers-queue';
import { dispatcherHandlerNames } from '@opencrane/handlers-selection/dispatcher';
import { reactionWorker } from '../reaction-worker.ts';

function largerPool(selected: Pool | undefined, candidate: Pool): Pool {
  if (!selected || (candidate.options.max ?? 0) > (selected.options.max ?? 0)) {
    return candidate;
  }
  return selected;
}

async function workerPoolKeepsRoomForQueueQueries(exhaustPool: boolean) {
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
  const pools = connections.mock.contexts.filter(isWorkerPool);
  const foundPool = pools.reduce<Pool | undefined>(largerPool, undefined);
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
  let reservationsCount = workerSlots;
  if (exhaustPool) {
    reservationsCount = (workerPool.options.max ?? 0) - 1;
  }
  const reservations: Promise<void>[] = [];
  try {
    for (let index = 0; index < reservationsCount; index += 1) {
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
    const queues = await runtime.options.db.query('SELECT name FROM pgboss.queue');
    expect(queues.rows.length).toBeGreaterThan(0);
    expect(workerPool.waitingCount).toBe(0);
  } finally {
    for (const client of clients) {
      await client.query('ROLLBACK');
      client.release();
    }
  }
}

function configuredReactionSlots() {
  return workerPoolKeepsRoomForQueueQueries(false);
}

function fullReactionPool() {
  return workerPoolKeepsRoomForQueueQueries(true);
}

it.skipIf(!process.env['PG_TEST_URL'])(
  'keeps queue queries available while every configured reaction slot holds a transaction',
  configuredReactionSlots,
);

it.skipIf(!process.env['PG_TEST_URL'])(
  'keeps queue queries available even when the reaction pool has no spare connection',
  fullReactionPool,
);
