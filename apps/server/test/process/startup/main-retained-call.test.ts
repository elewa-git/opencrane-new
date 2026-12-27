/** @file Check which operations Server startup gives to chat and personal settings routes. */

import assert from 'node:assert/strict';
import { afterEach, it, vi } from 'vitest';

import type { AuthConfig } from '@opencrane/auth/config';
import type { ReadRetainedCall } from '@opencrane/tools-approvals/types';

import type { ChatOptions } from '../../../src/chat/options.ts';
import type { BuildServerOptions } from '../../../src/server.ts';

const originalEnvironment = { ...process.env };
const read = vi.fn<ReadRetainedCall>();
read.mockResolvedValue(undefined);
let serverOptions: BuildServerOptions | undefined;

/** Configure the installation without contacting a sign-in provider. */
function authModule()
{
  const loadAuthConfig = vi.fn<() => Pick<AuthConfig, 'expectedOrgId'>>();
  loadAuthConfig.mockReturnValue({ expectedOrgId: 'org' });
  return { loadAuthConfig };
}

/** Retain the member ID schema used by onboarding while skipping the first ownership write. */
async function peopleModule(
  importOriginal: () => Promise<typeof import('@opencrane/people/ownership/state')>,
)
{
  const people = await importOriginal();
  return { ...people, seedOwnership: vi.fn<typeof people.seedOwnership>() };
}

/** Preserve the module's other exports without opening a provider secret store. */
async function secretsModule(
  importOriginal: () => Promise<typeof import('@opencrane/secrets/provider-secrets')>,
)
{
  const secrets = await importOriginal();
  return { ...secrets, providerSecrets: vi.fn<typeof secrets.providerSecrets>() };
}

/** Require startup to bind the installed operations without using a credential. */
function unexpectedCredentialAccess(): never
{
  throw new Error('Unexpected credential operation during startup');
}

/** Supply a store with more operations than any one route should receive. */
function custodyModule()
{
  /** Let the real startup code select which handlers receive each operation. */
  function connectionCustodyFromFile()
  {
    const custody = {
      readAccessMaterial: unexpectedCredentialAccess,
      readRefreshMaterial: unexpectedCredentialAccess,
      stage: unexpectedCredentialAccess,
      prepareAttempt: unexpectedCredentialAccess,
      readAttempt: unexpectedCredentialAccess,
      recover: unexpectedCredentialAccess,
      claimSend: unexpectedCredentialAccess,
    };
    return Promise.resolve(custody);
  }
  return { connectionCustodyFromFile };
}

/** Enable the key form without contacting Gateway. */
function verificationModule()
{
  /** Supply the identity check that the key route requires. */
  function installedKeyCheck()
  {
    return Promise.resolve(unexpectedCredentialAccess);
  }
  return { installedKeyCheck };
}

/** Keep the startup message local to this test. */
function createLogger()
{
  return { info: vi.fn<(message: string) => void>() };
}

/** Supply a logger to the entry point without starting a log transport. */
function loggingModule()
{
  return { createLogger };
}

/** Keep tracing disabled even if the development shell sets an exporter. */
function telemetryModule()
{
  return { startTelemetry: vi.fn<() => void>() };
}

/** Make an event store available so Server wires up the chat routes. */
function eventModule()
{
  /** Supply just the startup connection and its cleanup operation. */
  function connectEventStore()
  {
    const connection = { store: {}, close: vi.fn<() => Promise<void>>() };
    return Promise.resolve(connection);
  }
  return { connectEventStore };
}

/** Keep the catalogue, Computer and member connections separate without opening Postgres. */
function projectionModule()
{
  /** Provide independent handles for each projection. */
  function connection()
  {
    return { close: vi.fn<() => Promise<void>>() };
  }

  /** Let startup wait for its member subscription. */
  function connectMemberFeed()
  {
    return Promise.resolve(connection());
  }

  /** Supply a shared database handle for the chat options. */
  function connectProjectionDb()
  {
    return { db: {}, ...connection() };
  }

  return { connectMemberFeed, connectMcpCatalogue: connection, connectComputers: connection,
    connectProjectionDb };
}

/** Treat the test installation as having no legacy conversations awaiting projection. */
function participationModule()
{
  return { requireLegacyClosesProjected: vi.fn<() => Promise<void>>() };
}

/** Keep the background recovery poller out of this startup check. */
function childRecoveryModule()
{
  return { startChildRecovery: vi.fn<() => void>() };
}

/** Avoid opening a Kubernetes connection for desktop viewing. */
function desktopModule()
{
  return { desktopConnection: vi.fn<() => void>() };
}

