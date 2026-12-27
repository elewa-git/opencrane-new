/** @file Start the public server after setting up local protection for private delivery. */
import type { OnboardingOptions } from './onboarding/options.types.ts';
import {
  approvedPersonaReader,
} from '@opencrane/agents-personal-onboarding-persona/approved-persona';
import { oauthConfigurationFromFile } from '@opencrane/tools-accounts/configuration';
import { installedKeyCheck } from '@opencrane/tools-credentials-verification/client';
import { personalOAuthRefresh } from '@opencrane/tools-accounts/oauth/refresh';
import type {
  AccountRouteOptions, AccountSetupCustody, PersonalOAuthRefreshOptions,
} from '@opencrane/tools-accounts/options';
import { renewalStore } from '@opencrane/tools-accounts/personal/setup';
import type { PreparePersonalOAuth } from '@opencrane/tools-credentials-selection/types';
import { serviceLogCause } from '@opencrane/observability-sanitisation';
import { seedOwnership } from '@opencrane/people/ownership/state';
import { providerSecrets } from '@opencrane/secrets-files/provider-secrets';
import { connectionCustodyFromFile } from '@opencrane/secrets/connection-custody-file';
import { tokenIssuer } from '@opencrane/auth/tokens';
import { desktopConnection } from './computers/desktop/desktop.ts';
import { storageClient } from '@opencrane/files-storage';
import { scanFile } from '@opencrane/files-scanning';
import type { FileOptions } from './files/routes.types.ts';
// Entry point: starts the Fastify server and attaches the WebSocket
// server to its underlying HTTP server. Run with:
//   node --experimental-strip-types src/main.ts
import { requireLegacyClosesProjected } from '@opencrane/conversations/participation';
import { conversationKeys } from '@opencrane/projections/keys';
import { startChildRecovery } from './chat/children/child-recovery.ts';
import { startBridges } from './chat/bridge/start.ts';
import type { ChatOptions } from './chat/options.ts';
import { dispatcherReady } from './chat/live/dispatcher-status.ts';
import { loadAuthConfig } from '@opencrane/auth/config';
import { connectEventStore } from '@opencrane/event-store/jetstream';
import {
  connectComputers, connectMcpCatalogue, connectMemberFeed, connectProjectionDb,
} from '@opencrane/projections/postgres';
import { memoryProjectionDatabaseUrl } from '@opencrane/projections/memory-database';
import { accountRoutes } from './runtime/account-settings.ts';
import { usesPackagedProvider } from './runtime/provider-mode.ts';
import { closeFailed, installShutdown } from './runtime/shutdown.ts';
import type { RealtimeOptions } from './realtime/realtime.types.ts';
import { createLogger } from '@opencrane/observability';
import { startTelemetry } from './telemetry/telemetry.ts';
import { buildProductionServer } from './server.ts';
import { defaultHeartbeatIntervalMs } from './realtime/socket-limits.ts';
import { attachWebSocketServer, WEBSOCKET_PATH } from './realtime/websocket.ts';
import { startServerProtection } from './service-protection.ts';

/** Identify failures while creating the first owner list from existing memberships. */
const ownershipSeedLogName = 'ownership.seed';

await startServerProtection();

// A no-op unless an exporter is configured. The process owns shutdown.
startTelemetry({ serviceName: 'opencrane-server' });

const restoreReadOnly = 'true';
const defaultHttpPort = 8080;
const defaultHttpHost = '0.0.0.0';
const readOnly = process.env['PILOT_RESTORE_READ_ONLY'] === restoreReadOnly;
const port = Number(process.env['PORT'] ?? defaultHttpPort);
const host = process.env['HOST'] ?? defaultHttpHost;
const heartbeatSetting = process.env['WS_HEARTBEAT_INTERVAL_MS'] ?? defaultHeartbeatIntervalMs;
const heartbeatIntervalMs = Number(heartbeatSetting);

