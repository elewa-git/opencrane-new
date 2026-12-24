/** @file Exercise the service rules against real TypeScript syntax, including aliases. */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { inspectArchitecture } from './architecture.mjs';

function violations(source, path = 'apps/server/src/routes.ts')
{
  const tree = new Map([
    ['libs/models/main/package.json', '{}'],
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
  assert.deepEqual(violations(payload, 'apps/computer/src/mcp-proxy.ts'), []);
  assert.deepEqual(violations("if (input.method === 'tools/call') handle(input);"), []);
}

test('distinguish initiating a tool call from receiving one', dispatch);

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
