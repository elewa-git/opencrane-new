import { scanConnections, connectionCleanupHandler } from '@opencrane/tools';
import { budgets, settlementHandler, modelGrantHandler,
  providerDefaultHandler, initialiseBudgetProjection, budgetStopHandler } from '@opencrane/models';
import { ownershipSeedHandler, ownershipConfirmationHandler } from '@opencrane/people';
import {
  welcomeCompletionHandler,
} from '@opencrane/agents-personal-onboarding/welcome/welcome-completion';
import { connectionCustodyFromFile } from '@opencrane/secrets';
import { setTimeout as delay } from 'node:timers/promises';
import { renameSync, writeFileSync } from 'node:fs';
import { rm, writeFile } from 'node:fs/promises';
import { connectNats } from '@opencrane/event-store/nats-connection';
import { connectEventStore, createEventStore } from '@opencrane/event-store/jetstream';
import { connectProjectionDb } from '@opencrane/projections/postgres';
import { ProjectionRunner, type EventSource, type Projection } from '@opencrane/projections/runner';
import type { Db } from '@opencrane/projections/db';
import { auditTrail, groups, providers, members,
  mcpCatalogue, connectionProfiles, addonRequests, personalToolPermissions, computers,
  modelAccess, egressPolicy, delegations, routines,
  conversations, childRequests, files, personalSettings, conversationKeys, memoryKeys,
  memoryProjection, memoryProjectionDatabaseUrl, initialiseMemoryProjectionSchema,
} from '@opencrane/projections';
import { HandlerRuntime } from '@opencrane/handlers/queue';
import { dispatch } from '@opencrane/handlers/dispatcher';
import { memberAuthorisation } from '@opencrane/authz';
import { tokenIssuer } from '@opencrane/auth';
import { createLogger } from '@opencrane/observability';
import { scanNightlyMemory } from './nightly-memory.ts';
import { memoryPrepareHandler } from '@opencrane/handlers';
import { SandboxClient } from '@opencrane/isolation';
import { lifecycleHandlers, watchComputers } from '@opencrane/computers';
import { personalKeyHandler } from '@opencrane/secrets/personal';
import { departureCleanupHandler } from './departure-cleanup.ts';
import { memoryCleanupHandler, recoverMemoryCleanup } from '@opencrane/memory-changes/cleanup';
import {
  recoverWelcomeCompletion,
} from '@opencrane/agents-personal-onboarding/welcome/welcome-recovery';
import { McpKubernetes } from '@opencrane/isolation';
import { prepareGatewayConfigurationHandler, stopMcpInstanceHandler } from '@opencrane/tools';
import { dispatcherHandlerNames } from '@opencrane/handlers/dispatcher/handlers';
import { connectDispatcherDb } from './dispatcher/dispatcher-database.ts';
import { hostedImageCheckHandler, recoverHostedImageChecks }
  from '@opencrane/tools-catalogue/hosted-image-check';
import { trustedHostedImageInputs } from './hosted-image-inputs.ts';
import { runAndWriteHostedImageCheck } from '../../../infra/clamav/image-worker.mjs';
import { runRoutineScheduler } from './routine-production.ts';
import type { ProjectionStartup } from './projector/startup.types.ts';
import { createLiveProjectionRunner } from './projector/projection-reader.ts';
import type { Handler } from '@opencrane/handlers/registration';
import type { JetStreamRecoveryStatus } from '@opencrane/handlers-recovery/types';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import type { HandlerName } from '@opencrane/events/handlers';

