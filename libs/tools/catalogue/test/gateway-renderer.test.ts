/** @file Check that replay produces the same routes and refuses invalid tool publications. */
/** @file Check how a reviewed publication becomes a fixed set of gateway routes. */
import { deepStrictEqual } from 'node:assert';
import { createHash } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { assert, expect, it, vi } from 'vitest';
import { z } from 'zod';
import type { EventPayload } from '@opencrane/events-definitions/types';
import { gatewayConfigurationSchema } from '@opencrane/events-tools-gateway';
import type { GatewayRenderSettings } from '../src/gateway/gateway-delivery.types.ts';
import { renderGatewayConfiguration } from '../src/gateway/gateway-renderer.ts';
import { publicationDigest } from '@opencrane/models/publication';
import { gatewayConfig, gatewayUsage } from '@opencrane/models/gateway';

type Configuration = ReturnType<typeof gatewayConfigurationSchema.parse>;
type Entry = Configuration['members'][number]['entry'];
const digest = 'a'.repeat(64);
const canary = 'PRIVATE-CANARY-renderer';
const settings = {
  port: 3100, readinessPort: 3101, decisionUrl: 'http://127.0.0.1:3102',
  issuer: 'opencrane-test', keyFile: '/absent/provider-key', upstream: '127.0.0.1:3103',
  egressDecisionUrl: 'http://127.0.0.1:3104',
  dispatchUrl: 'http://127.0.0.1:3105',
  memoryRoute: { serverId: 'memory', connectionId: 'internal', upstream: 'unused' },
} satisfies GatewayRenderSettings;
const routeFields = z.object({ name: z.string() });
const routeSchema = routeFields.catchall(z.json());
const configSchema = z.object({ routes: z.array(routeSchema) });

function entry(serverId: string): Entry {
  return { serverId, connectionId: 'installed', accountMode: 'none',
    reviewRevision: 7, catalogueDigest: digest, tools: [
      { name: 'read', mode: 'allow', revision: digest, reviewDigest: digest },
      { name: 'write', mode: 'ask', revision: digest, reviewDigest: digest },
      { name: 'delete', mode: 'block', revision: digest, reviewDigest: digest },
    ] };
}
function member(value: Entry) {
  return { entry: value, changeRef: `publish-${value.serverId}`, sourceSequence: 9,
    fragmentDigest: publicationDigest(value) };
}
function record(entries = [entry('alpha'), entry('bravo')]): Configuration {
  const members = entries.map(member);
  const saved = { changeRef: 'publish-bravo', generation: 2, rendererVersion: '1', members };
  return gatewayConfigurationSchema.parse({ ...saved, recordDigest: publicationDigest(saved) });
}
function routes(value: Configuration, fixed = settings) {
  const rendered = renderGatewayConfiguration(value, fixed);
  const json = rendered.configBytes.toString('utf8');
  const parsed = configSchema.parse(JSON.parse(json));
  return parsed.routes;
}
function route(value: Configuration, name: string) {
  function named(candidate: z.infer<typeof routeSchema>) {
    return candidate.name === name;
  }
  return routes(value).find(named)!;
}
function refuses(value: EventPayload, fixed = settings) {
  function render() {
    return renderGatewayConfiguration(value, fixed);
  }
  expect(render).toThrow('Gateway configuration refused');
  try {
    render();
  } catch (error) {
    expect(String(error)).not.toContain(canary);
  }
}

function deterministicReplay() {
  const saved = record();
  const before = structuredClone(saved);
  const wire = JSON.stringify(saved);
  const replayed = gatewayConfigurationSchema.parse(JSON.parse(wire));
  const first = renderGatewayConfiguration(saved, settings);
  const second = renderGatewayConfiguration(replayed, settings);
  expect(Buffer.isBuffer(first.configBytes)).toBe(true);
  expect(second).toEqual(first);
  expect(renderGatewayConfiguration(saved, settings)).toEqual(first);
  const hash = createHash('sha256');
  hash.update(first.configBytes);
  expect(first.configDigest).toBe(hash.digest('hex'));
  expect(saved).toEqual(before);
  const corrupt = { ...saved, recordDigest: 'b'.repeat(64) };
  refuses(corrupt);
}
it('renders identical bytes and their SHA-256 from a saved or replayed record', deterministicReplay);

