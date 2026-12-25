import assert from 'node:assert/strict';

import Fastify, { type FastifyInstance } from 'fastify';
import { afterEach, beforeEach, it, vi } from 'vitest';
import { memberAuthorisation } from '@opencrane/authz';
import { emptyToolPolicy } from '@opencrane/projections';
import { registrySearchReplySchema } from '@opencrane/protocol-tools-installation';
import { registerIntegrationRoutes } from '../src/integrations/routes.ts';
import { integrationSessionHeaders } from './support/integration-session.ts';
import { testAuthConfig } from '@opencrane/auth/testing/fixtures';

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

function memberId()
{
  return Promise.resolve('admin');
}

function rows()
{
  return Promise.resolve([]);
}

function tools()
{
  return Promise.resolve(emptyToolPolicy());
}

function setup()
{
  app = Fastify();
  const options = { silo: binding.silo, binding, feed: { memberId }, catalogue: { rows, tools } };
  registerIntegrationRoutes(app, config, options);
  check.mockResolvedValue({ status: 'ok', allowed: true });
  const permission = vi.spyOn(access, 'check');
  permission.mockImplementation(check);
  vi.stubGlobal('fetch', registry);
}

async function tearDown()
{
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  registry.mockReset();
  check.mockReset();
  await app.close();
}
beforeEach(setup);
afterEach(tearDown);

type ListedAddress = {
  type: string;
  url?: string;
};

function result(remotes: ListedAddress[], status = 'active', isLatest = true)
{
  const server = { ...sample, remotes, websiteUrl: 'https://unrelated.example.com' };
  const _meta = { 'io.modelcontextprotocol.registry/official': { status, isLatest } };
  return { server, _meta };
}

function remote(url: string)
{
  return { type: 'streamable-http', url };
}

async function search(address = url)
{
  return app.inject({ url: address, headers: headers('admin') });
}

async function checksAccess()
{
  const missing = await app.inject({ url });
  assert.equal(missing.statusCode, 401);
  const wrongOrg = await app.inject({ url, headers: headers('admin', 'other') });
  assert.equal(wrongOrg.statusCode, 403);
  check.mockResolvedValue({ status: 'ok', allowed: false });
  const refused = await search();
  assert.equal(refused.statusCode, 403);
  assert.deepEqual(check.mock.calls.at(-1), ['admin', 'admin']);
  assert.equal(registry.mock.calls.length, 0);
}
it('requires the current admin grant before searching outside the organisation', checksAccess);

async function checksQuery()
{
  const queries = ['', '?search=a', '?search=%20%20', '?search=' + 'x'.repeat(81),
    '?search=first&search=second', '?search=one&extra=two', '?search=name%00hidden'];
  for (const query of queries) {
    const refused = await search(path + query);
    assert.equal(refused.statusCode, 400);
  }
  const post = await app.inject({ method: 'POST', url, headers: headers('admin') });
  assert.equal(post.statusCode, 404);
  assert.equal(registry.mock.calls.length, 0);
}
it('rejects writes and malformed or ambiguous searches before the public request', checksQuery);

async function fetchesPublicMetadata()
{
  const remotes = [remote(locator), remote(locator + '/read')];
  const servers = [result(remotes), result(remotes)];
  registry.mockResolvedValue(Response.json({ servers }));
  const response = await search(path + '?search=tools%26limit%3D1');
  assert.equal(response.statusCode, 200);
  assert.equal(response.headers['cache-control'], 'no-store');
  const resultPage = registrySearchReplySchema.parse(response.json());
  assert.deepEqual(response.json(), resultPage);
  assert.deepEqual(resultPage, { rows: [
    { ...sample, locator }, { ...sample, locator: locator + '/read' },
  ] });
  assert.equal(registry.mock.calls.length, 1);
  const first = registry.mock.calls[0];
  if (!first)
    throw new Error('Expected one registry call');
  const [request, options] = first;
  if (!(request instanceof URL))
    throw new Error('Expected a registry URL');
  const expected = 'https://registry.modelcontextprotocol.io/v0.1/servers';
  assert.equal(request.origin + request.pathname, expected);
  assert.deepEqual(Object.fromEntries(request.searchParams), {
    version: 'latest', search: 'tools&limit=1', limit: '100',
  });
  assert.equal(options?.credentials, 'omit');
  assert.equal(options?.redirect, 'error');
  assert.deepEqual(options?.headers, { accept: 'application/json' });
  assert.ok(options?.signal instanceof AbortSignal);
  assert.equal(options?.body, undefined);
}
it('searches only the registry and returns distinct addresses without sending session data',
  fetchesPublicMetadata);

