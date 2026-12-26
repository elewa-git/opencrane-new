import { afterEach, expect, it, vi } from 'vitest';
import type { ChatOptions } from '../src/chat/options.ts';
import type { BuildServerOptions } from '../src/server.ts';

const wiring = vi.hoisted(() => {
  const read = vi.fn(() => Promise.resolve(undefined));
  let serverOptions: BuildServerOptions | undefined;
  return {
    read,
    get serverOptions() { return serverOptions; },
    set serverOptions(value: BuildServerOptions | undefined) { serverOptions = value; },
  };
});

vi.mock('@opencrane/auth/config', () => ({ loadAuthConfig: () => ({ expectedOrgId: 'org' }) }));
// Keep the real member ID schema used by onboarding when the entry point loads.
type ImportOriginal = <T>() => Promise<T>;

async function peopleModule(importOriginal: ImportOriginal) {
  const people = await importOriginal<typeof import('@opencrane/people/ownership/state')>();
  return { ...people, seedOwnership: vi.fn() };
}

async function secretsModule(importOriginal: ImportOriginal) {
  const secrets = await importOriginal<typeof import('@opencrane/secrets/provider-secrets')>();
  return { ...secrets, providerSecrets: vi.fn() };
}

vi.mock('@opencrane/people/ownership/state', peopleModule);
vi.mock('@opencrane/secrets/provider-secrets', secretsModule);
vi.mock('@opencrane/observability', () => ({
  startTelemetry: vi.fn(), createLogger: () => ({ info: vi.fn() }),
}));
vi.mock('@opencrane/event-store/jetstream', () => ({
  connectEventStore: () => Promise.resolve({ store: {}, close: vi.fn() }),
}));
vi.mock('@opencrane/projections/postgres', () => ({
  connectMemberFeed: () => Promise.resolve({ close: vi.fn() }),
  connectMcpCatalogue: () => ({ close: vi.fn() }),
  connectComputers: () => ({ close: vi.fn() }),
  connectProjectionDb: () => ({ db: {}, close: vi.fn() }),
}));
vi.mock('@opencrane/conversations/participation', () => ({ requireLegacyClosesProjected: vi.fn() }));
vi.mock('../src/chat/children/child-recovery.ts', () => ({ startChildRecovery: vi.fn() }));
vi.mock('@opencrane/computers-viewing/desktop', () => ({ desktopConnection: vi.fn() }));
/** Keep the other exports while replacing only the connection to Kubernetes. */
async function mockBridgeStart(
  importOriginal: () => Promise<typeof import('../src/chat/bridge/start.ts')>)
{
  const original = await importOriginal();
  function startBridges(options: ChatOptions)
  {
    options.retainedCall = wiring.read;
    return Promise.resolve(vi.fn());
  }
  return { ...original, startBridges };
}
vi.mock('../src/chat/bridge/start.ts', mockBridgeStart);
vi.mock('../src/server.ts', () => ({
  buildProductionServer: (_config: unknown, options: BuildServerOptions) => {
    wiring.serverOptions = options;
    return { listen: () => Promise.resolve('http://127.0.0.1:1234'),
      server: {}, log: { info: vi.fn() } };
  },
}));
vi.mock('../src/websocket.ts', () => ({
  attachWebSocketServer: vi.fn(), WEBSOCKET_PATH: '/ws',
}));
vi.mock('../src/shutdown.ts', () => ({ installShutdown: vi.fn() }));

const originalEnvironment = { ...process.env };

afterEach(() => {
  process.env = { ...originalEnvironment };
  wiring.serverOptions = undefined;
  vi.resetModules();
});

async function installsBridgeReaderOnProductionRoutes() {
  process.env = {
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
  };

  await import('../src/main.ts');

  expect(wiring.serverOptions?.chat?.retainedCall).toBe(wiring.read);
}

it('passes the installed bridge reader to production chat routes',
  installsBridgeReaderOnProductionRoutes);
