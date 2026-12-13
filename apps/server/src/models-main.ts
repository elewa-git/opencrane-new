import type { Binding } from '@opencrane/authz';
import { modelGatewayRoute } from './models-route.ts';
import { memoryModelRoute } from './models-memory.ts';
import { routineLifecycle } from './routine-lifecycle.ts';
import { bindRoutineBudgetOwner } from './routine-delivery-owner.ts';
import type { ChildProcess } from 'node:child_process';
import { remoteCatalogueWatch } from './integrations/remote-catalogue-watch.ts';
import { startRecordedChild } from './chat/child-start.ts';
import { prepareNightlyMaintenance } from './memory/maintenance-preparation.ts';
import { readDeploymentQualification } from '../../../scripts/private-memory-qualification/deployment.ts';
// The lease chooses which process runs this worker. Budget decisions still only
// append events to NATS.
import { readFile, mkdir } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { connectEventStore, isEventStoreUnavailable } from '@opencrane/event-store';
import { connectProjectionDb } from '@opencrane/projections';
import { createChatGptLinkFromFile, providerSecrets, BudgetActor, startDecision, startGateway, startEgress,
  ingestUsage, managedProviderCallsEnabled,
  gatewayConfigurationWorker, connectionCustodyFromFile, oauthConfigurationFromFile,
  decisionConversationReader, personalOAuthRefresh,
} from '@opencrane/models';
import { createLogger } from '@opencrane/observability';
import { z } from 'zod';
import type { JSONWebKeySet } from 'jose';
import { tokenIssuer } from '@opencrane/auth';

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing ${name}`);
  return value;
}
const stop = new AbortController();
const logger = createLogger('models');

function watchFailed(error: unknown) {
  logger.error({ err: error, operation: 'models.catalogue_watch' },
    'MCP catalogue watch unavailable; calls remain held');
}
// Exit before NATS exhausts its reconnect attempts, so the supervisor can reconnect cleanly.
const MAX_EVENT_STORE_OUTAGE_MS = 15_000;

function trackEventStoreOutage(error: unknown, unavailableSince: number | undefined,
  previousErrorName: string | undefined) {
  if (!isEventStoreUnavailable(error)) throw error;
  if (unavailableSince === undefined) {
    const errorName = error instanceof Error ? error.name : typeof error;
    logger.warn({ operation: 'models.budget_tick', errorName }, 'Event store outage started');
    return { unavailableSince: Date.now(), errorName };
  }
  if (Date.now() - unavailableSince > MAX_EVENT_STORE_OUTAGE_MS) throw error;
  return { unavailableSince, errorName: previousErrorName };
}
async function personalDispatchOptions(database: ReturnType<typeof connectProjectionDb>['db'],
  actor: BudgetActor, binding: Binding) {
  const custodyFile = process.env['CONNECTION_CUSTODY_FILE'];
  const oauthFile = process.env['MCP_OAUTH_CONFIGURATION_FILE'];
  if (!custodyFile) return {};
  const custody = await connectionCustodyFromFile(custodyFile);
  if (!custody) return {};
  const credentialDispatch = { db: database, custody,
    loadConfiguration: oauthConfigurationFromFile(oauthFile) };
  const refreshOptions = { ...credentialDispatch, store: actor.store, binding };
  const preparePersonalOAuth = personalOAuthRefresh(refreshOptions);
  return { credentialDispatch: { ...credentialDispatch, preparePersonalOAuth } };
}
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => stop.abort());
function databaseFailed(error: Error) {
  logger.error({ err: error, operation: 'models.database' }, 'Database connection failed');
  stop.abort();
}
const databaseAddress = required('DATABASE_URL');
const db = connectProjectionDb(databaseAddress, databaseFailed);
// Keep provider waits and private credential reads away from ordinary chat database reads.
const personalDb = connectProjectionDb(databaseAddress, databaseFailed);
const events = await connectEventStore();
const silo = required('SILO_ID');
const directory = required('MODEL_STATE_DIR');
await mkdir(directory, { recursive: true, mode: 0o700 });
const jwks = z.object({ keys: z.array(z.object({ kty: z.literal('EC'), kid: z.string(), crv: z.literal('P-256'),
  alg: z.literal('ES256').default('ES256'), use: z.literal('sig').default('sig'), x: z.string(), y: z.string() }).strict()).min(1) })
  .parse(JSON.parse(await readFile(required('MODEL_JWKS_FILE'), 'utf8'))) satisfies JSONWebKeySet;
const memoryRoute = memoryModelRoute(process.env);
const mcpRoutes: NonNullable<ReturnType<typeof memoryModelRoute>>[] = [];
/** Enable sign-in only when configured and require dedicated storage in packaged mode. */
async function personalPlanOptions() {
  const file = process.env['CHATGPT_LINK_CONFIG_FILE'];
  if (!file) return {};
  const directory = process.env['PACKAGE_PROVIDER_MODE'] === '1'
    ? '/var/lib/opencrane/chatgpt-secrets/keys' : undefined;
  return { chatGptLink: await createChatGptLinkFromFile(file, directory) };
}

if (memoryRoute) {
  mcpRoutes.push(memoryRoute);
}
try {
  await db.db.lock!(`budget-leader:${silo}`, async locked => {
    const actor = new BudgetActor(events.store, silo);
    await actor.start(2000, 20000, process.env['DEFAULT_PAYING_GROUP_ID'] ?? 'installation-default');
    const issuer = required('TOKEN_ISSUER');
    const signingFile = process.env['TOKEN_SIGNING_KEY_FILE'];
    let memory: Awaited<ReturnType<typeof tokenIssuer>> | undefined;
    if (signingFile) memory = await tokenIssuer({ privateKeyPath: signingFile, issuer });
    const conversationHistory = decisionConversationReader(events.store, db.db, silo);
    const identity = { jwks, issuer, conversationHistory, ...await personalPlanOptions(),
      ...(memory ? { memory, egress: memory } : {}) };
    const binding = { silo, apiUrl: required('OPENFGA_API_URL'),
      storeId: required('OPENFGA_STORE_ID'),
      authorizationModelId: required('OPENFGA_MODEL_ID') };
    async function readManagedMode(timeoutMs: number) {
      try {
        return await managedProviderCallsEnabled(events.store, silo, performance.now() + timeoutMs);
      } catch {
        throw new Error('Recorded provider mode is unavailable');
      }
    }
    const managedCalls = await readManagedMode(10_000);
    const providerSecretDirectory = process.env['PROVIDER_SECRETS_DIR'];
    const modelRoute = modelGatewayRoute(managedCalls, providerSecretDirectory,
      process.env['MODEL_KEY_FILE']);
    async function requireCurrentMode() {
      if ('keyFile' in modelRoute && !managedCalls && await readManagedMode(2000)) {
        throw new Error('Managed provider calls were switched on; restart required');
      }
    }
    let verification: Parameters<typeof startDecision>[4];
    if (providerSecretDirectory) {
      verification = {
        secrets: providerSecrets(providerSecretDirectory),
        gatewayUrl: `http://127.0.0.1:${required('MODEL_GATEWAY_PORT')}`,
      };
    }
    const controlPort = Number(required('MODEL_GATEWAY_CONTROL_PORT'));
    const gatewayBinary = required('AGENTGATEWAY_BINARY');
    async function requireDispatchLeader(deadline?: number) {
      if (stop.signal.aborted) throw new Error('Models process stopped');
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
    async function requireRoutineBudgetLeader() {
      await routineBudgetOwner.requireCurrent(performance.now() + 2000);
    }
    // Reuse the leadership session so a personal credential cannot starve catalogue reads.
    const watch = remoteCatalogueWatch(locked, events.store, silo, requireDispatchLeader);
    let configurationWorker: ReturnType<typeof gatewayConfigurationWorker> | undefined;
    function acknowledged() {
      return configurationWorker?.acknowledged() ?? null;
    }
    async function childStart(value: unknown) {
      await requireDispatchLeader();
      const options = { store: events.store, silo, db: db.db, binding };
      return startRecordedChild(options, actor, value);
    }
    async function maintenancePrepare(scopeId: string, nightId: string) {
      await requireDispatchLeader();
      function unavailableMemberId() {
        return Promise.resolve(undefined);
      }
      const options = { silo, store: events.store, db: db.db, binding,
        feed: { memberId: unavailableMemberId } };
      return prepareNightlyMaintenance(options, scopeId, nightId,
        undefined, { actor, secrets: verification?.secrets,
          managedCalls: await readManagedMode(2000),
          qualification: readDeploymentQualification });
    }
    const credentialOptions = await personalDispatchOptions(personalDb.db, actor, binding);
    const dispatchOptions = { acknowledged, routes: mcpRoutes, requireLeader: requireDispatchLeader,
      requireCatalogue: watch.requireCurrent, childStart };
    Object.assign(dispatchOptions, credentialOptions);
    const maintenanceDispatchOptions = { ...dispatchOptions, maintenancePrepare };
    function egressReceiptRefused() {
      logger.error('egress_receipt_refused');
    }
    const egress = await startEgress(events.store, silo, directory, egressReceiptRefused);
    function closeRelays() {
      egress.registry.closeAll('unavailable');
    }
    stop.signal.addEventListener('abort', closeRelays, { once: true });
    const decisionPort = Number(required('MODEL_DECISION_PORT'));
    const decision = await startDecision(actor, identity, binding, decisionPort,
      verification, maintenanceDispatchOptions, egress.registry);
    let gateway: Awaited<ReturnType<typeof startGateway>> | undefined;
    function configurationFailed(error: unknown) {
      const errorName = error instanceof Error ? error.name : typeof error;
      logger.error({ operation: 'models.gateway_configuration', errorName });
    }
    function spawned(child: ChildProcess) {
      const options = { db: db.db, store: events.store, silo, child, settings: gatewayOptions,
        configFile: gatewayOptions.configFile,
        controlPort, mode: 'live' as const,
        requireLeader: requireDispatchLeader };
      configurationWorker = gatewayConfigurationWorker(options);
    }
    const gatewayOptions = {
      binary: gatewayBinary, configFile: `${directory}/gateway.json`,
      usageFile: `${directory}/usage.jsonl`,
      ...modelRoute,
      port: Number(required('MODEL_GATEWAY_PORT')),
      readinessPort: Number(required('MODEL_READINESS_PORT')),
      decisionUrl: decision.url, egressDecisionUrl: decision.url, issuer: required('TOKEN_ISSUER'),
      ...(process.env['MODEL_UPSTREAM'] ? { upstream: process.env['MODEL_UPSTREAM'] } : {}),
      mcpRoutes, ...(memoryRoute ? { memoryRoute } : {}), onChildSpawn: spawned,
    };
    try {
      gateway = await startGateway(gatewayOptions);
      const usageCursor = { offset: 0 };
      let eventStoreUnavailableSince: number | undefined;
      let eventStoreUnavailableErrorName: string | undefined;
      while (!stop.signal.aborted) {
        await locked.query('SELECT 1'); // Lease connection loss must stop admission.
        watch.tick(watchFailed);
        configurationWorker!.tick(configurationFailed);
        if (!gateway.healthy()) throw new Error('Gateway stopped');
        let budgetTickSucceeded = false;
        try {
          // Check NATS availability even when no new usage needs recording.
          await events.store.head();
          await requireCurrentMode();
          await ingestUsage(actor, `${directory}/usage.jsonl`, usageCursor);
          await actor.period();
          await actor.expire();
          await routines.poll();
          budgetTickSucceeded = true;
        } catch (error) {
          const outage = trackEventStoreOutage(error, eventStoreUnavailableSince,
            eventStoreUnavailableErrorName);
          eventStoreUnavailableSince = outage.unavailableSince;
          eventStoreUnavailableErrorName = outage.errorName;
        }
        if (budgetTickSucceeded && eventStoreUnavailableSince !== undefined) {
          logger.info({ operation: 'models.budget_tick', errorName: eventStoreUnavailableErrorName },
            'Event store outage ended');
          eventStoreUnavailableSince = undefined;
          eventStoreUnavailableErrorName = undefined;
        }
        await delay(100, undefined, { signal: stop.signal });
      }
    } finally {
      watch.close();
      stop.signal.removeEventListener('abort', closeRelays);
      await egress.close();
      await configurationWorker?.close();
      await gateway?.stop();
      await decision.close();
    }
  });
} catch (error) {
  if (!stop.signal.aborted) throw error;
} finally {
  await events.close();
  await Promise.all([db.close(), personalDb.close()]);
}