async function filtersEntries()
{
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
  assert.equal(response.statusCode, 200);
  const resultPage = registrySearchReplySchema.parse(response.json());
  assert.deepEqual(response.json(), resultPage);
  assert.deepEqual(resultPage, { rows: [] });
}
it('excludes inactive, older, unverified and unsuitable remote entries', filtersEntries);

async function limitsRows()
{
  const remotes: ListedAddress[] = [];
  for (let index = 0; index < 25; index++) {
    remotes.push(remote(locator + '/' + index));
  }
  registry.mockResolvedValue(Response.json({ servers: [result(remotes)] }));
  const response = await search();
  const resultPage = registrySearchReplySchema.parse(response.json());
  assert.equal(resultPage.rows.length, 20);
}
it('limits the total even for a single server with many addresses', limitsRows);

async function failsClosed()
{
  const failures = [
    Response.redirect('https://unrelated.example.com'), new Response(null, { status: 429 }),
    Response.json({ unexpected: 'sensitive' }), new Response('<html>unavailable</html>'),
    Response.json({ servers: [], extra: 'x'.repeat(1024 * 1024) }),
  ];
  for (const failure of failures) {
    registry.mockResolvedValueOnce(failure);
    const response = await search();
    assert.equal(response.statusCode, 503);
    assert.deepEqual(response.json(), { status: 'unavailable' });
  }
  registry.mockRejectedValueOnce(new Error('network timeout'));
  const failed = await search();
  assert.equal(failed.statusCode, 503);
}
it('keeps upstream failures and malformed or oversized pages separate from no matches',
  failsClosed);

/** Keep a valid address even when another listing or a neighbouring remote is malformed. */
async function preservesUsableListings()
{
  const first = remote(locator);
  const second = remote(locator + '/next');
  const record = result([first, second]);
  const remotes = [null, first, {}, first, { type: false, url: 3 }, second];
  const server = { ...record.server, remotes };
  const mixed = { ...record, server };
  const tooMany = new Array<ListedAddress>(101);
  const unusable = remote(locator + '/ignored');
  tooMany.fill(unusable);
  const invalid = result(tooMany);
  const servers = [invalid, null, { server: false }, mixed];
  const source = Response.json({ servers });
  registry.mockResolvedValueOnce(source);

  const response = await search();
  assert.equal(response.statusCode, 200);
  const page = registrySearchReplySchema.parse(response.json());
  const expected = [{ ...sample, locator }, { ...sample, locator: second.url }];
  assert.deepEqual(page.rows, expected);
}
it('keeps valid remote addresses in order and ignores an oversized listing',
  preservesUsableListings);

/** Count every listing against the page limit even if a candidate cannot be offered. */
async function limitsCandidates()
{
  const invalid = new Array<null>(99);
  invalid.fill(null);
  const address = remote(locator);
  const listing = result([address]);
  const servers = [...invalid, listing];
  const allowed = Response.json({ servers });
  registry.mockResolvedValueOnce(allowed);
  const response = await search();
  assert.equal(response.statusCode, 200);
  const page = registrySearchReplySchema.parse(response.json());
  const expected = [{ ...sample, locator }];
  assert.deepEqual(page.rows, expected);

  const excessive = Response.json({ servers: [...servers, null] });
  registry.mockResolvedValueOnce(excessive);
  const failure = await search();
  assert.equal(failure.statusCode, 503);
}
it('accepts a hundred registry entries and refuses an oversized page', limitsCandidates);
