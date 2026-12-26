/** @file Check that replay produces the same routes and refuses invalid tool publications. */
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
import {
  prepareGatewayRoutes,
  renderGatewayConfiguration,
} from '../src/gateway/gateway-renderer.ts';
import { publicationDigest } from '@opencrane/tools-review/publication';
import { gatewayConfig, gatewayUsage } from '@opencrane/models/gateway';

type Configuration = ReturnType<typeof gatewayConfigurationSchema.parse>;
type Entry = Configuration['members'][number]['entry'];
// Keep these examples independent of the production policy definitions.
const noAccount = 'none';
const personalAccount = 'personal';
const companyAccount = 'company';
const allowed = 'allow';
const needsApproval = 'ask';
const blockedAccess = 'block';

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

function entry(serverId: string): Entry
{
  return { serverId, connectionId: 'installed', accountMode: noAccount,
    reviewRevision: 7, catalogueDigest: digest, tools: [
      { name: 'read', mode: allowed, revision: digest, reviewDigest: digest },
      { name: 'write', mode: needsApproval, revision: digest, reviewDigest: digest },
      { name: 'delete', mode: blockedAccess, revision: digest, reviewDigest: digest },
    ] };
}
function member(value: Entry)
{
  return { entry: value, changeRef: `publish-${value.serverId}`, sourceSequence: 9,
    fragmentDigest: publicationDigest(value) };
}
function record(entries = [entry('alpha'), entry('bravo')]): Configuration
{
  const members = entries.map(member);
  const saved = { changeRef: 'publish-bravo', generation: 2, rendererVersion: '1', members };
  return gatewayConfigurationSchema.parse({ ...saved, recordDigest: publicationDigest(saved) });
}
function routes(value: Configuration, fixed = settings)
{
  const rendered = renderGatewayConfiguration(value, fixed);
  const json = rendered.configBytes.toString('utf8');
  const parsed = configSchema.parse(JSON.parse(json));
  return parsed.routes;
}
function route(value: Configuration, name: string)
{
  function named(candidate: z.infer<typeof routeSchema>)
{
    return candidate.name === name;
  }
  const configured = routes(value);
  return configured.find(named)!;
}
function refuses(value: EventPayload, fixed = settings)
{
  function render()
{
    return renderGatewayConfiguration(value, fixed);
  }
  assert.throws(render, 'Gateway configuration refused');
  try {
    render();
  } catch (error) {
    assert.notInclude(String(error), canary);
  }
}

function deterministicReplay()
{
  const saved = record();
  const before = structuredClone(saved);
  const wire = JSON.stringify(saved);
  const replayed = gatewayConfigurationSchema.parse(JSON.parse(wire));
  const first = renderGatewayConfiguration(saved, settings);
  const second = renderGatewayConfiguration(replayed, settings);
  assert.isTrue(Buffer.isBuffer(first.configBytes));
  assert.deepEqual(second, first);
  assert.deepEqual(renderGatewayConfiguration(saved, settings), first);
  const hash = createHash('sha256');
  hash.update(first.configBytes);
  assert.strictEqual(first.configDigest, hash.digest('hex'));
  assert.deepEqual(saved, before);
  const corrupt = { ...saved, recordDigest: 'b'.repeat(64) };
  refuses(corrupt);
}
it('renders identical bytes and their SHA-256 from a saved or replayed record', deterministicReplay);

function preparedBytes()
{
  const saved = record();
  const prepared = prepareGatewayRoutes(saved, settings);
  const rendered = renderGatewayConfiguration(saved, settings);
  const bytes = Buffer.from(JSON.stringify(prepared.config), 'utf8');
  assert.deepEqual(bytes, rendered.configBytes);
  assert.strictEqual(prepared.configDigest, rendered.configDigest);
  assert.deepEqual(Object.keys(rendered), ['configBytes', 'configDigest']);
}
it('delivers the exact routes covered by the saved digest before adding control', preparedBytes);

