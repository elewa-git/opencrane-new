/** @file Exercise the service rules against real TypeScript syntax, including aliases. */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { inspectArchitecture } from './architecture.mjs';

function violations(source, path = 'apps/server/src/routes.ts')
{
  const tree = new Map([
    ['libs/models/main/package.json', '{}'],
    ['libs/tools/catalogue/package.json', '{}'],
    ['libs/tools/discovery/package.json', '{}'],
    ['libs/tools/remote/package.json', '{}'],
    [path, source],
  ]);
  const rules = [];
  for (const issue of inspectArchitecture(tree))
    rules.push(issue.rule);
  return rules;
}

function privateClients()
{
  const source = [
    "const url = process.env['MODEL_DECISION_URL'];",
    "const endpoint = settings.decisionUrl + '/providers/verify';",
    'const send = globalThis.fetch;',
    'await send(endpoint, request);',
    'await fetch(`${options.childStartUrl}/child-start`, request);',
    "await fetch('/api/people');",
  ].join('\n');
  assert.deepEqual(violations(source), ['approver-address', 'approver-client', 'approver-client']);
  assert.deepEqual(violations(source, 'apps/agent-gateway/src/main.ts'), []);
  assert.deepEqual(violations(source, 'apps/server/test/request.test.ts'), []);
}

test('send permission checks only through Agent Gateway', privateClients);

function serviceOwners()
{
  const writer = "import { BudgetActor as Writer } from '@opencrane/models'; new Writer(store);";
  const launcher = "import * as api from '@opencrane/models'; api.startGateway(options);";
  const handler = "import { decisionHandler } from '@opencrane/models'; decisionHandler(actor);";
  assert.deepEqual(violations(writer), ['budget-writer']);
  assert.deepEqual(violations(launcher), ['gateway-start']);
  assert.deepEqual(violations(handler), ['approver-handler']);
  assert.deepEqual(violations(writer, 'apps/budget/src/main.ts'), []);
  assert.deepEqual(violations(launcher, 'apps/agent-gateway/src/main.ts'), []);
  assert.deepEqual(violations(handler, 'apps/approver/src/main.ts'), []);
  assert.deepEqual(violations("import type { BudgetActor } from '@opencrane/models';"), []);
}

test('keep each service launch in its own application', serviceOwners);

function writerAliases()
{
  const source = [
    "import { BudgetActor } from '../../../libs/models/main/src/index.ts';",
    "import * as models from '@opencrane/models';",
    'const { BudgetActor: Writer } = models;',
    'const BoundWriter = Writer.bind(null, store);',
    'new BudgetActor(store, silo);',
    'new Writer(store, silo);',
    'new BoundWriter(silo);',
  ].join('\n');
  assert.deepEqual(violations(source), ['budget-writer', 'budget-writer', 'budget-writer']);
  assert.deepEqual(violations(source, 'apps/budget/src/main.ts'), []);
  const unrelated = [
    "import { BudgetActor } from '../../../libs/other/main/src/index.ts';",
    "import * as models from '@opencrane/models';",
    'const { BudgetActor: Writer } = models;',
    'const bound = Writer.bind(null, store);',
    'new BudgetActor();',
    'function local(Writer) { new Writer(); }',
  ].join('\n');
  assert.deepEqual(violations(unrelated), []);
}

test('recognise writer construction through relative imports and aliases', writerAliases);

function dispatch()
{
  const source = [
    "import { mcpDispatch as execute } from './mcp-dispatch.ts';",
    "import { prepareRoutineDispatch } from './routine-dispatch.ts';",
    'execute(context);',
    'prepareRoutineDispatch(actor, claims);',
  ].join('\n');
  const path = 'libs/models/main/src/decision.ts';
  assert.deepEqual(violations(source, path), ['mcp-dispatch', 'routine-dispatch']);
  assert.deepEqual(violations(source, 'apps/agent-gateway/src/main.ts'), ['routine-dispatch']);
  const payload = "const body = { method: 'tools/call', params };";
  assert.deepEqual(violations(payload), ['mcp-call']);
  assert.deepEqual(violations(payload, 'apps/computer/src/gateway/mcp-proxy.ts'), []);
  assert.deepEqual(violations("if (input.method === 'tools/call') handle(input);"), []);
}

test('distinguish initiating a tool call from receiving one', dispatch);

function discoveryRequests()
{
  const source = [
    "const method = 'tools/list';",
    "const discover = { method: 'server/discover' };",
    "const list = { method };",
    "if (incoming.method === 'tools/list') respond();",
    "const schema = z.object({ method: z.literal('server/discover') });",
  ].join('\n');
  assert.deepEqual(violations(source), ['mcp-discovery-request', 'mcp-discovery-request']);
  assert.deepEqual(violations(source, 'apps/agent-gateway/src/tools.ts'), []);
  assert.deepEqual(violations(source, 'apps/computer/src/client.ts'), []);
}

test('distinguish outgoing discovery and list messages from incoming method checks', discoveryRequests);