function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Missing ${name}`);
  return value;
}
const mode = process.argv[2];
const modes = ['members', 'mcp-catalogue', 'computers', 'dispatcher', 'budgets',
  'conversations', 'audit', 'files', 'memory', 'delegations', 'routines'];
if (!modes.includes(mode ?? '')) {
  throw new Error(
    `Expected one of: ${modes.join(', ')}`,
  );
}
const logger = createLogger(`worker-${mode}`);
function workerProjection() {
  if (mode === 'memory') {
    const directory = process.env['MEMORY_KEY_DIRECTORY']?.trim();
    if (!directory) {
      logger.warn('Memory reads unavailable: MEMORY_KEY_DIRECTORY is not configured');
      return undefined;
    }
    const keys = memoryKeys(directory);
    const custody = { decrypt: keys.decrypt };
    return memoryProjection(custody);
  }
  const projections: Record<string, Projection> = {
    files, audit: auditTrail, conversations, members, budgets, delegations, routines,
    computers, 'mcp-catalogue': mcpCatalogue,
  };
  if (!mode) {
    return undefined;
  }
  return projections[mode];
}
const stop = new AbortController();
const readinessFile = process.env['DEV_DISPATCHER_READY_FILE'];
const recoveryFile = process.env['DEV_JETSTREAM_RECOVERY_FILE'];
const jetStreamRecovery = new Map<JetStreamRecoveryStatus['operation'], string>();
function reportRecovery(status: JetStreamRecoveryStatus) {
  if (!recoveryFile) {
    return;
  }
  const { operation, phase, attempts } = status;
  const label = operation.toLowerCase();
  jetStreamRecovery.set(operation, `${label}: ${phase} (retries: ${attempts})`);
  const lines = [...jetStreamRecovery.values()];
  const temporary = `${recoveryFile}.tmp`;
  try {
    // Replace the complete status in one step while the stack may be reading it.
    const content = lines.join('\n') + '\n';
    const writeOptions = { mode: 0o600 };
    writeFileSync(temporary, content, writeOptions);
    renameSync(temporary, recoveryFile);
  } catch (error) {
    const fields = { err: error };
    logger.error(fields, 'Worker JetStream recovery status could not be saved');
  }
}
let readinessRemoval: Promise<void> | undefined;
function withdrawReadiness() {
  if (readinessFile && !readinessRemoval) {
    readinessRemoval = rm(readinessFile, { force: true }).catch(readinessRemovalFailed);
  }
}
function readinessRemovalFailed() {
  logger.error('Worker readiness marker could not be removed');
  process.exitCode = 1;
}
stop.signal.addEventListener('abort', withdrawReadiness, { once: true });
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => stop.abort());
const databaseUrl = required('DATABASE_URL');
const memoryDatabaseUrl = mode === 'memory' ? memoryProjectionDatabaseUrl(databaseUrl) : undefined;
const db = mode === 'dispatcher'
  ? connectDispatcherDb(databaseUrl, workerDatabaseFailed, process.env)
  : connectProjectionDb(memoryDatabaseUrl ?? databaseUrl, workerDatabaseFailed);
function workerDatabaseFailed(error: Error) {
  logger.error({ err: error }, 'Worker database connection failed');
  process.exitCode = 1;
  stop.abort();
}
let connection: Awaited<ReturnType<typeof connectNats>> | undefined;
let content: ReturnType<typeof connectProjectionDb> | undefined;
let memoryContent: ReturnType<typeof connectProjectionDb> | undefined;
let runtime: HandlerRuntime | undefined;
let commands: Awaited<ReturnType<typeof connectEventStore>> | undefined;
let watcher: Promise<void> | undefined;
let connectionScan: Promise<void> | undefined;
/** Initialise this worker's tables and poll for new events until shutdown or drain failure. */
async function runProjectionWorker(
  projection: Projection, store: EventSource, startup: ProjectionStartup,
) {
  const { mode, logger, database, signal, prepareMemorySchema, prepareBudgets } = startup;
  const run = createLiveProjectionRunner(database, store, logger, signal);
  // Hold the database lock while creating shared tables. Other workers may start together.
  async function initialiseProjection(locked: Db) {
    if (prepareMemorySchema) {
      await initialiseMemoryProjectionSchema(locked);
    }
    const lockedRunner = new ProjectionRunner(locked, store, logger);
    await lockedRunner.initialise(projection);
  }
  await database.lock!('initialise', initialiseProjection);
  async function initialiseGroups(locked: Db) {
    const groupRunner = new ProjectionRunner(locked, store, logger);
    await groupRunner.initialise(personalSettings);
    await groupRunner.initialise(groups);
    await groupRunner.initialise(providers);
    await groupRunner.initialise(modelAccess);
    await groupRunner.initialise(egressPolicy);
  }
  if (mode === 'members') {
    await database.lock!('initialise', initialiseGroups);
  }
  async function initialiseConnectionProfiles(locked: Db) {
    const profileRunner = new ProjectionRunner(locked, store, logger);
    await profileRunner.initialise(connectionProfiles);
    await profileRunner.initialise(addonRequests);
    await profileRunner.initialise(personalToolPermissions);
  }
  if (mode === 'mcp-catalogue') {
    await database.lock!('initialise', initialiseConnectionProfiles);
  }
  if (mode === 'conversations') {
    // Build this table with the writer account; the server can only read projections.
    async function initialiseChildRequests(locked: Db) {
      const childRunner = new ProjectionRunner(locked, store, logger);
      await childRunner.initialise(childRequests);
    }
    await database.lock!('initialise', initialiseChildRequests);
  }
  if (mode === 'budgets') {
    await prepareBudgets(database, store, logger);
  }
  while (!signal.aborted) {
    await run(projection);
    if (mode === 'mcp-catalogue') {
      await run(connectionProfiles);
      await run(addonRequests);
      await run(personalToolPermissions);
    }
    if (mode === 'conversations') {
      await run(childRequests);
    }
    if (mode === 'members') {
      await run(personalSettings);
      await run(groups);
      await run(providers);
      await run(modelAccess);
      await run(egressPolicy);
    }
    await delay(100, undefined, { signal });
  }
}
function contentDatabaseUrl() {
  const value = required('CONTENT_DATABASE_URL');
  try {
    const url = new URL(value);
    if (!['postgres:', 'postgresql:'].includes(url.protocol) ||
        !url.hostname || url.pathname.length < 2) {
      throw new Error('Invalid database address');
    }
    return value;
  } catch {
    // Keep credentials out of the startup log, including URL parser errors.
    throw new Error('Invalid CONTENT_DATABASE_URL');
  }
}
function contentFailed() {
  logger.error('Worker content database connection failed');
  process.exitCode = 1;
  stop.abort();
}
try {
  if (mode === 'dispatcher') {
    content = connectProjectionDb(contentDatabaseUrl(), contentFailed);
    try {
      await content.db.query('SELECT 1');
    } catch {
      throw new Error('CONTENT_DATABASE_URL unavailable');
    }
  }
  connection = await connectNats();
  const store = await createEventStore(connection);
  if (mode === 'routines') {
    const setting = process.env['ROUTINE_EXECUTION_ENABLED'];
    if (setting !== undefined && setting !== 'true' && setting !== 'false') {
      throw new Error('ROUTINE_EXECUTION_ENABLED must be true or false');
    }
    if (setting === 'true') {
      required('SILO_ID');
    }
    await runRoutineScheduler({ enabled: setting === 'true' });
  }
  if (mode === 'dispatcher') {
    const silo = required('SILO_ID');
    const commandEnv = Object.fromEntries(Object.entries(process.env)
      .filter(([name]) => name.startsWith('COMMAND_')).map(([name, value]) => [name.slice(8), value]));
    commands = await connectEventStore(commandEnv);
    const binding = { silo, apiUrl: required('OPENFGA_API_URL'),
      storeId: required('OPENFGA_STORE_ID'), authorizationModelId: required('OPENFGA_MODEL_ID') };
    const authorisation = memberAuthorisation(binding, commands.store);
    const kube = new SandboxClient(required('KUBECONFIG'), required('KUBE_NAMESPACE'),
      process.env['COMPUTER_POOL'] ?? 'computer', process.env['COMPUTER_STORAGE'] ?? '10Gi');
    const tokens = await tokenIssuer({ privateKeyPath: required('TOKEN_SIGNING_KEY_FILE'),
      issuer: required('TOKEN_ISSUER') });
    /** Check the saved image request against this silo before starting a hosted tool check. */
    async function readHostedInputs(event: EventEnvelope)
    {
      return trustedHostedImageInputs(commands!.store, silo, event);
    }
    const available = [prepareGatewayConfigurationHandler(commands.store, silo, content!.db),
      hostedImageCheckHandler(commands.store, silo, runAndWriteHostedImageCheck,
        readHostedInputs),
      authorisation.handler, ownershipSeedHandler(commands.store),
      ownershipConfirmationHandler(commands.store), budgetStopHandler(commands.store, content!.db),
      providerDefaultHandler(commands.store, binding), modelGrantHandler(commands.store),
      ...lifecycleHandlers(commands.store), departureCleanupHandler(commands.store, authorisation),
      welcomeCompletionHandler(commands.store)];
    const mcpNamespace = process.env['MCP_KUBE_NAMESPACE']?.trim();
    if (mcpNamespace) {
      const mcpKube = new McpKubernetes(mcpNamespace);
      available.push(stopMcpInstanceHandler(commands.store, silo, mcpKube));
    }
    const personalDirectory = process.env['PERSONAL_KEY_DIRECTORY']?.trim();
    if (personalDirectory) {
      const keys = conversationKeys(personalDirectory);
      available.push(personalKeyHandler(commands.store, keys));
    }
    const custodyFile = process.env['CONNECTION_CUSTODY_FILE']?.trim();
    let custody: Awaited<ReturnType<typeof connectionCustodyFromFile>>;
    let connectionCleanupAvailable = false;
    if (custodyFile) {
      custody = await connectionCustodyFromFile(custodyFile);
      if (custody) {
        const cleanup = connectionCleanupHandler(commands.store, content!.db, custody, silo);
        available.push(cleanup);
        connectionCleanupAvailable = true;
      } else {
        logger.warn('Connection cleanup disabled: custody file is missing');
      }
    }
    const memoryDirectory = process.env['MEMORY_KEY_DIRECTORY']?.trim();
    const memoryContentUrl = memoryDirectory
      ? memoryProjectionDatabaseUrl(contentDatabaseUrl()) : undefined;
    if (memoryContentUrl) {
      memoryContent = connectProjectionDb(memoryContentUrl, workerDatabaseFailed);
    }
    const memoryReadTables = memoryContent?.db ?? content!.db;
    if (memoryDirectory) {
      const cleanup = memoryCleanupHandler(commands.store, memoryKeys(memoryDirectory), memoryReadTables);
      available.push(cleanup);
    }
    const decisionUrl = process.env['MODEL_DECISION_URL'];
    if (decisionUrl) {
      available.push(settlementHandler(decisionUrl));
      available.push(memoryPrepareHandler(decisionUrl));
    }
    const names = dispatcherHandlerNames(process.env, connectionCleanupAvailable);
    function findHandler(name: HandlerName): Handler {
      function matches(handler: Handler) {
        return handler.name === name;
      }
      const handler = available.find(matches);
      if (!handler) {
        throw new Error(`Dispatcher handler missing: ${name}`);
      }
      return handler;
    }
    const handlers = names.map(findHandler);
    runtime = new HandlerRuntime({ db: db.db, logger, silo, handlers });
    await runtime.start();
    const idleMs = Number(process.env['COMPUTER_IDLE_MS'] ?? 900_000);
    if (!Number.isSafeInteger(idleMs) || idleMs < 1) throw new Error('COMPUTER_IDLE_MS must be positive');
    const dispatcherRuntime = runtime;
    const commandStore = commands.store;
    async function startWorkers() {
      if (custody) {
        function scanFailed() {
          logger.error('Connection custody scan failed');
          process.exitCode = 1;
          stop.abort();
        }
        // Let dispatch start even while custody is slow. Shutdown waits for the current page.
        const scanning = scanConnections(commandStore, content!.db, custody, logger,
          silo, stop.signal);
        connectionScan = scanning.catch(scanFailed);
      }
      if (memoryDirectory) {
        const saved = await db.db.query<{ sequence: string }>(
          'SELECT sequence FROM handler_dispatcher WHERE id=1',
        );
        const checkpoint = Number(saved.rows[0]?.sequence);
        if (!Number.isSafeInteger(checkpoint) || checkpoint < 0) {
          throw new Error('Dispatcher checkpoint is invalid for cleanup recovery');
        }
        await recoverMemoryCleanup(dispatcherRuntime, store, checkpoint);
      }
      await recoverWelcomeCompletion(dispatcherRuntime, store);
      await recoverHostedImageChecks(dispatcherRuntime, store, commandStore);
      await dispatcherRuntime.work();
      async function scanNightly(occurrence: Date) {
        await scanNightlyMemory(memoryReadTables, commandStore, silo, occurrence);
      }
      await dispatcherRuntime.startNightly(scanNightly);
      function deliverCredentials(id: string, token: import('@opencrane/auth').IssuedToken) {
        return kube.credentials(id, token, tokens.jwks.keys[0]);
      }
      const watchOptions = { silo, idleMs, signal: stop.signal, reportRecovery };
      watcher = watchComputers(commandStore, kube, tokens, deliverCredentials, watchOptions);
      function watcherFailed(error: unknown) {
        logger.error({ err: error }, 'Computer watcher failed');
        process.exitCode = 1;
        stop.abort();
      }
      void watcher.catch(watcherFailed);
      if (readinessFile) {
        // Mark readiness only after the dispatcher opens its event consumer.
        stop.signal.throwIfAborted();
        const fileOptions = { mode: 0o600 };
        await writeFile(readinessFile, String(process.pid), fileOptions);
        if (stop.signal.aborted) {
          await rm(readinessFile, { force: true });
        }
      }
    }
    function dispatchFailed() {
      stop.abort();
    }
    const hooks = { ready: startWorkers, failed: dispatchFailed, reportRecovery };
    await dispatch(connection, runtime, stop.signal, hooks);
  } else {
    const projection = workerProjection();
    if (projection) {
      const startup: ProjectionStartup = {
        mode, database: db.db, logger, signal: stop.signal,
        prepareMemorySchema: Boolean(memoryDatabaseUrl), prepareBudgets: initialiseBudgetProjection,
      };
      await runProjectionWorker(projection, store, startup);
    }
  }
} catch (error) {
  if (!(stop.signal.aborted && error instanceof Error && error.name === 'AbortError')) {
    logger.error({ err: error }, 'Worker failed; inspect service health before restarting');
    process.exitCode = 1;
  }
} finally {
  stop.abort();
  await readinessRemoval;
  // Drain every background task before closing storage, even when another task failed.
  const tasks = await Promise.allSettled([runtime?.stop(), watcher, connectionScan]);
  for (const task of tasks) {
    if (task.status === 'rejected') {
      logger.error('Worker background task failed during shutdown');
      process.exitCode = 1;
      break;
    }
  }
  const closed = await Promise.allSettled([
    commands?.close(), connection?.close(), content?.close(), memoryContent?.close(), db.close(),
  ]);
  for (const result of closed) {
    if (result.status === 'rejected') {
      logger.error('Worker connection failed during shutdown');
      process.exitCode = 1;
    }
  }
}
