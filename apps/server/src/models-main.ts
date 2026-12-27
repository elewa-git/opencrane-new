/**
 * @file Run the current private services under one budget lease. The deployment supplies
 * Budget, Agent Gateway and Approver so Server need not import another application.
 */

import type { ChildProcess } from 'node:child_process';
import { mkdir, readFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';

import type { JSONWebKeySet } from 'jose';

import { sendProviderTest } from '@opencrane/agents-verification/agent';
import { tokenIssuer } from '@opencrane/auth/tokens';
import { verificationKeys } from '@opencrane/auth-workloads/public-keys';
import type { Binding } from '@opencrane/authz/client';
import { startRecordedChild } from '@opencrane/computers-lifecycle/child-start';
import { connectEventStore } from '@opencrane/event-store/jetstream';
import { isEventStoreUnavailable } from '@opencrane/event-store/nats-connection';
import { prepareNightlyMaintenance } from '@opencrane/memory-maintenance/maintenance-preparation';
import { decisionConversationReader } from '@opencrane/models/decision-conversation';
import { gatewayUsageWriter, ingestUsage } from '@opencrane/models/gateway';
import { managedProviderCallsEnabled } from '@opencrane/models/provider-turns';
import type { ChildStartRequest } from '@opencrane/models/decision-operations.types';
import type { BudgetActor } from '@opencrane/models/budget-actor';
import { startEgress } from '@opencrane/models/egress';
import type { RelayHost } from '@opencrane/models/egress-types';
import type { RunningGateway } from '@opencrane/models/gateway-types';
import { closeServices } from '@opencrane/models-lifecycle/shutdown';
import { createLogger } from '@opencrane/observability';
import { connectProjectionDb } from '@opencrane/projections/postgres';
import type { Db } from '@opencrane/projections/db';
import { connectionCustodyFromFile } from '@opencrane/secrets/connection-custody-file';
import { providerSecrets } from '@opencrane/secrets/provider-secrets';
import { oauthConfigurationFromFile } from '@opencrane/tools-accounts/configuration';
import { personalOAuthRefresh } from '@opencrane/tools-accounts/oauth/refresh';
import { GatewayDeliveryMode } from '@opencrane/tools-catalogue/gateway/types';
import { gatewayConfigurationWorker } from '@opencrane/tools-catalogue/gateway/worker';

import type {
  ApproverServices, BudgetLease, GatewayServices, PrivateListeners, RunBudget, StartListeners,
} from './models/launch/models-main.types.ts';
import { memoryModelRoute } from './models/launch/models-memory.ts';
import { modelGatewayRoute, personalPlanOptions } from './models/launch/models-route.ts';
import { readDeploymentQualification } from './qualification/reader.ts';
import { bindRoutineBudgetOwner } from './routines/delivery/routine-delivery-owner.ts';
import { routineLifecycle } from './routines/recovery/routine-lifecycle.ts';

const cancelledTimer = 'AbortError';
const shutdownFailure = 'models.shutdown';
const catalogueCheck = 'models.catalogue_watch';
const budgetCheck = 'models.budget_tick';
const databaseConnection = 'models.database';
const gatewayUpdate = 'models.gateway_configuration';
const startupModeTimeoutMs = 10_000;
const providerModeTimeoutMs = 2_000;
const routineLeaseTimeoutMs = 2_000;
const servicePollIntervalMs = 100;

/** Refuse to start when a required setting is missing. */
function required(name: string): string
{
  const value = process.env[name];
  if (!value)
    throw new Error(`Missing ${name}`);
  return value;
}
const stop = new AbortController();
const logger = createLogger('models');

/** Report unavailable catalogue checks while tool calls stay on hold. */
function watchFailed(error: Error)
{
  logger.error({ err: error, operation: catalogueCheck },
    'MCP catalogue watch unavailable; calls remain held');
}
// Exit before NATS exhausts its reconnect attempts, so the supervisor can reconnect cleanly.
const MAX_EVENT_STORE_OUTAGE_MS = 15_000;

/** Keep the first failed tick so a prolonged outage restarts the process. */
function trackEventStoreOutage(error: Error, unavailableSince: number | undefined,
  previousErrorName: string | undefined)
{
  if (!isEventStoreUnavailable(error))
    throw error;
  if (unavailableSince === undefined) {
    const errorName = error.name;
    logger.warn({ operation: budgetCheck, errorName }, 'Event store outage started');
    return { unavailableSince: Date.now(), errorName };
  }
  if (Date.now() - unavailableSince > MAX_EVENT_STORE_OUTAGE_MS)
    throw error;
  return { unavailableSince, errorName: previousErrorName };
}

/** Keep personal credential refreshes on a separate database pool. */
async function personalDispatchOptions(database: ReturnType<typeof connectProjectionDb>['db'],
  actor: BudgetActor, binding: Binding)
{
  const custodyFile = process.env['CONNECTION_CUSTODY_FILE'];
  const oauthFile = process.env['MCP_OAUTH_CONFIGURATION_FILE'];
  if (!custodyFile)
    return {};
  const custody = await connectionCustodyFromFile(custodyFile);
  if (!custody)
    return {};
  const credentialDispatch = { db: database, custody,
    loadConfiguration: oauthConfigurationFromFile(oauthFile) };
  const refreshOptions = { ...credentialDispatch, store: actor.store, binding };
  const preparePersonalOAuth = personalOAuthRefresh(refreshOptions);
  return { credentialDispatch: { ...credentialDispatch, preparePersonalOAuth } };
}

/** Stop the worker if a database connection fails. */
function databaseFailed(error: Error)
{
  logger.error({ err: error, operation: databaseConnection }, 'Database connection failed');
  stop.abort();
}

/** Open the two existing pools and the silo event store only when the service starts. */
async function openServices()
{
  /** Let the current worker close its listeners before releasing the lease. */
  function requestStop()
  {
    stop.abort();
  }

  for (const signal of ['SIGINT', 'SIGTERM'])
    process.once(signal, requestStop);
  const databaseAddress = required('DATABASE_URL');
  const db = connectProjectionDb(databaseAddress, databaseFailed);
  // Keep provider waits and private credential reads away from ordinary chat database reads.
  const personalDb = connectProjectionDb(databaseAddress, databaseFailed);
  const events = await connectEventStore();
  const silo = required('SILO_ID');
  const directory = required('MODEL_STATE_DIR');
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const publicKeyFile = required('MODEL_JWKS_FILE');
  const encodedKeys = await readFile(publicKeyFile, 'utf8');
  const jwks = verificationKeys.parse(JSON.parse(encodedKeys)) satisfies JSONWebKeySet;
  const memoryRoute = memoryModelRoute(process.env);
  const mcpRoutes: NonNullable<ReturnType<typeof memoryModelRoute>>[] = [];

  if (memoryRoute) {
    mcpRoutes.push(memoryRoute);
  }
  return { db, personalDb, events, silo, directory, jwks, memoryRoute, mcpRoutes };
}

/** Let a shutdown interrupt the poll timer without suppressing a failed write or a lost lease. */
async function waitForNextPoll(signal: AbortSignal): Promise<void>
{
  try
  {
    await delay(servicePollIntervalMs, undefined, { signal });
  }
  catch (failure)
  {
    if (!signal.aborted || !(failure instanceof Error) || failure.name !== cancelledTimer)
      throw failure;
  }
}

/** Run the gateway and recovery tasks only while this connection holds the silo lease. */
async function runAsLeader(
  lease: BudgetLease, resources: Awaited<ReturnType<typeof openServices>>, startListeners: StartListeners,
  relayHost: RelayHost, gatewayServices: GatewayServices,
)
{
  const { db, personalDb, events, silo, directory, jwks, memoryRoute, mcpRoutes } = resources;
  const { locked, actor } = lease;
  const issuer = required('TOKEN_ISSUER');
  const signingFile = process.env['TOKEN_SIGNING_KEY_FILE'];
  let memory: Awaited<ReturnType<typeof tokenIssuer>> | undefined;
  if (signingFile)
  {
    const issuerOptions = { privateKeyPath: signingFile, issuer };
    memory = await tokenIssuer(issuerOptions);
  }
  const conversationHistory = decisionConversationReader(events.store, db.db, silo);
  const identity = { jwks, issuer, conversationHistory, ...await personalPlanOptions(process.env),
    ...(memory ? { memory, egress: memory } : {}) };
  const binding = { silo, apiUrl: required('OPENFGA_API_URL'),
    storeId: required('OPENFGA_STORE_ID'),
    authorizationModelId: required('OPENFGA_MODEL_ID') };
  /** Read the recorded provider mode before choosing a gateway route. */
  async function readManagedMode(timeoutMs: number)
  {
    try {
      return await managedProviderCallsEnabled(events.store, silo, performance.now() + timeoutMs);
    } catch (cause) {
      throw new Error('Recorded provider mode is unavailable', { cause });
    }
  }
  const managedCalls = await readManagedMode(startupModeTimeoutMs);
  const providerSecretDirectory = process.env['PROVIDER_SECRETS_DIR'];
  const modelRoute = modelGatewayRoute(managedCalls, providerSecretDirectory,
    process.env['MODEL_KEY_FILE']);
  /** Stop a legacy process when the installation switches to managed providers. */
  async function requireCurrentMode()
  {
    if ('keyFile' in modelRoute && !managedCalls && await readManagedMode(providerModeTimeoutMs)) {
      throw new Error('Managed provider calls were switched on; restart required');
    }
  }
  let verification: ApproverServices['providers'];
  if (providerSecretDirectory) {
    verification = {
      secrets: providerSecrets(providerSecretDirectory),
      sendProviderTest,
      gatewayUrl: `http://127.0.0.1:${required('MODEL_GATEWAY_PORT')}`,
    };
  }
  const controlPort = Number(required('MODEL_GATEWAY_CONTROL_PORT'));
  const gatewayBinary = required('AGENTGATEWAY_BINARY');
  /** Check the original database session before using its writer lease. */
  async function requireDispatchLeader(deadline?: number)
  {
    if (stop.signal.aborted)
      throw new Error('Models process stopped');
    if (deadline === undefined) {
      await locked.query('SELECT 1');
    } else {
      await locked.query('SELECT 1', [], { deadline });
    }
  }
  const routineBudgetOwner = bindRoutineBudgetOwner(actor, events.store, silo,
    stop.signal, requireDispatchLeader);
  const routineOptions = { enabled: true };
  const routines = routineLifecycle(actor, requireRoutineBudgetLeader, routineOptions);
  /** Require the existing owner before recovering an unfinished routine. */
  async function requireRoutineBudgetLeader()
  {
    await routineBudgetOwner.requireCurrent(performance.now() + routineLeaseTimeoutMs);
  }
  // Reuse the leadership session so a personal credential cannot starve catalogue reads.
  const { startGateway, remoteCatalogueWatch } = gatewayServices;
  const watch = remoteCatalogueWatch(locked, events.store, silo, requireDispatchLeader);
  let configurationWorker: ReturnType<typeof gatewayConfigurationWorker> | undefined;
  /** Read the last configuration accepted by the running gateway. */
  function acknowledged()
  {
    return configurationWorker?.acknowledged() ?? null;
  }

  /** Confirm leadership before asking Computers to recover the saved child start. */
  async function childStart(value: ChildStartRequest)
  {
    await requireDispatchLeader();
    const options = { store: events.store, silo, db: db.db, binding };
    return startRecordedChild(options, actor, value);
  }

  /** Confirm leadership before preparing the saved nightly request. */
  async function maintenancePrepare(scopeId: string, nightId: string)
  {
    await requireDispatchLeader();
    /** Keep a background preparation separate from interactive member sessions. */
    function unavailableMemberId()
    {
      return Promise.resolve(undefined);
    }
    const options = { silo, store: events.store, db: db.db, binding,
      feed: { memberId: unavailableMemberId } };
    return prepareNightlyMaintenance(options, scopeId, nightId,
      undefined, { actor, secrets: verification?.secrets,
        managedCalls: await readManagedMode(providerModeTimeoutMs),
        qualification: readDeploymentQualification });
  }
  const credentialOptions = await personalDispatchOptions(personalDb.db, actor, binding);
  const dispatchOptions = { acknowledged, routes: mcpRoutes, requireLeader: requireDispatchLeader,
    requireCatalogue: watch.requireCurrent, childStart };
  Object.assign(dispatchOptions, credentialOptions);
  /** Report a refused network receipt without disclosing its destination. */
  function egressReceiptRefused()
  {
    logger.error('egress_receipt_refused');
  }
  const egress = await startEgress(events.store, silo, directory, egressReceiptRefused, relayHost);
  /** Interrupt outstanding network relays when the process stops. */
  function closeRelays()
  {
    egress.registry.closeAll('unavailable');
  }
  stop.signal.addEventListener('abort', closeRelays, { once: true });
  let decision: PrivateListeners | undefined;
  let gateway: RunningGateway | undefined;
  const usageFile = `${directory}/usage.jsonl`;
  const usageCursor = { offset: 0 };
  const usageWriter = gatewayUsageWriter(actor);
  let finalPollCompleted = false;

  /** Require the installed provider mode before advancing the Gateway file cursor. */
  async function readUsage(): Promise<void>
  {
    await requireCurrentMode();
    await ingestUsage(usageWriter, usageFile, usageCursor);
  }

  /** Stop the catalogue check before closing the sockets it uses. */
  function stopWatch()
  {
    watch.close();
    stop.signal.removeEventListener('abort', closeRelays);
  }

  /** Release the relay even if another part of startup failed. */
  function stopRelay()
  {
    return egress.close();
  }

  /** Finish publishing routes before stopping the gateway process. */
  function stopConfiguration()
  {
    return configurationWorker?.close();
  }

  /** Save reports flushed after the last poll, still under the original writer lease. */
  async function stopGateway(): Promise<void>
  {
    if (!gateway)
      return;
    await gateway.stop();
    if (!finalPollCompleted)
      return;
    await locked.query('SELECT 1');
    await ingestUsage(usageWriter, usageFile, usageCursor, true);
  }

  /** Close Approver and drain the installer while its event store is still available. */
  function stopListeners()
  {
    return decision?.close();
  }

  try
  {
    const decisionPort = Number(required('MODEL_DECISION_PORT'));
    const services = {
      actor, identity, binding, port: decisionPort, providers: verification,
      dispatchOptions, maintenancePrepare, egress: egress.registry,
    };
    decision = await startListeners(services, locked);
    /** Identify a failed gateway update without logging credentials. */
    function configurationFailed(error: Error)
    {
      const errorName = error.name;
      logger.error({ operation: gatewayUpdate, errorName });
    }

    /** Track configuration changes for this gateway process only. */
    function spawned(child: ChildProcess)
    {
      const options = { db: db.db, store: events.store, silo, child, settings: gatewayOptions,
        configFile: gatewayOptions.configFile,
        controlPort, mode: GatewayDeliveryMode.Live,
        requireLeader: requireDispatchLeader };
      configurationWorker = gatewayConfigurationWorker(options);
    }
    const gatewayOptions = {
      binary: gatewayBinary, configFile: `${directory}/gateway.json`,
      usageFile,
      ...modelRoute,
      port: Number(required('MODEL_GATEWAY_PORT')),
      readinessPort: Number(required('MODEL_READINESS_PORT')),
      dispatchUrl: decision.dispatchUrl,
      decisionUrl: decision.url, egressDecisionUrl: decision.url, issuer: required('TOKEN_ISSUER'),
      ...(process.env['MODEL_UPSTREAM'] ? { upstream: process.env['MODEL_UPSTREAM'] } : {}),
      mcpRoutes, ...(memoryRoute ? { memoryRoute } : {}), onChildSpawn: spawned,
    };
    gateway = await startGateway(gatewayOptions);
    let eventStoreUnavailableSince: number | undefined;
    let eventStoreUnavailableErrorName: string | undefined;
    while (!stop.signal.aborted) {
      const poll = await lease.poll.begin();
      watch.tick(watchFailed);
      configurationWorker!.tick(configurationFailed);
      if (!gateway.healthy())
        throw new Error('Gateway stopped');
      let budgetTickSucceeded = false;
      try {
        await poll(readUsage);
        if (!stop.signal.aborted)
          await routines.poll();
        budgetTickSucceeded = true;
      } catch (error) {
        if (!(error instanceof Error))
          throw error;
        const outage = trackEventStoreOutage(error, eventStoreUnavailableSince,
          eventStoreUnavailableErrorName);
        eventStoreUnavailableSince = outage.unavailableSince;
        eventStoreUnavailableErrorName = outage.errorName;
      }
      if (budgetTickSucceeded && eventStoreUnavailableSince !== undefined) {
        logger.info({ operation: budgetCheck, errorName: eventStoreUnavailableErrorName },
          'Event store outage ended');
        eventStoreUnavailableSince = undefined;
        eventStoreUnavailableErrorName = undefined;
      }
      await waitForNextPoll(stop.signal);
    }
    finalPollCompleted = true;
  } finally {
    // A failed session cannot admit new requests while the Gateway child drains.
    const workers = [stopWatch, stopRelay, stopConfiguration, stopGateway];
    const shutdown = lease.poll.lostLease()
      ? [stopListeners, ...workers]
      : [...workers, stopListeners];
    await closeServices(shutdown);
  }
}

/** Release the shared resources after the current leader and all its services have stopped. */
export async function runPrivateServices(
  startListeners: StartListeners, relayHost: RelayHost, gateway: GatewayServices,
  runBudget: RunBudget,
): Promise<void>
{
  const resources = await openServices();
  const { db, personalDb, events, silo } = resources;

  /** Finish shutting down the private services before Budget releases the lease. */
  async function serve(locked: Db, actor: BudgetActor, poll: BudgetLease['poll'])
  {
    const lease = { locked, actor, poll };
    await runAsLeader(lease, resources, startListeners, relayHost, gateway);
  }

  try
  {
    await runBudget(db.db, events.store, silo, serve);
  }
  catch (failure)
  {
    if (!stop.signal.aborted)
      throw failure;
    // A parser error can quote an entire usage record. Report only the cause's type.
    const errorName = failure instanceof Error ? failure.name : Error.name;
    logger.error({ operation: shutdownFailure, errorName }, 'Private service shutdown failed');
    process.exitCode = 1;
  }
  finally
  {
    await events.close();
    await Promise.all([db.close(), personalDb.close()]);
  }
}
