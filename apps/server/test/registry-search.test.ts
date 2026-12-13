import Fastify, { type FastifyInstance } from 'fastify';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { memberAuthorisation } from '@opencrane/authz';
import { emptyToolPolicy } from '@opencrane/projections';
import { registerIntegrationRoutes } from '../src/integrations/routes.ts';
import { integrationSessionHeaders } from './support/integration-session.ts';
import { testAuthConfig } from './support/test-auth-config.ts';

const config = { ...testAuthConfig(), expectedOrgId: 'org-acme' };
const headers = integrationSessionHeaders(config);
const binding = { silo: 'test', apiUrl: 'https://fga.example.test',
  storeId: '01H0K101HNEBN0789V8PZXNKG4', authorizationModelId: '01H0K101HNEBN0789V8PZXNKG5' };
const access = memberAuthorisation(binding);
const registry = vi.fn<typeof fetch>();
const check = vi.fn<typeof access.check>();
const path = '/api/org/integrations/registry';
const url = path + '?search=exam';
const locator = 'https://tools.example.com/mcp';
const sample = { name: 'com.example/tools', description: 'Find records', version: '1.2.3' };
let app: FastifyInstance;

function memberId() {
  return Promise.resolve('admin');
}
function rows() {
  return Promise.resolve([]);
}
function tools() {
  return Promise.resolve(emptyToolPolicy());
}
function setup() {
  app = Fastify();
  const options = { silo: binding.silo, binding, feed: { memberId }, catalogue: { rows, tools } };
  registerIntegrationRoutes(app, config, options);
  check.mockResolvedValue({ status: 'ok', allowed: true });
  vi.spyOn(access, 'check').mockImplementation(check);
  vi.stubGlobal('fetch', registry);
}
async function tearDown() {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  registry.mockReset();
  check.mockReset();
  await app.close();
}
beforeEach(setup);
afterEach(tearDown);

function result(remotes: unknown[], status = 'active', isLatest = true) {
  const server = { ...sample, remotes, websiteUrl: 'https://unrelated.example.com' };
  const _meta = { 'io.modelcontextprotocol.registry/official': { status, isLatest } };
  return { server, _meta };
}

function remote(url: string) {
  return { type: 'streamable-http', url };
}

async function search(address = url) {
  return app.inject({ url: address, headers: headers('admin') });
}

async function checksAccess() {
  const missing = await app.inject({ url });
  expect(missing.statusCode).toBe(401);
  const wrongOrg = await app.inject({ url, headers: headers('admin', 'other') });
  expect(wrongOrg.statusCode).toBe(403);
  check.mockResolvedValue({ status: 'ok', allowed: false });
  expect((await search()).statusCode).toBe(403);
  expect(check).toHaveBeenCalledWith('admin', 'admin');
  expect(registry).not.toHaveBeenCalled();
}
it('requires the current admin grant before searching outside the organisation', checksAccess);

async function checksQuery() {
  const queries = ['', '?search=a', '?search=%20%20', '?search=' + 'x'.repeat(81),
    '?search=first&search=second', '?search=one&extra=two', '?search=name%00hidden'];
  for (const query of queries) {
    expect((await search(path + query)).statusCode).toBe(400);
  }
  const post = await app.inject({ method: 'POST', url, headers: headers('admin') });
  expect(post.statusCode).toBe(404);
  expect(registry).not.toHaveBeenCalled();
}
it('rejects writes and malformed or ambiguous searches before the public request', checksQuery);

async function fetchesPublicMetadata() {
  const remotes = [remote(locator), remote(locator + '/read')];
  const servers = [result(remotes), result(remotes)];
  registry.mockResolvedValue(Response.json({ servers }));
  const response = await search(path + '?search=tools%26limit%3D1');
  expect(response.statusCode).toBe(200);
  expect(response.headers['cache-control']).toBe('no-store');
  expect(response.json()).toEqual({ rows: [
    { ...sample, locator }, { ...sample, locator: locator + '/read' },
  ] });
  expect(registry).toHaveBeenCalledOnce();
  const [request, options] = registry.mock.calls[0]!;
  if (!(request instanceof URL)) throw new Error('Expected a registry URL');
  const target = request;
  expect(target.origin + target.pathname).toBe('https://registry.modelcontextprotocol.io/v0.1/servers');
  expect(Object.fromEntries(target.searchParams)).toEqual({
    version: 'latest', search: 'tools&limit=1', limit: '100',
  });
  expect(options).toMatchObject({ credentials: 'omit', redirect: 'error' });
  expect(options?.headers).toEqual({ accept: 'application/json' });
  expect(options?.signal).toBeInstanceOf(AbortSignal);
  expect(options?.body).toBeUndefined();
}
it('searches only the registry and returns distinct addresses without sending session data',
  fetchesPublicMetadata);

async function filtersEntries() {
  const unsuitable = ['http://example.com', 'https://127.0.0.1/mcp', 'https://localhost/mcp',
    'https://api.example.com/{user}', 'https://{user}.example.com/mcp', 'https://site.local',
    'https://tools.example.com/mcp?token=value', 'https://token@tools.example.com/mcp',
    'https://tools.example.com/mcp#fragment'];
  const endpoints = unsuitable.map(remote);
  const remotes = [remote(locator)];
  const servers = [null, result(remotes, 'deprecated'), result(remotes, 'deleted'),
    result(remotes, 'active', false), { server: { ...sample, remotes } },
    result([...endpoints, { type: 'sse', url: locator }, { type: 'stdio' }])];
  registry.mockResolvedValue(Response.json({ servers }));
  const response = await search();
  expect(response.statusCode).toBe(200);
  expect(response.json()).toEqual({ rows: [] });
}
it('excludes inactive, older, unverified and unsuitable remote entries', filtersEntries);

async function limitsRows() {
  const remotes = [];
  for (let index = 0; index < 25; index++) {
    remotes.push(remote(locator + '/' + index));
  }
  registry.mockResolvedValue(Response.json({ servers: [result(remotes)] }));
  const response = await search();
  expect(response.json<{ rows: unknown[] }>().rows).toHaveLength(20);
}
it('limits the total even for a single server with many addresses', limitsRows);

async function failsClosed() {
  const failures = [
    Response.redirect('https://unrelated.example.com'), new Response(null, { status: 429 }),
    Response.json({ unexpected: 'sensitive' }), new Response('<html>unavailable</html>'),
    Response.json({ servers: [], extra: 'x'.repeat(1024 * 1024) }),
  ];
  for (const failure of failures) {
    registry.mockResolvedValueOnce(failure);
    const response = await search();
    expect(response.statusCode).toBe(503);
    expect(response.json()).toEqual({ status: 'unavailable' });
  }
  registry.mockRejectedValueOnce(new Error('network timeout'));
  expect((await search()).statusCode).toBe(503);
}
it('keeps upstream failures and malformed or oversized pages separate from no matches',
  failsClosed);