const graceMs = Number(process.env['SHUTDOWN_GRACE_MS'] ?? 10_000);
if (!Number.isSafeInteger(graceMs) || graceMs < 1 || graceMs > 2_147_483_647) {
  throw new Error('SHUTDOWN_GRACE_MS must be a positive timer-safe integer');
}
const authConfig = loadAuthConfig();
const natsUrl = process.env['NATS_URL']?.trim();
const silo = process.env['SILO_ID']?.trim();
if (natsUrl && (!silo || !authConfig.expectedOrgId)) {
  throw new Error('NATS_URL requires SILO_ID and OIDC_EXPECTED_ORG_ID');
}
const events = natsUrl ? await connectEventStore() : undefined;
let realtime: RealtimeOptions | undefined;
let catalogue: ReturnType<typeof connectMcpCatalogue> | undefined;
let computers: ReturnType<typeof connectComputers> | undefined;
let modelDb: ReturnType<typeof connectProjectionDb> | undefined;
const databaseUrl = process.env['DATABASE_URL'];
const memoryKeysConfigured = Boolean(process.env['MEMORY_KEY_DIRECTORY']?.trim());
const memoryDatabaseUrl = databaseUrl && memoryKeysConfigured
  ? memoryProjectionDatabaseUrl(databaseUrl) : undefined;
if (databaseUrl) {
  const apiUrl = process.env['OPENFGA_API_URL'];
  const storeId = process.env['OPENFGA_STORE_ID'];
  const authorizationModelId = process.env['OPENFGA_MODEL_ID'];
  if (!silo || !authConfig.expectedOrgId || !apiUrl || !storeId || !authorizationModelId) {
    throw new Error('DATABASE_URL requires silo, organisation and OpenFGA binding');
  }
  realtime = { store: events?.store, feed: await connectMemberFeed(databaseUrl), binding: { apiUrl, storeId, authorizationModelId, silo } };
  catalogue = connectMcpCatalogue(databaseUrl);
  computers = connectComputers(databaseUrl);
  modelDb = connectProjectionDb(databaseUrl, () => undefined);
}
const memoryDb = memoryDatabaseUrl ? connectProjectionDb(memoryDatabaseUrl, reportMemoryDbError)
  : undefined;
function reportMemoryDbError(error: Error) {
  const logger = createLogger('server');
  logger.error({ err: error }, 'Could not connect to the Memory read tables');
}
const personalKeyDirectory = process.env['PERSONAL_KEY_DIRECTORY']?.trim();
let onboarding: OnboardingOptions | undefined;
if (realtime && events && modelDb && personalKeyDirectory) {
  onboarding = { silo: realtime.binding.silo, store: events.store, db: modelDb.db,
    feed: realtime.feed, binding: realtime.binding, keys: conversationKeys(personalKeyDirectory) };
}
const readinessFile = process.env['DEV_DISPATCHER_READY_FILE'];
function readDispatcherReady() {
  return dispatcherReady(readinessFile);
}
const chat: ChatOptions | undefined = realtime && events && modelDb ? { silo: realtime.binding.silo, store: events.store,
  db: modelDb.db, feed: realtime.feed, binding: realtime.binding,
  dispatcherReady: readDispatcherReady, readOnly,
  managedOnly: usesPackagedProvider(process.env),
  ...(memoryDb ? { memoryDb: memoryDb.db } : {}) } : undefined;
if (chat) await requireLegacyClosesProjected(chat.store, chat.db);
if (realtime && chat) realtime.chat = chat;
let files: FileOptions | undefined;
if (chat && process.env['MINIO_CREDENTIALS_FILE']) {
  const objects = storageClient(process.env['MINIO_URL']!, process.env['MINIO_CREDENTIALS_FILE']);
  const scanner = { silo: chat.silo, url: process.env['SCANNER_URL'],
    caFile: process.env['SCANNER_CA_FILE'], privateKeyPath: process.env['TOKEN_SIGNING_KEY_FILE'],
    issuer: process.env['TOKEN_ISSUER'], manifestDigest: process.env['SCANNER_MANIFEST_DIGEST'],
    approvedManifestFile: process.env['SCANNER_APPROVED_MANIFEST_FILE'] };
  function scan(bytes: Buffer, binding: { silo: string; fileId: string }) {
    return scanFile(scanner, bytes, binding);
  }
  files = { ...chat, objects, scan };
}
const gatewayCommandUrl = process.env['GATEWAY_COMMAND_URL'];
const oauthFile = process.env['MCP_OAUTH_CONFIGURATION_FILE'];
const custodyFile = process.env['CONNECTION_CUSTODY_FILE'];
const connectionCustody: AccountSetupCustody | undefined =
  custodyFile ? await connectionCustodyFromFile(custodyFile) : undefined;
