/** @file Check when the dispatcher may start and stop the connection custody scan. */
import { fork, type ForkOptions, type Serializable } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm, writeFile, readFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';
import { expect, it } from 'vitest';

import { until, databases } from '@opencrane/authz/testing';
import { natsFixture } from '@opencrane/event-store/testing';
import { connectionOperationClosedDataSchema } from '@opencrane/events-connections/profiles';
import { provisionDispatcher } from '@opencrane/handlers/dispatcher';

import { WorkerFault, WorkerSignal } from '../worker-controls.ts';
import { ConnectionRecord } from './connections.ts';
import { dispatcherExit, missingReadinessFile, workerSigningKey } from './process.ts';

const Scenario = {
  MissingChange: 'missing changed',
  ConfiguredChange: 'configured changed',
  MissingReady: 'missing ready',
  ConfiguredReady: 'configured ready',
  Hanging: 'hanging',
  WatcherFailure: 'hanging watcher failure',
  ScanFailure: 'scan failure',
} as const;

type ScenarioName = typeof Scenario[keyof typeof Scenario];

const emptyPath = '';
const expiredOperation = connectionOperationClosedDataSchema.shape.reason.value;

async function workerWaitsBeforeStartingReactions(scenario: ScenarioName)
{
  const changed = scenario === Scenario.MissingChange || scenario === Scenario.ConfiguredChange;
  const configured = scenario !== Scenario.MissingChange && scenario !== Scenario.MissingReady;
  const watcherFailure = scenario === Scenario.WatcherFailure;
  const scanFailure = scenario === Scenario.ScanFailure;
  const hanging = scenario === Scenario.Hanging || watcherFailure;
  let fault: typeof WorkerFault[keyof typeof WorkerFault] = WorkerFault.None;
  if (watcherFailure) {
    fault = WorkerFault.Watcher;
  } else if (scanFailure) {
    fault = WorkerFault.Scan;
  }
  const held = Promise.withResolvers<void>();
  let lists = 0;
  let listClosed = false;
  function closed()
  {
    listClosed = true;
  }
  async function respond(request: IncomingMessage, response: ServerResponse)
  {
    const method = expect(request.method);
    method.toBe('GET');
    const path = expect(request.url);
    path.toContain('/secrets?');
    lists += 1;
    response.once('close', closed);
    if (hanging) {
      await held.promise;
    }
    response.end(JSON.stringify({ items: [], metadata: {} }));
  }
  function listener(request: IncomingMessage, response: ServerResponse)
  {
    void respond(request, response);
  }
  const server = createServer(listener);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string')
    throw new Error('Fixture unavailable');
  const storage = await databases();
  const pool = storage.queue;
  const connectionString = pool.options.connectionString;
  const nats = await natsFixture();
  const directory = await mkdtemp(`${tmpdir()}/worker-subscriptions-`);
  const signingKey = await workerSigningKey(directory);
  await writeFile(`${directory}/kubectl`, `#!/bin/sh\necho called >> '${directory}/calls'\nexit 1\n`,
    { mode: 0o700 });
  await pool.query(`CREATE TABLE handler_dispatcher (
    id INTEGER PRIMARY KEY, silo TEXT, manifest TEXT, sequence BIGINT)`);

  const commandSettings = nats.env();
  const commandEnv: Record<string, string> = {};
  for (const [setting, value] of Object.entries(commandSettings)) {
    commandEnv[`COMMAND_${setting}`] = value;
  }
  const env = { ...process.env, ...nats.env('dispatcher'), ...commandEnv,
    DEV_DISPATCHER_READY_FILE: `${directory}/dispatcher-ready`,
    DATABASE_URL: connectionString, CONTENT_DATABASE_URL: await storage.postgres(),
    SILO_ID: 'test', OPENFGA_API_URL: 'http://unused',
    OPENFGA_STORE_ID: '01ARZ3NDEKTSV4RRFFQ69G5FAV',
    OPENFGA_MODEL_ID: '01ARZ3NDEKTSV4RRFFQ69G5FAV', KUBECONFIG: '/unused',
    KUBE_NAMESPACE: 'test', TOKEN_SIGNING_KEY_FILE: signingKey,
    TOKEN_ISSUER: 'https://test.example', LOG_LEVEL: 'info',
    CONNECTION_CUSTODY_FILE: `${directory}/custody.json`,
    WORKER_TEST_FAULT: fault,
    PATH: `${directory}:${process.env['PATH'] ?? emptyPath}` };
  if (configured) {
    const bytes = Buffer.alloc(32, 7);
    const encoded = bytes.toString('base64');
    const config = { apiUrl: `http://127.0.0.1:${address.port}`, namespace: 'custody',
      journalDirectory: `${directory}/journal`, currentKeyId: 'fixture',
      keys: { fixture: encoded } };
    await writeFile(env.CONNECTION_CUSTODY_FILE, JSON.stringify(config));
  }
  if (changed) {
    await pool.query("INSERT INTO handler_dispatcher VALUES (1, 'test', '[]', 0)");
  }
  await provisionDispatcher(nats.connection);
  const event = { id: 'scan-startup', type: ConnectionRecord.Closed, source: 'fixture',
    silo: 'test', subject: 'connection-member-server-profile', time: new Date().toISOString(),
    correlation: {}, data: { userId: 'member', serverId: 'server', profile: 'profile',
      operationId: 'abandoned', generation: 1, expectedSequence: 0, appendUntil: 1,
      reason: expiredOperation } };
  await nats.seed([event]);
  const filename = new URL('../../../src/worker.ts', import.meta.url);
  const execArgv = ['--experimental-strip-types'];
  if (hanging || scanFailure) {
    const faults = new URL('../worker-faults.ts', import.meta.url);
    execArgv.push('--experimental-test-module-mocks', '--import', faults.href);
  }
  const options: ForkOptions = { env, execArgv,
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'] };
  const child = fork(filename, ['dispatcher'], options);
  const exited = dispatcherExit(child);
  const watcherReady = Promise.withResolvers<void>();
  const runtimeStopped = Promise.withResolvers<void>();
  const scanReady = Promise.withResolvers<void>();
  let storageClosing = false;
  function received(message: Serializable)
  {
    if (message === WorkerSignal.WatcherReady) {
      watcherReady.resolve();
    }
    if (message === WorkerSignal.RuntimeStopped) {
      runtimeStopped.resolve();
    }
    if (message === WorkerSignal.ScanReady) {
      scanReady.resolve();
    }
    if (message === WorkerSignal.StorageClosing) {
      storageClosing = true;
    }
  }
  child.on('message', received);
  let output = '';
  function collect(chunk: Buffer)
  {
    output += chunk.toString();
  }
  child.stdout?.on('data', collect);
  child.stderr?.on('data', collect);
  try {
    async function started()
    {
      if (child.exitCode !== null) {
        throw new Error(output);
      }
      if (changed) {
        return output.includes('--dry-run');
      }
      const checkpoint = await pool.query<{ sequence: string }>(
        'SELECT sequence FROM handler_dispatcher');
      return Number(checkpoint.rows[0]?.sequence) === 1;
    }
    await until(started);
    if (scanFailure) {
      await scanReady.promise;
      child.send('reject-scan');
      function stoppedAfterFailure()
      {
        return child.exitCode !== null;
      }
      await until(stoppedAfterFailure);
      const failedExit = expect(child.exitCode);
      failedExit.toBe(1);
      const failedSignal = expect(child.signalCode);
      failedSignal.toBeNull();
      const failureLog = expect(output);
      failureLog.toContain('Connection custody scan failed');
      const hiddenResponse = expect(output);
      hiddenResponse.not.toContain('synthetic-private-scan-response');
      const noLists = expect(lists);
      noLists.toBe(0);
      return;
    }
    if (!configured) {
      const disabledWarning = expect(output);
      disabledWarning.toContain('Connection cleanup disabled: custody file is missing');
      const noCleanupHandler = expect(output);
      noCleanupHandler.not.toContain('cleanup-connection');
    }
    const hiddenFilename = expect(output);
    hiddenFilename.not.toContain(env.CONNECTION_CUSTODY_FILE);
    if (changed) {
      const gatewayWarning = expect(output);
      gatewayWarning.toContain('prepare-gateway-configuration');
      const drainWarning = expect(output);
      drainWarning.toContain('drain');
      const pendingJobs = expect((await pool.query<{ id: string }>('SELECT * FROM pgboss.job')).rows);
      pendingJobs.toEqual([]);
      const receipts = expect((await pool.query<{ event_id: string }>('SELECT * FROM handler_receipts')).rows);
      receipts.toEqual([]);
      const commands = expect(readFile(`${directory}/calls`));
      await commands.rejects.toThrow('ENOENT');
    }
    if (configured && !changed) {
      function listed()
      {
        return lists === 1;
      }
      await until(listed);
      if (hanging) {
        const activeScan = expect(listClosed);
        activeScan.toBe(false);
        if (watcherFailure) {
          await watcherReady.promise;
          child.send('reject-watcher');
          function watcherFailed()
          {
            return output.includes('Computer watcher failed');
          }
          await until(watcherFailed);
          const watcherCause = expect(output);
          watcherCause.toContain('Fixture watcher read failed');
          const privateDetails = expect(output);
          privateDetails.not.toContain('synthetic-private-watcher-response');
          async function readinessWithdrawn()
          {
            try {
              await readFile(env.DEV_DISPATCHER_READY_FILE);
              return false;
            } catch (error) {
              if (!(error instanceof Error && missingReadinessFile(error))) {
                throw error;
              }
              return true;
            }
          }
          await until(readinessWithdrawn);
          const running = expect(child.exitCode);
          running.toBeNull();
        }
        child.kill('SIGTERM');
        // Wait for queue shutdown so it cannot hide a missing wait for the scan.
        await runtimeStopped.promise;
        await delay(500);
        const duringDrain = expect(child.exitCode);
        duringDrain.toBeNull();
        const graceful = expect(child.signalCode);
        graceful.toBeNull();
        const requestPending = expect(listClosed);
        requestPending.toBe(false);
        // Check storage too: the open HTTP request can keep Node alive after storage closes.
        const storageOpen = expect(storageClosing);
        storageOpen.toBe(false);
        held.resolve();
        await exited;
        const outcome = expect(child.exitCode);
        outcome.toBe(watcherFailure ? 1 : 0);
        const requestCompleted = expect(listClosed);
        requestCompleted.toBe(true);
        const closing = expect(storageClosing);
        closing.toBe(true);
      }
    } else {
      await delay(100);
      const noRequests = expect(lists);
      noRequests.toBe(0);
    }
  } finally {
    held.resolve();
    if (child.exitCode === null && child.signalCode === null) {
      child.kill('SIGTERM');
      await exited;
    }
    server.closeAllConnections();
    server.close();
    await once(server, 'close');
    await nats.close();
    await rm(directory, { recursive: true, force: true });
    await storage.close();
  }
}

const scenarios = Object.values(Scenario);
const requiresPostgres = { skip: !process.env['PG_TEST_URL'] };
it.each(scenarios)('worker starts custody scanning only after subscriptions agree: %s',
  requiresPostgres, workerWaitsBeforeStartingReactions);