/** Replace the bridge watcher and keep all other exports available. */
async function mockBridgeStart(
  importOriginal: () => Promise<typeof import('../../../src/chat/bridge/start.ts')>,
)
{
  const original = await importOriginal();

  /** Install the same reader that must reach the approval route. */
  function startBridges(options: ChatOptions)
  {
    options.retainedCall = read;
    return Promise.resolve(vi.fn<() => Promise<void>>());
  }

  return { ...original, startBridges };
}

/** Capture the production configuration without binding a real port. */
function serverModule()
{
  /** Store exactly the options received by the public Server. */
  function buildProductionServer(_config: AuthConfig, options: BuildServerOptions)
  {
    serverOptions = options;
    const listen = vi.fn<() => Promise<string>>();
    listen.mockResolvedValue('http://127.0.0.1:1234');
    return { listen, server: {}, log: createLogger() };
  }

  return { buildProductionServer };
}

/** Prevent the startup test from creating a live socket server. */
function socketModule()
{
  return { attachWebSocketServer: vi.fn<() => void>(), WEBSOCKET_PATH: '/ws' };
}

/** Avoid leaving process signal handlers behind. */
function shutdownModule()
{
  return { installShutdown: vi.fn<() => void>() };
}

vi.mock('@opencrane/auth/config', authModule);
vi.mock('@opencrane/people/ownership/state', peopleModule);
vi.mock('@opencrane/secrets/provider-secrets', secretsModule);
vi.mock('@opencrane/secrets/connection-custody-file', custodyModule);
vi.mock('@opencrane/tools-credentials-verification/client', verificationModule);
vi.mock('@opencrane/observability', loggingModule);
vi.mock('@opencrane/event-store/jetstream', eventModule);
vi.mock('@opencrane/projections/postgres', projectionModule);
vi.mock('@opencrane/conversations/participation', participationModule);
vi.mock('../../../src/computers/desktop/desktop.ts', desktopModule);
vi.mock('../../../src/telemetry/telemetry.ts', telemetryModule);
vi.mock('../../../src/chat/children/child-recovery.ts', childRecoveryModule);
vi.mock('../../../src/chat/bridge/start.ts', mockBridgeStart);
vi.mock('../../../src/server.ts', serverModule);
vi.mock('../../../src/realtime/websocket.ts', socketModule);
vi.mock('../../../src/runtime/shutdown.ts', shutdownModule);

/** Restore the environment and allow a later test to import the entry point again. */
function resetServer()
{
  process.env = { ...originalEnvironment };
  serverOptions = undefined;
  vi.resetModules();
}

afterEach(resetServer);

/** Install the same chat and membership services for each isolated startup. */
function fixtureEnvironment()
{
  return {
    ...originalEnvironment,
    NATS_URL: 'nats://fixture',
    SILO_ID: 'test',
    DATABASE_URL: 'postgres://fixture',
    OPENFGA_API_URL: 'http://fixture',
    OPENFGA_STORE_ID: 'store',
    OPENFGA_MODEL_ID: 'model',
    CONVERSATION_KEYS_DIR: '/tmp/test-keys',
    NODE_ENV: 'test',
    MINIO_CREDENTIALS_FILE: '',
    MEMORY_KEY_DIRECTORY: '',
    CONNECTION_CUSTODY_FILE: '',
    MCP_OAUTH_CONFIGURATION_FILE: '',
  };
}

/** Start the entry point with chat enabled and check the identity of its bridge reader. */
async function installsBridgeReaderOnProductionRoutes()
{
  process.env = fixtureEnvironment();
  await import('../../../src/main.ts');

  assert.equal(serverOptions?.chat?.retainedCall, read);
}

it('passes the installed bridge reader to production chat routes',
  installsBridgeReaderOnProductionRoutes);

/** Check the options before route registration can discard any unexpected operations. */
async function separateCredentialSettings()
{
  process.env = { ...fixtureEnvironment(), CONNECTION_CUSTODY_FILE: 'fixture' };
  await import('../../../src/main.ts');

  const readers = serverOptions?.memberReads;
  assert.ok(readers?.personalKeys && readers.personalOAuth);
  assert.deepEqual(Object.keys(readers.personalKeys), ['db']);
  assert.deepEqual(Object.keys(readers.personalOAuth), ['db']);
  const keys = serverOptions?.personalKeySettings;
  const provider = serverOptions?.personalOAuthSettings;
  assert.ok(keys?.personalKeys && provider?.personalOAuth);
  assert.deepEqual(Object.keys(keys.personalKeys.custody), ['stage']);
  assert.ok(keys.personalOAuth);
  assert.deepEqual(Object.keys(keys.personalOAuth), ['db']);
  const methods = Object.keys(provider.personalOAuth.custody);
  methods.sort();
  assert.deepEqual(methods, ['claimSend', 'prepareAttempt', 'readAttempt', 'recover', 'stage']);
  assert.equal(provider.personalKeys, undefined);
}
it('separates key and sign-in operations before building Server', separateCredentialSettings);