const verifyPersonalKey = connectionCustody ? await installedKeyCheck(process.env) : undefined;

/** Keep the combined store inside startup and pass each route only its own operations. */
function installedAccountRoutes()
{
  if (!realtime || !events || !modelDb)
    return {};
  const settings: AccountRouteOptions = {
    silo: realtime.binding.silo, store: events.store, db: modelDb.db,
    feed: realtime.feed, binding: realtime.binding,
  };
  if (oauthFile)
    settings.loadOAuthConfiguration = oauthConfigurationFromFile(oauthFile);
  if (connectionCustody)
    settings.personalOAuth = { custody: connectionCustody, db: modelDb.db };
  if (connectionCustody && verifyPersonalKey)
  {
    settings.personalKeys = {
      custody: connectionCustody, db: modelDb.db, verify: verifyPersonalKey,
    };
  }
  return accountRoutes(settings);
}

let preparePersonalOAuth: PreparePersonalOAuth | undefined;
if (chat && modelDb && connectionCustody && oauthFile) {
  const refreshOptions: PersonalOAuthRefreshOptions =
    { store: renewalStore(chat.store), binding: chat.binding, db: modelDb.db,
      custody: connectionCustody, loadConfiguration: oauthConfigurationFromFile(oauthFile) };
  preparePersonalOAuth = personalOAuthRefresh(refreshOptions);
}
const childCommands = gatewayCommandUrl ? { gatewayCommandUrl } : {};
const bridgeOptions = chat ? Object.assign(chat, {
  ...(preparePersonalOAuth ? { preparePersonalOAuth } : {}),
  ...(onboarding ? { readApprovedPersona: approvedPersonaReader(onboarding) } : {}),
  ...(files ? { objects: files.objects, files } : {}),
  ...(catalogue ? { catalogue } : {}),
  ...(oauthFile ? { loadOAuthConfiguration: oauthConfigurationFromFile(oauthFile) } : {}),
  ...childCommands }) : undefined;
const closeBridges = bridgeOptions && !readOnly ? await startBridges(bridgeOptions,
  process.env['KUBECONFIG']!, process.env['KUBE_NAMESPACE']!,
  process.env['TOKEN_SIGNING_KEY_FILE']!, process.env['TOKEN_ISSUER']!) : undefined;
const commands = gatewayCommandUrl && process.env['TOKEN_SIGNING_KEY_FILE'] && process.env['TOKEN_ISSUER'] ? {
  gatewayCommandUrl,
  tokens: await tokenIssuer({ privateKeyPath: process.env['TOKEN_SIGNING_KEY_FILE'], issuer: process.env['TOKEN_ISSUER'] }),
} : undefined;
if (chat && commands)
  chat.planVerification = commands;