function completeRoutes() {
  const saved = record();
  const renderedRoutes = routes(saved);
  expect(renderedRoutes).toHaveLength(10);
  expect(route(saved, 'egress-capability')).toMatchObject({
    matches: [{ path: { exact: '/egress/capability' }, method: 'POST' }],
    policies: { jwtAuth: { audiences: ['agentgateway'] } },
    backends: [{ host: '127.0.0.1:3104' }],
  });
  expect(route(saved, 'models')).toMatchObject({
    matches: [{ path: { exact: '/v1/responses' }, method: 'POST' }],
    backends: [{ policies: { backendAuth: { key: { file: settings.keyFile } } } }],
  });
  const memory = route(saved, 'mcp-memory-internal');
  assert.notNestedProperty(memory, 'policies.authorization');
  assert.nestedPropertyVal(memory, 'policies.extAuthz.host', '127.0.0.1:3102');
  assert.nestedPropertyVal(memory, 'backends[0].host', '127.0.0.1:3105');
  for (const serverId of ['alpha', 'bravo']) {
    const path = `/mcp/${serverId}/installed`;
    expect(route(saved, `mcp-${serverId}-installed`)).toMatchObject({
      matches: [{ path: { exact: path }, method: 'POST' }],
      policies: {
        authorization: { rules: [
          'request.method == "POST" && ' +
          'default(request.headers.join()["mcp-method"], "") == "tools/call" && ' +
          'default(request.headers.join()["mcp-name"], "") in ["read","write"]',
        ] },
        extAuthz: { protocol: { http: { addRequestHeaders: {
          'x-opencrane-gateway-generation': '"2"',
          'x-opencrane-record-digest': JSON.stringify(saved.recordDigest),
          'x-opencrane-server-id': JSON.stringify(serverId),
          'x-opencrane-connection-id': '"installed"',
          'x-opencrane-review-revision': '"7"',
        } } } },
        transformations: { request: { replace:
          '{"content-type":"application/json", "accept":"application/json", ' +
          '"mcp-protocol-version":request.headers["mcp-protocol-version"], ' +
          '"mcp-method":request.headers["mcp-method"], ' +
          '"mcp-name":request.headers["mcp-name"], ' +
          '"x-request-id":request.headers["x-request-id"], ' +
          '"x-opencrane-mcp-permit":request.headers["x-opencrane-mcp-permit"]}' } },
        urlRewrite: { path: { full: `/dispatch${path}` } },
      }, backends: [{ host: '127.0.0.1:3105' }],
    });
  }
}
it('renders fixed routes and each reviewed member with its own rule and constants', completeRoutes);

function personalRequests(managed: boolean)
{
  const expectedRoute = 'personal-model';
  const authentication = 'strict';
  const modelAccess = managed ? { managedCalls: true as const } : { keyFile: settings.keyFile };
  const options = { port: settings.port, readinessPort: settings.readinessPort,
    decisionUrl: settings.decisionUrl, issuer: settings.issuer, upstream: settings.upstream,
    ...modelAccess };
  const config = gatewayConfig(options);
  function personalRoute(candidate: typeof config.routes[number])
  {
    return candidate.name === expectedRoute;
  }
  const personal = config.routes.find(personalRoute);
  deepStrictEqual(personal, {
    name: expectedRoute, gateways: 'default',
    matches: [{ path: { exact: '/personal/v1/responses' }, method: 'POST' }],
    policies: {
      jwtAuth: { mode: authentication, preserveToken: true, issuer: settings.issuer,
        audiences: ['agentgateway'],
        location: { header: { name: 'authorization', prefix: 'Bearer ' } },
        jwks: { url: settings.decisionUrl + '/jwks.json' } },
      transformations: { request: { replace:
        '{"content-type":"application/json", "accept":"text/event-stream", ' +
        '"authorization":"Bearer " + jwt.rawToken.unredacted(), ' +
        '"x-turn-token":request.headers.join()["x-turn-token"], ' +
        '"session-id":request.headers.join()["session-id"]}' } },
      urlRewrite: { path: { full: '/v1/responses' } },
    },
    backends: [{ host: '127.0.0.1:3102' }],
  });
  const published = route(record(), 'personal-model');
  deepStrictEqual(published, personal);
}

it.each([false, true])('keeps personal requests with Models in managed mode %s', personalRequests);

function remoteDecisionListener()
{
  function configure()
  {
    const invalid = { ...settings, decisionUrl: 'http://example.test:3102' };
    gatewayConfig(invalid);
  }
  assert.throws(configure, 'Gateway configuration refused');
}

it('refuses to forward computer and turn passes to a remote listener', remoteDecisionListener);

