import { Pool } from 'pg';
import { readFile } from 'node:fs/promises';
import { expect, it, vi } from 'vitest';
import { handlerWorkerConcurrency } from '@opencrane/handlers';
import { connectComputers, connectMcpCatalogue, connectMemberFeed,
  connectProjectionDb } from '@opencrane/projections';
import { connectDispatcherDb } from '../src/dispatcher-database.ts';
import { dispatcherHandlerNames } from '../src/dispatcher-handlers.ts';

function isPool(value: unknown): value is Pool {
  return value instanceof Pool;
}

async function installedServicesFitTheDatabase() {
  const url = process.env['PG_TEST_URL']!;
  const observed = vi.spyOn(Pool.prototype, 'on');
  function failed(error: Error) {
    throw error;
  }
  const ordinary = connectProjectionDb(url, failed);
  const ordinaryPool = observed.mock.contexts[0];
  if (!isPool(ordinaryPool)) {
    throw new Error('Ordinary database pool was not created');
  }
  const ordinaryConnections = ordinaryPool.options.max;
  const catalogue = connectMcpCatalogue(url);
  const computers = connectComputers(url);
  const feed = await connectMemberFeed(url);
  const serverPoolContexts = observed.mock.contexts.filter(isPool);
  const serverPools = new Set(serverPoolContexts);
  const environment = { PERSONAL_KEY_DIRECTORY: '/synthetic-personal',
    CONNECTION_CUSTODY_FILE: '/synthetic-custody', MEMORY_KEY_DIRECTORY: '/synthetic-memory',
    MODEL_DECISION_URL: 'http://127.0.0.1:1', MCP_KUBE_NAMESPACE: 'synthetic' };
  observed.mockClear();
  const dispatcher = connectDispatcherDb(url, failed, environment);
  const dispatcherPoolContexts = observed.mock.contexts.filter(isPool);
  const dispatcherPools = new Set(dispatcherPoolContexts);
  try {
    expect(dispatcherHandlerNames(environment)).toHaveLength(18);
    let serverConnections = 0;
    for (const pool of serverPools) {
      serverConnections += pool.options.max;
    }
    const serverSource = await readFile(
      new URL('../../server/src/main.ts', import.meta.url), 'utf8');
    const modelsSource = await readFile(
      new URL('../../server/src/models-main.ts', import.meta.url), 'utf8');
    const serverReadPools = serverSource.match(/connectProjectionDb\(/gu) ?? [];
    const modelsReadPools = modelsSource.match(/connectProjectionDb\(/gu) ?? [];
    expect(serverReadPools).toHaveLength(3);
    expect(modelsReadPools).toHaveLength(2);
    // Include the server's separate Memory and personal OAuth pools.
    serverConnections += (serverReadPools.length - 1) * ordinaryConnections;
    let dispatcherConnections = 0;
    for (const pool of dispatcherPools) {
      dispatcherConnections += pool.options.max;
    }
    // Count content and Memory read pools, in addition to jobs and queue queries.
    dispatcherConnections += 2 * ordinaryConnections;
    const projectionConnections = 9 * ordinaryConnections;
    const routineLeadershipConnections = ordinaryConnections;
    const modelConnections = modelsReadPools.length * ordinaryConnections;
    const openfgaConnections = 30;
    const backupAndCheckConnections = 4;
    const total = serverConnections + dispatcherConnections + projectionConnections +
      routineLeadershipConnections + modelConnections + openfgaConnections + backupAndCheckConnections;
    expect(total).toBeLessThanOrEqual(100 - 3);
    expect(total).toBe(97);
    expect(dispatcherConnections).toBe(27);
    expect(handlerWorkerConcurrency).toBe(1);
    for (const pool of serverPools) {
      expect(pool.options.max).toBe(2);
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
