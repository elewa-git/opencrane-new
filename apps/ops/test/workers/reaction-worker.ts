/** @file Observe how the Ops dispatcher handles restarts, lost connections and queued work. */
import { randomUUID } from 'node:crypto';
import { PgBoss, TestClock } from 'pg-boss';
import { onTestFinished, vi } from 'vitest';

import { databases } from '@opencrane/authz-fixture';
import { natsFixture } from '@opencrane/nats-broker-fixture';
import * as handlers from '@opencrane/handlers-queue';
import * as dispatcher from '@opencrane/handlers-dispatcher';
import { createLogger } from '@opencrane/observability';
import * as projections from '@opencrane/projections-database/postgres';
import { connectionCustody } from '@opencrane/secrets/connection-custody';
import * as models from '@opencrane/secrets/connection-custody-file';

import { scanNightlyMemory } from '../../src/nightly-memory.ts';
import { WorkerSignal } from './worker-controls.ts';

const CandidatePage = { Listed: 'listed' } as const;

/** Start a real dispatcher on demand and release all connections when the test finishes. */
export async function reactionWorker(pauseHandlers = false)
{
  const storage = await databases();
  const contentUrl = await storage.postgres();
  const content = projections.connectProjectionDb(contentUrl, connectionFailed);
  /** Fail the fixture when a required projection connection closes unexpectedly. */
  function connectionFailed()
  {
    throw new Error('Fixture connection lost');
  }
  const runId = randomUUID();
  const role = `reader_${runId.replaceAll('-', '')}`;
  await storage.queue.query(`CREATE ROLE ${role} LOGIN PASSWORD 'synthetic-reader'`);
  const readerUrl = new URL(contentUrl);
  readerUrl.username = role;
  readerUrl.password = 'synthetic-reader';
  const reader = projections.connectProjectionDb(readerUrl.href, connectionFailed);
  const nats = await natsFixture();
  const clock = new TestClock('2026-10-12T02:00:00Z');
  const loggerOptions = { level: 'silent' };
  const logger = createLogger('reaction-worker-test', loggerOptions);
  const keyring = { currentKeyId: 'test', keys: { test: Buffer.alloc(32) } };
  const custody = connectionCustody('http://127.0.0.1:1', 'test', keyring, '/unused');
  const candidates = vi.spyOn(custody, 'candidates');
  const emptyPage = {
    status: CandidatePage.Listed,
    complete: true,
    stages: [],
    continuation: undefined,
  };
  candidates.mockResolvedValue(emptyPage);
  const recover = vi.spyOn(custody, 'recover');
  const remove = vi.spyOn(custody, 'remove');
  const ordering: string[] = [];
  let boss: PgBoss;
  let ready = Promise.withResolvers<void>();
  let running: Promise<typeof import('../../src/worker.ts')> | undefined;
  let workerContent: ReturnType<typeof projections.connectProjectionDb>;
  let scan: (occurrence: Date) => Promise<void>;
  const previousExitCode = process.exitCode;
  const previousArguments = process.argv;
  const signalListeners = new Map([
    ['SIGINT' as const, process.listeners('SIGINT')],
    ['SIGTERM' as const, process.listeners('SIGTERM')],
  ]);

  /** Identify the read-only connection and record the order in which connections close. */
  function connect(...args: Parameters<typeof projections.connectProjectionDb>)
  {
    const [url] = args;
    const connected = projections.connectProjectionDb(...args);
    if (url === readerUrl.href) {
      workerContent = connected;
    }
    /** Record whether content or job storage closes first. */
    async function close()
    {
      ordering.push(url === readerUrl.href ? WorkerSignal.ContentClose : WorkerSignal.JobsClose);
      await connected.close();
    }
    return { ...connected, close };
  }
  /** Return the clock time used to select work for this nightly run. */
  function selectionTime()
  {
    return new Date(clock.now());
  }
  /** Enable the test key directory for a scan and restore the previous setting afterwards. */
  async function timedScan(...args: Parameters<typeof scanNightlyMemory>)
  {
    const savedDirectory = process.env['MEMORY_KEY_DIRECTORY'];
    process.env['MEMORY_KEY_DIRECTORY'] = '/synthetic-memory';
    try {
      await scanNightlyMemory(args[0], args[1], args[2], args[3], selectionTime);
    } finally {
      if (savedDirectory === undefined) {
        delete process.env['MEMORY_KEY_DIRECTORY'];
      } else {
        process.env['MEMORY_KEY_DIRECTORY'] = savedDirectory;
      }
    }
  }
  /** Use the test clock with the real queue, callback and recovery of failed triggers. */
  class Runtime extends handlers.HandlerRuntime
  {
    /** Start the real handlers unless this test needs jobs to wait in the queue. */
    override async work(concurrency = 1)
    {
      // Leave room for other fixtures on the shared test database. The pool test
      // separately holds a transaction for every production worker slot.
      if (!pauseHandlers) {
        await super.work(concurrency);
      }
    }
    /** Register the production callback before telling the test that startup has finished. */
    override async startNightly(callback: (occurrence: Date) => Promise<void>)
    {
      scan = callback;
      const options = { connectionString: storage.queue.options.connectionString!,
        clock, schedule: false };
      boss = new PgBoss(options);
      await boss.start();
      await handlers.scheduleNightly(boss, 'test', callback);
      ready.resolve();
    }
    /** Stop the runtime and record when it releases the job queue. */
    override async stop()
    {
      await boss?.stop();
      await super.stop();
      ordering.push(WorkerSignal.RuntimeStopped);
    }
  }
  /** Keep the simulated computer watcher alive until the real worker cancels it. */
  async function watch(
    ...args: Parameters<typeof import('@opencrane/computers-lifecycle/watch').watchComputers>
  )
  {
    const { signal } = args[4];
    await new Promise<void>(wait);
    /** Resolve even if the worker cancelled the watcher before registration. */
    function wait(resolve: () => void)
    {
      if (signal.aborted) {
        resolve();
      } else {
        signal.addEventListener('abort', resolve, { once: true });
      }
    }
    ordering.push(WorkerSignal.WatcherStopped);
  }
  /** Use the test keyring when the worker asks for stored connections. */
  function loadCustody()
  {
    return Promise.resolve(custody);
  }
  /** Supply a test issuer that cannot grant access to a real service. */
  function issuer()
  {
    const tokens = { jwks: { keys: [] } };
    return Promise.resolve(tokens);
  }
  const projectionExports = { ...projections, connectProjectionDb: connect };
  const handlerExports = { ...handlers, HandlerRuntime: Runtime };
  const modelExports = { ...models, connectionCustodyFromFile: loadCustody };
  /** Observe database connections while retaining all real projection functions. */
  function projectionModule()
  {
    return projectionExports;
  }
  /** Substitute the clock-aware runtime while keeping the real job handlers. */
  function handlerModule()
  {
    return handlerExports;
  }
  /** Provide the test connection store to startup. */
  function modelModule()
  {
    return modelExports;
  }
  /** Run the real memory scan with the controlled clock. */
  function nightlyModule()
  {
    return { scanNightlyMemory: timedScan };
  }
  /** Replace only the long-running watcher during worker startup. */
  async function lifecycleModule()
  {
    const original = await vi.importActual<typeof import('@opencrane/computers-lifecycle/watch')>(
      '@opencrane/computers-lifecycle/watch');
    return { ...original, watchComputers: watch };
  }
  /** Keep authentication checks and substitute the test token issuer. */
  async function authModule()
  {
    const original = await vi.importActual<typeof import('@opencrane/auth-tokens')>('@opencrane/auth-tokens');
    return { ...original, tokenIssuer: issuer };
  }
  vi.doMock('@opencrane/projections-database/postgres', projectionModule);
  vi.doMock('@opencrane/handlers-queue', handlerModule);
  vi.doMock('@opencrane/secrets/connection-custody-file', modelModule);
  vi.doMock('../../src/nightly-memory.ts', nightlyModule);
  vi.doMock('@opencrane/computers-lifecycle/watch', lifecycleModule);
  vi.doMock('@opencrane/auth-tokens', authModule);
  for (const [name, value] of Object.entries(nats.env('dispatcher'))) {
    vi.stubEnv(name, value);
  }
  for (const [name, value] of Object.entries(nats.env())) {
    vi.stubEnv(`COMMAND_${name}`, value);
  }
  const settings = { DATABASE_URL: storage.queue.options.connectionString!,
    CONTENT_DATABASE_URL: readerUrl.href, SILO_ID: 'test', OPENFGA_API_URL: 'http://unused',
    OPENFGA_STORE_ID: '01ARZ3NDEKTSV4RRFFQ69G5FAV', OPENFGA_MODEL_ID: '01ARZ3NDEKTSV4RRFFQ69G5FAV',
    KUBECONFIG: '/unused', KUBE_NAMESPACE: 'test', TOKEN_SIGNING_KEY_FILE: '/unused',
    TOKEN_ISSUER: 'https://test.example', CONNECTION_CUSTODY_FILE: '/synthetic',
    PERSONAL_KEY_DIRECTORY: '', MEMORY_KEY_DIRECTORY: '', BUDGET_SETTLEMENT_URL: '',
    GATEWAY_MAINTENANCE_URL: '',
    MCP_KUBE_NAMESPACE: '' };
  for (const [name, value] of Object.entries(settings)) {
    vi.stubEnv(name, value);
  }
  process.argv = [process.execPath, 'worker.ts', 'dispatcher'];
  await dispatcher.provisionDispatcher(nats.connection);
  /** Wait for readiness or an earlier exit from the worker entry point. */
  async function start()
  {
    vi.resetModules();
    ready = Promise.withResolvers<void>();
    running = import('../../src/worker.ts');
    await Promise.race([ready.promise, running]);
  }
  /** Signal only listeners registered by this worker and wait for its exit. */
  async function stop()
  {
    if (!running) {
      return;
    }
    const previous = signalListeners.get('SIGTERM')!;
    for (const listener of process.listeners('SIGTERM')) {
      if (!previous.includes(listener)) {
        listener('SIGTERM');
      }
    }
    await running;
    running = undefined;
    for (const [signal, previous] of signalListeners) {
      for (const listener of process.listeners(signal)) {
        if (!previous.includes(listener)) {
          process.removeListener(signal, listener);
        }
      }
    }
  }
  /** Restore the process and remove the temporary role and databases after each test. */
  async function close()
  {
    await stop();
    vi.doUnmock('@opencrane/projections-database/postgres');
    vi.doUnmock('@opencrane/handlers-queue');
    vi.doUnmock('@opencrane/secrets/connection-custody-file');
    vi.doUnmock('../../src/nightly-memory.ts');
    vi.doUnmock('@opencrane/computers-lifecycle/watch');
    vi.doUnmock('@opencrane/auth-tokens');
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    process.argv = previousArguments;
    process.exitCode = previousExitCode;
    await reader.close();
    await content.db.query(`DROP OWNED BY ${role}`);
    await content.close();
    await storage.queue.query(`DROP ROLE ${role}`);
    await storage.close();
    await nats.close();
  }
  onTestFinished(close);
  /** Grant the content reader access to the tables created by the test. */
  async function grantReads()
  {
    await content.db.query(`GRANT SELECT ON ALL TABLES IN SCHEMA public TO ${role}`);
  }
  /** End the worker’s PostgreSQL session and wait for the process to react. */
  async function loseContent()
  {
    const identity = await workerContent.db.query<{ pid: number }>('SELECT pg_backend_pid() AS pid');
    await content.db.query('SELECT pg_terminate_backend($1)', [identity.rows[0]!.pid]);
    await running;
  }
  return { storage, content, reader, nats, logger, clock, custody, candidates, recover, remove,
    ordering, start, stop, grantReads,
    /** Allow the next worker to process queued jobs. */
    resumeHandlers()
    {
      pauseHandlers = false;
    },
    /** Run the callback registered by the production worker. */
    scan(occurrence: Date)
    {
      return scan(occurrence);
    },
    /** Return the queue used to schedule the next scan. */
    boss()
    {
      return boss;
    },
    loseContent };
}