const providerCommands = commands ? { verification: commands } : {};
const budgetCommands = commands ? { budget: commands } : {};
const memoryIdentity = commands ? {
  identity: { jwks: commands.tokens.jwks, issuer: process.env['TOKEN_ISSUER']! },
} : {};
const membership = events && silo ? {
  silo,
  store: events.store,
  ...(modelDb ? { db: modelDb.db } : {}),
} : undefined;
const accounts = installedAccountRoutes();
const app = buildProductionServer(authConfig, {
  processOwnsTelemetry: true,
  readOnly,
  ...(onboarding ? { onboarding } : {}),
  ...(chat ? { chat } : {}),
  ...(chat && !readOnly ? { liveView: { ...chat,
    open: desktopConnection(process.env['KUBECONFIG']!, process.env['KUBE_NAMESPACE']!) } } : {}),
  ...(realtime && events && modelDb ? { audit: { silo: realtime.binding.silo, store: events.store, db: modelDb.db, feed: realtime.feed, binding: realtime.binding } } : {}),
  ...(files ? { files } : {}),
  ...(realtime && events && modelDb ? { providers: {
    silo: realtime.binding.silo, store: events.store, db: modelDb.db,
    feed: realtime.feed, binding: realtime.binding,
    ...(process.env['PROVIDER_SECRETS_DIR'] ? {
      secrets: providerSecrets(process.env['PROVIDER_SECRETS_DIR']) } : {}),
    ...providerCommands,
  } } : {}),
  ...(realtime && events && modelDb ? { groups: { silo: realtime.binding.silo, store: events.store, db: modelDb.db, feed: realtime.feed, binding: realtime.binding } } : {}),
  ...accounts,
  ...(realtime && events && modelDb ? { invitationEmail: {
    silo: realtime.binding.silo, store: events.store, db: modelDb.db,
    feed: realtime.feed, binding: realtime.binding,
  } } : {}),
  ...(realtime && events && modelDb ? { modelAccess: {
    silo: realtime.binding.silo, store: events.store, db: modelDb.db,
    feed: realtime.feed, binding: realtime.binding,
  } } : {}),
  ...(realtime && events && modelDb && memoryKeysConfigured ? { memory: {
    silo: realtime.binding.silo, store: events.store, db: memoryDb?.db ?? modelDb.db,
    scopeDb: modelDb.db,
    feed: realtime.feed, binding: realtime.binding,
    keyDirectory: process.env['MEMORY_KEY_DIRECTORY']!.trim(),
    ...(process.env['MEMORY_MCP_GENERATION'] ?
      { dispatchGeneration: process.env['MEMORY_MCP_GENERATION'] } : {}),
    ...(chat ? { chat } : {}),
    ...memoryIdentity,
  } } : {}),
  ...(realtime && events && modelDb ? { ownership: {
    silo: realtime.binding.silo, store: events.store, db: modelDb.db,
    feed: realtime.feed, binding: realtime.binding,
  } } : {}),
  ...(membership ? { membership } : {}),
  ...(realtime && events && modelDb ? { mcpInstances: {
    silo: realtime.binding.silo, store: events.store, db: modelDb.db,
    feed: realtime.feed, binding: realtime.binding,
  } } : {}),
  ...(realtime && catalogue ? { integrations: { silo: realtime.binding.silo, feed: realtime.feed,
    catalogue, ...budgetCommands, ...(events ? { store: events.store } : {}), ...(modelDb ? { modelDb: modelDb.db } : {}), binding: realtime.binding } } : {}),
  ...(realtime && computers && events ? { computers: { store: events.store, silo: realtime.binding.silo, feed: realtime.feed,
    computers, binding: realtime.binding } } : {}),
});

if (events && silo && !readOnly) {
  try {
    await seedOwnership(events.store, silo);
  } catch (error) {
    // Failed seeding leaves owner commands unavailable, while sign-in and health stay usable.
    const err = serviceLogCause.parse(error);
    const details = { err, operation: ownershipSeedLogName };
    app.log.error(details, 'Ownership seed unavailable');
  }
}
const closeChildRecovery = chat && !readOnly ? startChildRecovery(chat, createLogger('child-recovery')) : undefined;
const address = await app.listen({ port, host });
const socketTiming = { heartbeatIntervalMs };
const sockets = attachWebSocketServer(app.server, app.log, authConfig, realtime, socketTiming);

/** Report a clean event store close only after its connection has drained. */
function reportEventStoreClosed()
{
  app.log.info('event store connection closed');
}

/** Stop workers before their stores, then report any failed close to the shutdown handler. */
async function closeResources()
{
  await closeChildRecovery?.();
  await closeBridges?.();
  const eventClose = events?.close();
  const results = await Promise.allSettled([
    eventClose?.then(reportEventStoreClosed),
    realtime?.feed.close(),
    catalogue?.close(),
    computers?.close(),
    modelDb?.close(),
    memoryDb?.close(),
  ]);
  if (results.some(closeFailed))
    throw new Error('Resource cleanup failed');
}
installShutdown(app, sockets, graceMs, closeResources);

app.log.info(`opencrane-server listening on ${address} (ws at ${WEBSOCKET_PATH})`);