it('keeps personal replies out of paid usage and retains gateway authentication failures', () => {
  const prefix = 'route=default/personal-model http.status=';
  for (const status of [200, 403, 404, 409, 503]) {
    expect(gatewayUsage(prefix + status)).toBeUndefined();
  }
  expect(gatewayUsage(prefix + 401)).toMatchObject({ outcome: 'error', reason: 'jwt_failed' });
  expect(gatewayUsage('route=default/models http.status=200')).toMatchObject({
    outcome: 'unknown', reason: 'observation_missing',
  });
});

function changesOnlyMember(field: 'mode' | 'review' | 'connection') {
  const original = record();
  const changed = entry('alpha');
  if (field === 'mode') {
    changed.tools[0]!.mode = 'block';
  }
  if (field === 'review') {
    changed.reviewRevision++;
  }
  if (field === 'connection') {
    changed.connectionId = 'replacement';
  }
  const next = record([changed, entry('bravo')]);
  const first = renderGatewayConfiguration(original, settings);
  const second = renderGatewayConfiguration(next, settings);
  expect(second.configDigest).not.toBe(first.configDigest);
  const changedName = `mcp-alpha-${changed.connectionId}`;
  expect(route(next, changedName)).not.toEqual(route(original, 'mcp-alpha-installed'));
  // Keep other routes identical apart from the digest of the complete record they carry.
  const before = JSON.stringify(route(original, 'mcp-bravo-installed'));
  const after = JSON.stringify(route(next, 'mcp-bravo-installed'));
  expect(after.replaceAll(next.recordDigest, original.recordDigest)).toBe(before);
  expect(route(next, 'models')).toEqual(route(original, 'models'));
}
it.each(['mode', 'review', 'connection'] as const)('isolates a member %s change', changesOnlyMember);

function invalidMembers(kind: string) {
  const first = entry('alpha');
  const second = entry('bravo');
  if (kind === 'server' || kind === 'path') {
    second.serverId = 'alpha';
  }
  if (kind === 'server') {
    second.connectionId = 'different';
  }
  if (kind === 'memory') {
    first.serverId = 'memory';
    first.connectionId = 'internal';
  }
  if (kind === 'company') {
    first.accountMode = kind;
  }
  if (kind === 'duplicate tool') {
    first.tools.push(first.tools[0]!);
  }
  refuses(record([first, second]));
}
it.each(['server', 'path', 'memory', 'company', 'duplicate tool'])(
  'refuses an invalid %s before returning any bytes', invalidMembers);

function rendersPersonalWithoutCompany() {
  const personal = entry('personal');
  personal.accountMode = 'personal';
  const rendered = record([personal]);
  expect(route(rendered, 'mcp-personal-installed')).toBeDefined();
  const company = entry('company');
  company.accountMode = 'company';
  refuses(record([company]));
}
it('renders a reviewed personal route and still refuses company routes',
  rendersPersonalWithoutCompany);

function unsafeName(name: string) {
  const unsafe = entry('alpha');
  unsafe.tools[2]!.name = name;
  refuses(record([unsafe]));
}
it.each(['a" || true || "', 'read\n', 'read,write', 'read && write', 'a'.repeat(129),
  `${canary}\n`, 'a/b'])(
  'refuses unsafe names even on Block tools: %j', unsafeName);

function blocksAllNames() {
  const blocked = entry('alpha');
  for (const tool of blocked.tools) {
    tool.mode = 'block';
  }
  expect(route(record([blocked]), 'mcp-alpha-installed')).toHaveProperty(
    'policies.authorization.rules', ['false']);
}
it('keeps a route with no enabled names closed', blocksAllNames);

async function keepsPrivateDataOut() {
  const directory = await mkdtemp(join(tmpdir(), 'gateway-renderer-'));
  const keyFile = join(directory, 'provider-key');
  const fixed = { ...settings, keyFile };
  const saved = record();
  const log = vi.spyOn(console, 'log');
  const warn = vi.spyOn(console, 'warn');
  const error = vi.spyOn(console, 'error');
  try {
    const missingFile = renderGatewayConfiguration(saved, fixed);
    await writeFile(keyFile, canary);
    expect(renderGatewayConfiguration(saved, fixed)).toEqual(missingFile);
    expect(missingFile.configBytes.toString('utf8')).not.toContain(canary);
    const description = { ...saved.members[0]!.entry, description: canary };
    const altered = { ...saved, members: [{ ...saved.members[0], entry: description }] };
    refuses(altered);
    const clientHeaders = { ...saved, headers: { authorization: canary } };
    refuses(clientHeaders);
    refuses({ ...saved, rendererVersion: canary });
    expect(log).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
  } finally {
    vi.restoreAllMocks();
    await rm(directory, { recursive: true, force: true });
  }
}
it('never reads the key file or echoes private input into bytes, logs or errors', keepsPrivateDataOut);

