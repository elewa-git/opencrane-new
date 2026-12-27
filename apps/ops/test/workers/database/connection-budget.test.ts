/** @file Check that deployed services leave room for database administration. */
import { readFile } from 'node:fs/promises';
import { Pool } from 'pg';
import { expect, it, vi } from 'vitest';

import { dispatcherHandlerNames } from '@opencrane/handlers-selection/dispatcher';
import { handlerWorkerConcurrency } from '@opencrane/handlers/queue';
import { connectComputers, connectMcpCatalogue, connectMemberFeed,
  connectProjectionDb } from '@opencrane/projections/postgres';

import { connectDispatcherDb } from '../../../src/dispatcher/dispatcher-database.ts';

const installedConnectionLimit = 95;
const dispatcherConnectionLimit = 27;
const maximumServerPoolSize = 2;
const contentAndMemoryPools = 2;
const projectionPools = 9;
const openfgaConnections = 30;
const backupAndCheckConnections = 4;

/** Count the real pools opened by the installed services against the PostgreSQL limit. */
async function installedServicesFitTheDatabase()
{
  const url = process.env['PG_TEST_URL']!;
  const observed = vi.spyOn(Pool.prototype, 'on');
  /** A listener can be registered on another object, so check the actual receiver first. */
  function poolAt(index: number): Pool | undefined
  {
    if (observed.mock.contexts[index] instanceof Pool) {
      return observed.mock.contexts[index];
    }
    return undefined;
  }

  /** Count each pool once even if it registered multiple listeners. */
  function openedPools()
  {
    const pools = new Set<Pool>();
    for (let index = 0; index < observed.mock.contexts.length; index++) {
      const pool = poolAt(index);
      if (pool) {
        pools.add(pool);
      }
    }
    return pools;
  }

  /** Fail the test if a service cannot keep its PostgreSQL connection. */
  function failed(error: Error)
  {
    throw error;
  }
  const ordinary = connectProjectionDb(url, failed);
  const ordinaryPool = poolAt(0);
  if (!ordinaryPool) {
    throw new Error('Ordinary database pool was not created');
  }
  const ordinaryConnections = ordinaryPool.options.max;
  const catalogue = connectMcpCatalogue(url);
  const computers = connectComputers(url);
  const feed = await connectMemberFeed(url);
  const serverPools = openedPools();
  const environment = { PERSONAL_KEY_DIRECTORY: '/synthetic-personal',
    CONNECTION_CUSTODY_FILE: '/synthetic-custody', MEMORY_KEY_DIRECTORY: '/synthetic-memory',
    BUDGET_SETTLEMENT_URL: 'http://127.0.0.1:1',
    GATEWAY_MAINTENANCE_URL: 'http://127.0.0.1:1', MCP_KUBE_NAMESPACE: 'synthetic' };
  observed.mockClear();
  const dispatcher = connectDispatcherDb(url, failed, environment);
  const dispatcherPools = openedPools();
  try {
    const handlers = expect(dispatcherHandlerNames(environment));
    handlers.toHaveLength(18);
    let serverConnections = 0;
    for (const pool of serverPools) {
      serverConnections += pool.options.max;
    }
    const serverSource = await readFile(
      new URL('../../../../server/src/main.ts', import.meta.url), 'utf8');
    const modelsSource = await readFile(
      new URL('../../../../server/src/models-main.ts', import.meta.url), 'utf8');
    const serverReadPools = serverSource.match(/connectProjectionDb\(/gu) ?? [];
    const modelsReadPools = modelsSource.match(/connectProjectionDb\(/gu) ?? [];
    const serverReads = expect(serverReadPools);
    serverReads.toHaveLength(2);
    const modelReads = expect(modelsReadPools);
    modelReads.toHaveLength(2);
    // Include the server's separate Memory read pool.
    serverConnections += (serverReadPools.length - 1) * ordinaryConnections;
    let dispatcherConnections = 0;
    for (const pool of dispatcherPools) {
      dispatcherConnections += pool.options.max;
    }
    // Count content and Memory read pools, in addition to jobs and queue queries.
    dispatcherConnections += contentAndMemoryPools * ordinaryConnections;
    const projectionConnections = projectionPools * ordinaryConnections;
    const routineLeadershipConnections = ordinaryConnections;
    const modelConnections = modelsReadPools.length * ordinaryConnections;
    const total = serverConnections + dispatcherConnections + projectionConnections +
      routineLeadershipConnections + modelConnections + openfgaConnections + backupAndCheckConnections;
    const capacity = expect(total);
    capacity.toBeLessThanOrEqual(installedConnectionLimit);
    const allocation = expect(total);
    allocation.toBe(installedConnectionLimit);
    const dispatcherShare = expect(dispatcherConnections);
    dispatcherShare.toBe(dispatcherConnectionLimit);
    const concurrency = expect(handlerWorkerConcurrency);
    concurrency.toBe(1);
    for (const pool of serverPools) {
      const maximum = expect(pool.options.max);
      maximum.toBe(maximumServerPoolSize);
    }
  } finally {
    await feed.close();
    await computers.close();
    await catalogue.close();
    await ordinary.close();
    await dispatcher.close();
  }
}

it.skipIf(!process.env['PG_TEST_URL'])(
  'keeps all installed service pools below the 100-connection database limit',
  installedServicesFitTheDatabase,
);
