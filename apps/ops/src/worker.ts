/** @file Start one Ops worker and drain its active jobs before disconnecting from storage. */
import { settlementHandler } from '@opencrane/budgets-writer/settlement-handler';
import { scanConnections } from '@opencrane/tools-accounts-maintenance/scan';
import { connectionCleanupHandler } from '@opencrane/tools-accounts-maintenance/cleanup';
import { budgets } from '@opencrane/budgets-accounting';
import { modelGrantHandler } from '@opencrane/models-access/grants';
import { providerDefaultHandler } from '@opencrane/models-providers-changes/bindings';
import { initialiseBudgetProjection } from '@opencrane/budgets-accounting/rebuild';
import { budgetStopHandler } from '@opencrane/budgets-stopped-turns';
import { ownershipSeedHandler } from '@opencrane/people-ownership/state';
import { ownershipConfirmationHandler } from '@opencrane/people-ownership/confirmation';
import {
  welcomeCompletionHandler,
} from '@opencrane/agents-personal-onboarding-completion/welcome-completion';
import { renameSync, writeFileSync } from 'node:fs';
import { rm, writeFile } from 'node:fs/promises';
import { connectNats } from '@opencrane/event-store-nats-connection';
import { connectEventStore, createEventStore } from '@opencrane/event-store/jetstream';
import { conversationKeys } from '@opencrane/projections-conversations-key-custody';
import { memoryProjectionDatabaseUrl } from '@opencrane/projections-memory-maintenance/database';
import { memoryKeys } from '@opencrane/projections-memory-key-custody';
import { connectProjectionDb } from '@opencrane/projections-database/postgres';
import { HandlerRuntime } from '@opencrane/handlers-queue';
import { dispatch } from '@opencrane/handlers-dispatcher';
import { memberAuthorisation } from '@opencrane/authz/members';
import { tokenIssuer, type IssuedToken } from '@opencrane/auth-tokens';
import { createLogger } from '@opencrane/observability';
import { serviceLogCause } from '@opencrane/observability-sanitisation';
import { scanNightlyMemory } from './nightly-memory.ts';
import { memoryPrepareHandler } from '@opencrane/memory-preparation/handler';
import { openConnectionMaintenance } from './worker/connection-maintenance.ts';
import { SandboxClient } from './worker/sandbox.ts';
import { lifecycleHandlers } from '@opencrane/computers-lifecycle';
import { watchComputers } from '@opencrane/computers-lifecycle/watch';
import { personalKeyHandler } from '@opencrane/secrets-onboarding/personal';
import { departureCleanupHandler } from './departure-cleanup.ts';
import { memoryCleanupHandler } from '@opencrane/memory-cleanup/memory-cleanup';
import { recoverMemoryCleanup } from '@opencrane/memory-cleanup/cleanup-recovery';
import {
  recoverWelcomeCompletion,
} from '@opencrane/agents-personal-onboarding-completion/welcome-recovery';
import { McpKubernetes } from '@opencrane/isolation-workloads-kubernetes/mcp';
import { prepareGatewayConfigurationHandler } from '@opencrane/tools-gateway-configuration/prepare';
import { stopMcpInstanceHandler } from '@opencrane/tools-instances/stop';
import { dispatcherHandlerNames } from '@opencrane/handlers-selection/dispatcher';
import { connectDispatcherDb } from './dispatcher/dispatcher-database.ts';
import { hostedImageCheckHandler, recoverHostedImageChecks }
  from '@opencrane/tools-hosted-registration/image-check';
import { trustedHostedImageInputs } from './dispatcher/hosted-image-inputs.ts';
import { runAndWriteHostedImageCheck } from '../../../infra/clamav/image-worker.mjs';
import { runRoutineScheduler } from './routines/dispatch/routine-production.ts';
import { workerMode, WorkerMode } from './worker/modes.ts';
import { kubectl } from './worker/mcp-kubectl.ts';
import { workerProjection } from './projector/selection.ts';
import type { ProjectionSelection } from './projector/selection.types.ts';
import type { ProjectionStartup } from './projector/startup.types.ts';
import { runProjectionWorker } from './projector/startup.ts';
import type { Handler } from '@opencrane/handlers/queue.types';
import type { JetStreamRecoveryStatus } from '@opencrane/handlers-recovery/types';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import type { HandlerName } from '@opencrane/events/handlers';