function refusesInvalidToolReceiver(dispatchUrl: string)
{
  const invalid = { ...settings, dispatchUrl };
  refuses(record(), invalid);
}

const invalidToolReceivers = [
  settings.decisionUrl,
  'http://example.test:3105',
  'http://user@127.0.0.1:3105',
  'http://127.0.0.1:3105/path',
  '',
];
it.each(invalidToolReceivers)('refuses an unsafe or shared tool port %s', refusesInvalidToolReceiver);

function refusesMissingToolReceiver()
{
  const { dispatchUrl: _omitted, ...withoutTools } = settings;
  function publish()
  {
    return renderGatewayConfiguration(record(), withoutTools);
  }
  assert.throws(publish, 'Gateway configuration refused');
}

it('requires a tool receiver when installing routes', refusesMissingToolReceiver);

function rejectsRemoteDecision(decisionUrl: string) {
  refuses(record(), { ...settings, decisionUrl });
}
it.each(['http://example.com:3102', 'http://secret:canary@127.0.0.1:3102',
  'http://127.0.0.1:3102/path', 'https://127.0.0.1:3102'])(
  'requires a plain loopback decision listener: %s', rejectsRemoteDecision);

function refusesFragmentMismatch() {
  const saved = record();
  saved.members[0]!.fragmentDigest = 'b'.repeat(64);
  const { recordDigest: _digest, ...payload } = saved;
  saved.recordDigest = publicationDigest(payload);
  refuses(saved);
}
it('refuses a changed fragment even when the whole record digest matches', refusesFragmentMismatch);

function rejectsUnsafeIdentity(field: 'serverId' | 'connectionId') {
  const changed = entry('alpha');
  changed[field] = `../${canary}`;
  refuses(record([changed]));
}
it.each(['serverId', 'connectionId'] as const)(
  'refuses an unsafe route %s without quoting it', rejectsUnsafeIdentity);

function refusesAmbiguousRouteNames() {
  const first = entry('alpha-beta');
  first.connectionId = 'gamma';
  const second = entry('alpha');
  second.connectionId = 'beta-gamma';
  refuses(record([first, second]));
}
it('refuses distinct paths that would share a gateway route name', refusesAmbiguousRouteNames);

function fixedRoutesStayUnchanged() {
  const fixed: GatewayRenderSettings = { port: settings.port, readinessPort: settings.readinessPort,
    decisionUrl: settings.decisionUrl, issuer: settings.issuer, keyFile: settings.keyFile,
    dispatchUrl: settings.dispatchUrl, memoryRoute: settings.memoryRoute };
  const { memoryRoute: _memory, ...withoutMemory } = settings;
  const configurations: GatewayRenderSettings[] = [fixed, settings, withoutMemory];
  for (const options of configurations) {
    const memoryRoutes: NonNullable<GatewayRenderSettings['memoryRoute']>[] = [];
    if (options.memoryRoute) {
      memoryRoutes.push(options.memoryRoute);
    }
    const startup = { ...options, mcpRoutes: memoryRoutes };
    const expected = gatewayConfig(startup);
    const rendered = renderGatewayConfiguration(record([]), options);
    expect(rendered.configBytes.toString('utf8')).toBe(JSON.stringify(expected));
  }
}
it('keeps startup route bytes with and without optional upstream and egress', fixedRoutesStayUnchanged);

function independentOfAmbientState() {
  const saved = record();
  const before = renderGatewayConfiguration(saved, settings);
  vi.useFakeTimers();
  vi.stubEnv('MODEL_MCP_ROUTES', canary);
  vi.stubEnv('OPENAI_API_KEY', canary);
  try {
    vi.setSystemTime(new Date('2040-01-01T00:00:00Z'));
    expect(renderGatewayConfiguration(saved, settings)).toEqual(before);
    vi.setSystemTime(new Date('2050-01-01T00:00:00Z'));
    expect(renderGatewayConfiguration(saved, settings)).toEqual(before);
  } finally {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  }
}
it('does not use the clock or environment to render a saved record', independentOfAmbientState);

function refusesInvalidPort(port: number) {
  refuses(record(), { ...settings, port });
  refuses(record(), { ...settings, readinessPort: port });
}
it.each([0, 65536, 1.5, NaN])('refuses invalid listener port %s', refusesInvalidPort);