function completeRoutes()
{
  const saved = record();
  const renderedRoutes = routes(saved);
  assert.lengthOf(renderedRoutes, 10);
  const egress = expect(route(saved, 'egress-capability'));
  egress.toMatchObject({
    matches: [{ path: { exact: '/egress/capability' }, method: 'POST' }],
    policies: { jwtAuth: { audiences: ['agentgateway'] } },
    backends: [{ host: '127.0.0.1:3104' }],
  });
  const models = expect(route(saved, 'models'));
  models.toMatchObject({
    matches: [{ path: { exact: '/v1/responses' }, method: 'POST' }],
    backends: [{ policies: { backendAuth: { key: { file: settings.keyFile } } } }],
  });
  const memory = route(saved, 'mcp-memory-internal');
  assert.notNestedProperty(memory, 'policies.authorization');
  assert.nestedPropertyVal(memory, 'policies.extAuthz.host', '127.0.0.1:3102');
  assert.nestedPropertyVal(memory, 'backends[0].host', '127.0.0.1:3105');
  for (const serverId of ['alpha', 'bravo']) {
    const path = `/mcp/${serverId}/installed`;
    const reviewed = expect(route(saved, `mcp-${serverId}-installed`));
    reviewed.toMatchObject({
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

const failedRequest = 'error';
const rejectedToken = 'jwt_failed';
const unconfirmedUsage = 'unknown';
const missingObservation = 'observation_missing';

/** Charge only the model route and keep the cause of a failed authentication check. */
function accountsForModelRequests()
{
  const prefix = 'route=default/personal-model http.status=';
  for (const status of [200, 403, 404, 409, 503])
    assert.isUndefined(gatewayUsage(prefix + status));
  const denied = expect(gatewayUsage(prefix + 401));
  denied.toMatchObject({ outcome: failedRequest, reason: rejectedToken });
  const incomplete = expect(gatewayUsage('route=default/models http.status=200'));
  incomplete.toMatchObject({ outcome: unconfirmedUsage, reason: missingObservation });
}

it('keeps personal replies out of paid usage and retains gateway authentication failures',
  accountsForModelRequests);

const modeChange = 'mode';
const reviewChange = 'review';
const connectionChange = 'connection';
const memberChanges = [modeChange, reviewChange, connectionChange] as const;

function changesOnlyMember(field: (typeof memberChanges)[number])
{
  const original = record();
  const changed = entry('alpha');
  if (field === modeChange) {
    changed.tools[0]!.mode = blockedAccess;
  }
  if (field === reviewChange) {
    changed.reviewRevision++;
  }
  if (field === connectionChange) {
    changed.connectionId = 'replacement';
  }
  const next = record([changed, entry('bravo')]);
  const first = renderGatewayConfiguration(original, settings);
  const second = renderGatewayConfiguration(next, settings);
  assert.notStrictEqual(second.configDigest, first.configDigest);
  const changedName = `mcp-alpha-${changed.connectionId}`;
  assert.notDeepEqual(route(next, changedName), route(original, 'mcp-alpha-installed'));
  // Keep other routes identical apart from the digest of the complete record they carry.
  const before = JSON.stringify(route(original, 'mcp-bravo-installed'));
  const after = JSON.stringify(route(next, 'mcp-bravo-installed'));
  const unchanged = after.replaceAll(next.recordDigest, original.recordDigest);
  assert.strictEqual(unchanged, before);
  assert.deepEqual(route(next, 'models'), route(original, 'models'));
}
it.each(memberChanges)('isolates a member %s change', changesOnlyMember);

const repeatedServer = 'server';
const repeatedPath = 'path';
const builtInMemory = 'memory';
const repeatedTool = 'duplicate tool';
const invalidEntries = [
  repeatedServer, repeatedPath, builtInMemory, companyAccount, repeatedTool,
] as const;

function invalidMembers(kind: (typeof invalidEntries)[number])
{
  const first = entry('alpha');
  const second = entry('bravo');
  if (kind === repeatedServer || kind === repeatedPath) {
    second.serverId = 'alpha';
  }
  if (kind === repeatedServer) {
    second.connectionId = 'different';
  }
  if (kind === builtInMemory) {
    first.serverId = 'memory';
    first.connectionId = 'internal';
  }
  if (kind === companyAccount) {
    first.accountMode = kind;
  }
  if (kind === repeatedTool) {
    first.tools.push(first.tools[0]!);
  }
  refuses(record([first, second]));
}
it.each(invalidEntries)(
  'refuses an invalid %s before returning any bytes', invalidMembers);

function rendersPersonalWithoutCompany()
{
  const personal = entry('personal');
  personal.accountMode = personalAccount;
  const rendered = record([personal]);
  assert.isDefined(route(rendered, 'mcp-personal-installed'));
  const company = entry('company');
  company.accountMode = companyAccount;
  refuses(record([company]));
}
it('renders a reviewed personal route and still refuses company routes',
  rendersPersonalWithoutCompany);

function unsafeName(name: string)
{
  const unsafe = entry('alpha');
  unsafe.tools[2]!.name = name;
  refuses(record([unsafe]));
}
it.each(['a" || true || "', 'read\n', 'read,write', 'read && write', 'a'.repeat(129),
  `${canary}\n`, 'a/b'])(
  'refuses unsafe names even on Block tools: %j', unsafeName);

function blocksAllNames()
{
  const blocked = entry('alpha');
  for (const tool of blocked.tools) {
    tool.mode = blockedAccess;
  }
  const closed = expect(route(record([blocked]), 'mcp-alpha-installed'));
  closed.toHaveProperty(
    'policies.authorization.rules', ['false']);
}
it('keeps a route with no enabled names closed', blocksAllNames);

async function keepsPrivateDataOut()
{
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
    assert.deepEqual(renderGatewayConfiguration(saved, fixed), missingFile);
    assert.notInclude(missingFile.configBytes.toString('utf8'), canary);
    const description = { ...saved.members[0]!.entry, description: canary };
    const altered = { ...saved, members: [{ ...saved.members[0], entry: description }] };
    refuses(altered);
    const clientHeaders = { ...saved, headers: { authorization: canary } };
    refuses(clientHeaders);
    refuses({ ...saved, rendererVersion: canary });
    assert.isEmpty(log.mock.calls);
    assert.isEmpty(warn.mock.calls);
    assert.isEmpty(error.mock.calls);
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

function rejectsRemoteDecision(decisionUrl: string)
{
  refuses(record(), { ...settings, decisionUrl });
}
it.each(['http://example.com:3102', 'http://secret:canary@127.0.0.1:3102',
  'http://127.0.0.1:3102/path', 'https://127.0.0.1:3102'])(
  'requires a plain loopback decision listener: %s', rejectsRemoteDecision);

function refusesFragmentMismatch()
{
  const saved = record();
  saved.members[0]!.fragmentDigest = 'b'.repeat(64);
  const { recordDigest: _digest, ...payload } = saved;
  saved.recordDigest = publicationDigest(payload);
  refuses(saved);
}
it('refuses a changed fragment even when the whole record digest matches', refusesFragmentMismatch);

const identityFields = ['serverId', 'connectionId'] as const;

function rejectsUnsafeIdentity(field: (typeof identityFields)[number])
{
  const changed = entry('alpha');
  changed[field] = `../${canary}`;
  refuses(record([changed]));
}
it.each(identityFields)(
  'refuses an unsafe route %s without quoting it', rejectsUnsafeIdentity);

function refusesAmbiguousRouteNames()
{
  const first = entry('alpha-beta');
  first.connectionId = 'gamma';
  const second = entry('alpha');
  second.connectionId = 'beta-gamma';
  refuses(record([first, second]));
}
it('refuses distinct paths that would share a gateway route name', refusesAmbiguousRouteNames);

function fixedRoutesStayUnchanged()
{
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
    const expectedBytes = JSON.stringify(expected);
    assert.strictEqual(rendered.configBytes.toString('utf8'), expectedBytes);
  }
}
it('keeps startup route bytes with and without optional upstream and egress', fixedRoutesStayUnchanged);

function independentOfAmbientState()
{
  const saved = record();
  const before = renderGatewayConfiguration(saved, settings);
  vi.useFakeTimers();
  vi.stubEnv('MODEL_MCP_ROUTES', canary);
  vi.stubEnv('OPENAI_API_KEY', canary);
  try {
    vi.setSystemTime(new Date('2040-01-01T00:00:00Z'));
    assert.deepEqual(renderGatewayConfiguration(saved, settings), before);
    vi.setSystemTime(new Date('2050-01-01T00:00:00Z'));
    assert.deepEqual(renderGatewayConfiguration(saved, settings), before);
  } finally {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  }
}
it('does not use the clock or environment to render a saved record', independentOfAmbientState);

function refusesInvalidPort(port: number)
{
  refuses(record(), { ...settings, port });
  refuses(record(), { ...settings, readinessPort: port });
}
it.each([0, 65536, 1.5, NaN])('refuses invalid listener port %s', refusesInvalidPort);