function catalogueClients()
{
  const source = [
    "import { remoteRequest as discover } from '@opencrane/tools';",
    "import * as catalogue from '@opencrane/tools-catalogue/remote';",
    "import { remoteRequest } from '@other/remote';",
    'const request = discover;',
    'request(host, command.method);',
    'catalogue.remoteRequest(host, next);',
    'remoteRequest(host, other);',
    'function unrelated(discover) { discover(); }',
  ].join('\n');
  const route = 'mcp-discovery-client';
  assert.deepEqual(violations(source), [route, route]);
  assert.deepEqual(violations(source, 'apps/agent-gateway/src/tools.ts'), []);
  assert.deepEqual(violations(source, 'apps/computer/src/client.ts'), [route, route]);
  const local = [
    "import { remoteRequest } from './remote.ts';",
    'remoteRequest(host, method);',
  ].join('\n');
  assert.deepEqual(violations(local, 'libs/tools/catalogue/src/watch.ts'), [route]);
  assert.deepEqual(violations(local), []);
}

test('track the remote catalogue client even when its method comes from a command', catalogueClients);

/** Preserve the discovery route check when callers load the dedicated client package. */
function directDiscoveryCalls()
{
  const route = 'mcp-discovery-client';
  const caller = 'apps/server/src/discovery.ts';
  const source = [
    "import { remoteRequest as discover } from '@opencrane/tools-discovery/remote';",
    "import * as remote from '@opencrane/tools-discovery/remote';",
    'discover(host, method);',
    'remote.remoteRequest(host, command);',
    'function separate(discover) { discover(host, method); }',
  ].join('\n');
  const local = [
    "import { remoteRequest } from './remote.ts';",
    'remoteRequest(host, method);',
  ].join('\n');
  assert.deepEqual(violations(source, caller), [route, route]);
  assert.deepEqual(violations(source, 'apps/agent-gateway/src/client.ts'), []);
  assert.deepEqual(violations(local, 'libs/tools/discovery/src/read.ts'), [route]);
  assert.deepEqual(violations(local, 'libs/tools/remote/src/read.ts'), []);
}

test('track direct, renamed and local calls to the discovery client', directDiscoveryCalls);

function computedMethods()
{
  const source = [
    "const key = 'method';",
    "const value = 'tools/call';",
    "const first = { ['method']: 'tools/call' };",
    'const second = { [key]: value };',
    "const example = { ['description']: value };",
    'function preview(key) { return { [key]: value }; }',
    'if (event[key] === value) handle(event);',
  ].join('\n');
  assert.deepEqual(violations(source), ['mcp-call', 'mcp-call']);
  assert.deepEqual(violations(source, 'apps/computer/src/gateway/mcp-proxy.ts'), []);
}

test('identify only proven MCP method fields in computed properties', computedMethods);

function indirectImports()
{
  const source = [
    "const { BudgetActor: Writer } = await import('@opencrane/models');",
    'new Writer(store);',
    "const models = await import('@opencrane/models');",
    'models.decisionHandler(settings);',
  ].join('\n');
  assert.deepEqual(violations(source), ['budget-writer', 'approver-handler']);
}

test('resolve dynamic imports with named and namespace bindings', indirectImports);

function privateConstants()
{
  const source = [
    'const host = process.env.MODEL_DECISION_URL;',
    'const url = new URL("/check", host);',
    'fetch(url);',
    "const method = 'tools/call';",
    'const body = { method };',
    "const alias = 'tools/call';",
    'const second = { method: alias };',
  ].join('\n');
  assert.deepEqual(violations(source),
    ['approver-address', 'approver-client', 'mcp-call', 'mcp-call']);
}

test('recognise private addresses and tool calls passed through constants', privateConstants);

function privateUrlAliases()
{
  const source = [
    'const { decisionUrl: url } = settings;',
    "await fetch(url + '/child-start', request);",
    "const endpoint = new URL('/child-start', settings.decisionUrl);",
    'await fetch(endpoint.href, request);',
    "function start({ childStartUrl: location }) { return fetch(location); }",
    "function visit({ profileUrl: location }) { return fetch(location); }",
    "const book = new URL('/child-start', settings.publicUrl);",
    'fetch(book.href);',
  ].join('\n');
  assert.deepEqual(violations(source), ['approver-client', 'approver-client', 'approver-client']);
  assert.deepEqual(violations(source, 'apps/agent-gateway/src/main.ts'), []);
}

test('follow private addresses through renamed fields and URL objects', privateUrlAliases);

function privateEndpoints()
{
  const requests = [
    "fetch('http://127.0.0.1:43001/child-start');",
    "fetch('http://server:43001/maintenance/prepare');",
    "const base = 'http://127.0.0.1:43001';",
    "fetch(new URL('/providers/verify', base).href);",
    "fetch(base + '/settle');",
    'fetch(`${base}/authorize/mcp/abc/def`);',
  ].join('\n');
  const client = 'approver-client';
  assert.deepEqual(violations(requests), [client, client, client, client, client]);
  assert.deepEqual(violations(requests, 'apps/agent-gateway/src/main.ts'), []);
  const ordinary = [
    "fetch('http://127.0.0.1:43001/health');",
    "fetch('http://127.0.0.1:43001/child-startup');",
    "fetch('http://127.0.0.1:43002/child-start');",
    "fetch('http://other:43001/settle');",
    "fetch('/providers/verify');",
  ].join('\n');
  assert.deepEqual(violations(ordinary), []);
}

test('match literal addresses only on the private hosts and routes', privateEndpoints);