function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Missing ${name}`);
  return value;
}
const mode = workerMode(process.argv[2]);
const logger = createLogger(`worker-${mode}`);
const stop = new AbortController();
const readinessFile = process.env['DEV_DISPATCHER_READY_FILE'];
const recoveryFile = process.env['DEV_JETSTREAM_RECOVERY_FILE'];
const jetStreamRecovery = new Map<JetStreamRecoveryStatus['operation'], string>();
/** Replace the local JetStream status file and report a write failure through the service logger. */
function reportRecovery(status: JetStreamRecoveryStatus)
{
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
    const fields = { err: serviceLogCause.parse(error) };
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
const memoryDatabaseUrl = mode === WorkerMode.Memory
  ? memoryProjectionDatabaseUrl(databaseUrl) : undefined;
const db = mode === WorkerMode.Dispatcher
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

/** Stop dispatch after a watcher failure and leave the original promise for shutdown to drain. */
async function observeWatcher(work: Promise<void>)
{
  try
  {
    await work;
  }
  catch (error)
  {
    const fields = { err: serviceLogCause.parse(error) };
    logger.error(fields, 'Computer watcher failed');
    process.exitCode = 1;
    stop.abort();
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
  if (mode === WorkerMode.Dispatcher) {
    content = connectProjectionDb(contentDatabaseUrl(), contentFailed);
    try {
      await content.db.query('SELECT 1');
    } catch {
      throw new Error('CONTENT_DATABASE_URL unavailable');
    }
  }
  connection = await connectNats();
  const store = await createEventStore(connection);
  if (mode === WorkerMode.Routines) {
    const setting = process.env['ROUTINE_EXECUTION_ENABLED'];
    if (setting !== undefined && setting !== 'true' && setting !== 'false') {
      throw new Error('ROUTINE_EXECUTION_ENABLED must be true or false');
    }
    if (setting === 'true') {
      required('SILO_ID');
    }
    await runRoutineScheduler({ enabled: setting === 'true' });
  }
  if (mode === WorkerMode.Dispatcher) {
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
      const mcpKube = new McpKubernetes(mcpNamespace, kubectl);
      available.push(stopMcpInstanceHandler(commands.store, silo, mcpKube));
    }
    const personalDirectory = process.env['PERSONAL_KEY_DIRECTORY']?.trim();
    if (personalDirectory) {
      const keys = conversationKeys(personalDirectory);
      available.push(personalKeyHandler(commands.store, keys));
    }
    const custodyFile = process.env['CONNECTION_CUSTODY_FILE']?.trim();
    const maintenance = custodyFile ? await openConnectionMaintenance(custodyFile) : undefined;
    const connectionCleanupAvailable = maintenance !== undefined;
    if (maintenance)
    {
      const cleanup = connectionCleanupHandler(commands.store, content!.db, maintenance.cleanup, silo);
      available.push(cleanup);
    }
    else if (custodyFile)
    {
      logger.warn('Connection cleanup disabled: custody file is missing');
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
    const budgetUrl = process.env['BUDGET_SETTLEMENT_URL']?.trim();
    if (budgetUrl)
      available.push(settlementHandler(budgetUrl));
    const maintenanceUrl = process.env['GATEWAY_MAINTENANCE_URL']?.trim();
    if (maintenanceUrl)
      available.push(memoryPrepareHandler(maintenanceUrl));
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
    /** Recover unfinished jobs and start dispatch before marking the worker ready. */
    async function startWorkers()
    {
      if (maintenance)
      {
        /** Stop dispatch when the scan fails without printing private response data. */
        function scanFailed()
        {
          logger.error('Connection custody scan failed');
          process.exitCode = 1;
          stop.abort();
        }
        // Let dispatch start even while custody is slow. Shutdown waits for the current page.
        const options = { silo, signal: stop.signal, logger };
        const scanning = scanConnections(commandStore, content!.db, maintenance.scan, options);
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
      /** Give this Computer its short-lived token and the public key used to verify it. */
      function deliverCredentials(id: string, token: IssuedToken)
      {
        return kube.credentials(id, token, tokens.jwks.keys[0]);
      }
      const watchOptions = { silo, idleMs, signal: stop.signal, reportRecovery };
      watcher = watchComputers(commandStore, kube, tokens, deliverCredentials, watchOptions);
      void observeWatcher(watcher);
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
    const memoryDirectory = mode === WorkerMode.Memory
      ? process.env['MEMORY_KEY_DIRECTORY']?.trim() : undefined;
    const selection: ProjectionSelection = { mode, budgets, logger, memoryDirectory };
    const projection = workerProjection(selection);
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
    const fields = { err: serviceLogCause.parse(error) };
    logger.error(fields, 'Worker failed; inspect service health before restarting');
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
