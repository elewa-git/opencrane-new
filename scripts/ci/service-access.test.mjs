/** @file Exercise the service rules against real TypeScript syntax, including aliases. */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { inspectArchitecture } from './architecture.mjs';

const permissionPaths = [
  'libs/models/decisions/contracts/src/decision-listener.types.ts',
  'libs/models/decisions/handler/src/decision.ts',
  'libs/models/decisions/activity/src/decision-activity.ts',
  'libs/models/decisions/egress/src/egress-admission.ts',
  'libs/models/decisions/internal-routes/src/decision-internal.ts',
  'libs/models/decisions/memory/src/memory-context.ts',
  'libs/models/decisions/model-admission/src/decision-context.ts',
  'libs/models/decisions/native-delegation/src/native-call-check.ts',
  'libs/models/decisions/refusals/src/decision-refusal.ts',
  'libs/models/decisions/retries/src/call-retry.ts',
  'libs/models/decisions/tool-preparation/src/tool-authority.ts',
  'libs/models/decisions/turn-claims/src/turn-allocation.ts',
  'libs/models/providers/policy/src/decision-provider.ts',
  'libs/tools/approval-decisions/src/approvals.ts',
  'libs/tools/personal-permissions/src/tool-permissions.ts',
  'libs/models/decisions/turn-claims/src/decision-turn-token.ts',
  'libs/models/decisions/turn-claims/src/decision-context.types.ts',
];

function violations(source, path = 'apps/server/src/routes.ts')
{
  // A declared dependency must still obey the restrictions on who can load it.
  const permissions = {
    dependencies: {
      '@opencrane/authz': '0.1.0',
      '@opencrane/authz-turns': '0.1.0',
      '@opencrane/events-routines-records': '0.1.0',
      '@opencrane/routines': '0.1.0',
      '@opencrane/routines-schedule': '0.1.0',
    },
  };
  const tree = new Map([
    ['libs/authz/main/package.json', '{}'],
    ['libs/authz/turns/package.json', JSON.stringify({ dependencies: { '@opencrane/authz': '0.1.0' } })],
    ['libs/budgets/writer/package.json', '{}'],
    ['libs/handlers/main/package.json', '{}'],
    ['libs/handlers/selection/package.json', '{}'],
    ['libs/memory/preparation/package.json', '{}'],
    ['libs/models/main/package.json', JSON.stringify(permissions)],
    ['libs/tools/catalogue/package.json', '{}'],
    ['libs/tools/catalogue/main/package.json', '{}'],
    ['libs/tools/discovery/package.json', '{}'],
    ['libs/tools/dispatch/package.json', '{}'],
    ['libs/tools/remote/package.json', '{}'],
    [path, source],
  ]);
  if (permissionPaths.includes(path))
  {
    const [folder] = path.split('/src/');
    tree.set(folder + '/package.json', JSON.stringify(permissions));
  }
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

/** Restrict the direct service exports as well as their original package names. */
function directServiceOwners()
{
  const check = "import { decisionHandler } from '@opencrane/models-decisions-handler';";
  const receive = "import { gatewayCommands } from '@opencrane/models-gateway-service-commands';";
  const handler = check + ' decisionHandler(actor);';
  const receiver = receive + ' gatewayCommands(options);';
  const gateway = 'apps/agent-gateway/src/commands/listener.ts';
  const approver = 'apps/approver/src/main.ts';
  assert.deepEqual(violations(handler, gateway), ['approver-handler']);
  assert.deepEqual(violations(handler, approver), []);
  assert.deepEqual(violations(receiver, approver), ['command-receiver']);
  assert.deepEqual(violations(receiver, gateway), []);
}

test('keep the decision handler and signed command receiver in their owners', directServiceOwners);

/** Check the direct writer export, including aliases, without blocking type-only consumers. */
function budgetWriterOwner()
{
  const source = [
    "import { BudgetActor as Writer } from '@opencrane/budgets-actor';",
    "import * as budget from '@opencrane/budgets-actor';",
    'new Writer(store, silo);',
    'new budget.BudgetActor(store, silo);',
  ].join('\n');
  assert.deepEqual(violations(source), ['budget-writer', 'budget-writer']);
  assert.deepEqual(violations(source, 'apps/budget/src/main.ts'), []);
  assert.deepEqual(violations("import type { BudgetActor } from '@opencrane/budgets-actor';"), []);
  assert.deepEqual(violations("import { BudgetActor } from 'other'; new BudgetActor();"), []);
}

test('only Budget constructs a writer from the dedicated actor library', budgetWriterOwner);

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
  assert.deepEqual(violations(source, path), [
    'approver-routines', 'mcp-dispatch', 'routine-dispatch',
  ]);
  assert.deepEqual(violations(source, 'apps/agent-gateway/src/main.ts'), ['routine-dispatch']);
  const sender = "import { mcpDispatch } from '@opencrane/tools-mcp-sender'; mcpDispatch(actor);";
  assert.deepEqual(violations(sender, 'apps/agent-gateway/src/tool-listener.ts'), []);
  for (const app of ['admin-api', 'approver', 'budget', 'server'])
    assert.ok(violations(sender, 'apps/' + app + '/src/main.ts').includes('mcp-dispatch'), app);
  const payload = "const body = { method: 'tools/call', params };";
  assert.deepEqual(violations(payload), ['mcp-call']);
  assert.deepEqual(violations(payload, 'apps/computer/src/gateway/mcp-proxy.ts'), []);
  assert.deepEqual(violations("if (input.method === 'tools/call') handle(input);"), []);
}

test('distinguish initiating a tool call from receiving one', dispatch);

function importedToolMethod()
{
  const source = [
    "import { toolCallMethod as invoke } from '@opencrane/protocol-tools-requests/call';",
    "import * as request from '@opencrane/protocol-tools-requests/call';",
    "import { toolCallMethod } from './local.ts';",
    'const first = { method: invoke, params };',
    'const second = { method: request.toolCallMethod, params };',
    'const method = invoke;',
    'const third = { method, params };',
    'const unrelated = { method: toolCallMethod, params };',
    'if (input.method === invoke) handle(input);',
  ].join('\n');
  assert.deepEqual(violations(source), ['mcp-call', 'mcp-call', 'mcp-call']);
  assert.deepEqual(violations(source, 'apps/agent-gateway/src/main.ts'), []);
}

test('check tool requests that use the protocol method or an alias', importedToolMethod);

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
  assert.deepEqual(violations(local, 'libs/tools/catalogue/main/src/watch.ts'), [route]);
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
    "fetch(base + '/budgets');",
    'fetch(`${base}/authorize/mcp/abc/def`);',
  ].join('\n');
  const client = 'approver-client';
  const retired = 'retired-maintenance-route';
  assert.deepEqual(violations(requests), [client, retired, client, client, client]);
  assert.deepEqual(violations(requests, 'apps/agent-gateway/src/main.ts'), [retired]);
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

const worker = 'apps/ops/src/worker.ts';
const subscriptions = 'libs/handlers/selection/src/dispatcher-handlers.ts';
const formerSubscriptions = 'libs/handlers/main/src/dispatcher/dispatcher-handlers.ts';
const reaction = 'libs/budgets/writer/src/settlement-handler.ts';
const listener = 'apps/budget/src/settlement.ts';
const gateway = 'apps/agent-gateway/src/main.ts';

function dispatchOnly(statement)
{
  return 'if (mode === WorkerMode.Dispatcher) { ' + statement + ' }';
}

function settlementSettings()
{
  const address = 'settlement-address';
  const read = "const url = process.env['BUDGET_SETTLEMENT_URL']?.trim();";
  const select = 'function dispatcherHandlerNames(env) { return env.BUDGET_SETTLEMENT_URL; }';
  const other = 'function other({ BUDGET_SETTLEMENT_URL: endpoint }) { return endpoint; }';
  assert.deepEqual(violations(dispatchOnly(read), worker), []);
  assert.deepEqual(violations(read, worker), [address]);
  const routine = 'if (mode === WorkerMode.Routines) { ' + read + ' }';
  assert.deepEqual(violations(routine, worker), [address]);
  assert.deepEqual(violations(select, subscriptions), []);
  assert.deepEqual(violations(select, formerSubscriptions), [address]);
  assert.deepEqual(violations(other, subscriptions), [address]);
  assert.deepEqual(violations(select, worker), [address]);
  assert.deepEqual(violations(read, subscriptions), [address]);
  assert.deepEqual(violations(read, reaction), [address]);
  assert.deepEqual(violations(read + select + other, gateway), [address, address, address]);
  assert.deepEqual(violations(dispatchOnly(read + 'fetch(url);'), worker), ['settlement-client']);
}

test('only dispatch setup and handler selection read the Budget address', settlementSettings);

function settlementClients()
{
  const client = 'settlement-client';
  const source = [
    "const start = 'http://server:43005';",
    "fetch(new URL('/computer-lost', start).href);",
    "fetch('http://127.0.0.1:43005/settle');",
    "fetch('http://127.0.0.1:25115/settle');",
    "fetch('http://127.0.0.1:25215/computer-lost');",
    "const { budgetUrl: payment } = settings;",
    "const post = globalThis.fetch;",
    "post(payment + path);",
    "fetch('http://other:43005/settle');",
    "fetch('http://server:43005/health');",
  ].join('\n');
  const expected = [client, client, client, client, client];
  assert.deepEqual(violations(source), expected);
  assert.deepEqual(violations(source, gateway), expected);
  assert.deepEqual(violations(source, reaction), expected);
  const handler = [
    'function settlementHandler(budgetUrl) {',
    '  function settleBudget() { return fetch(`${budgetUrl}${path}`); }',
    '  return settleBudget;',
    '}',
  ].join('\n');
  assert.deepEqual(violations(handler, reaction), []);
  assert.deepEqual(violations(handler, worker), [client]);
  assert.deepEqual(violations(handler.replace('settlementHandler', 'other'), reaction), [client]);
  assert.deepEqual(violations(handler.replace('settleBudget', 'other'), reaction), [client]);
}

test('only the Budget reaction sends settlement requests', settlementClients);

function retiredRoutes()
{
  const retired = 'retired-settlement-route';
  const calls = [
    "const base = 'http://127.0.0.1:43001';",
    "fetch(base + '/settle');",
    "fetch('http://server:43001/computer-lost');",
    "fetch(new URL('/settle', settings.decisionUrl));",
    'fetch(`${auth.decisionUrl}/computer-lost`);',
  ].join('\n');
  const expected = [retired, retired, retired, retired];
  assert.deepEqual(violations(calls), expected);
  assert.deepEqual(violations(calls, gateway), expected);
  assert.deepEqual(violations(calls, reaction), expected);
}

test('even Agent Gateway cannot route settlement through Approver', retiredRoutes);

function privateSettlementRegistration()
{
  const privateHandler = [
    "import { privateSettlementHandler as connect } from '@opencrane/budgets-writer/settlement-handler';",
    dispatchOnly('connect(port, credentials);'),
  ].join('\n');
  const finding = ['settlement-registration'];
  assert.deepEqual(violations(privateHandler, worker), finding);
  assert.deepEqual(violations(privateHandler, listener), finding);
  assert.deepEqual(violations(privateHandler, gateway), finding);
  const relative = [
    "import * as jobs from './settlement-handler.ts';",
    'jobs.privateSettlementHandler(port, credentials);',
  ].join('\n');
  const receiver = 'libs/budgets/writer/src/settlement.ts';
  assert.deepEqual(violations(relative, receiver), finding);
  assert.deepEqual(violations(relative), []);
}

test('no production worker registers the isolated settlement transport', privateSettlementRegistration);

function settlementOwners()
{
  const dispatch = [
    "import { settlementHandler as register } from '@opencrane/budgets-writer/settlement-handler';",
    dispatchOnly('register(url);'),
  ].join('\n');
  const receive = [
    "import * as budget from '@opencrane/budgets-writer/settlement';",
    'function listenForSettlement() { return budget.settlementReceiver(writer); }',
  ].join('\n');
  assert.deepEqual(violations(dispatch, worker), []);
  assert.deepEqual(violations(dispatch, listener), ['settlement-registration']);
  assert.deepEqual(violations(dispatch.replace('Dispatcher', 'Routines'), worker),
    ['settlement-registration']);
  assert.deepEqual(violations(receive, listener), []);
  assert.deepEqual(violations(receive, worker), ['settlement-receiver']);
  for (const owner of ['startSettlement', 'startPrivateSettlement', 'other'])
  {
    const another = receive.replace('listenForSettlement', owner);
    assert.deepEqual(violations(another, listener), ['settlement-receiver']);
  }
  const otherFile = 'apps/budget/src/commands.ts';
  assert.deepEqual(violations(receive, otherFile), ['settlement-receiver']);
  const relative = [
    "import { settlementReceiver } from './settlement.ts';",
    'settlementReceiver(writer);',
  ].join('\n');
  assert.deepEqual(violations(relative, reaction), ['settlement-receiver']);
  assert.deepEqual(violations(relative), []);
  assert.deepEqual(violations(dispatch + 'function local(register) {register(url);}', worker), []);
}

test('register the reaction in Ops and start the receiver in Budget', settlementOwners);

function maintenanceSettings()
{
  const read = "const host = process.env['GATEWAY_MAINTENANCE_URL']?.trim();";
  const select = 'function dispatcherHandlerNames(env) { return env.GATEWAY_MAINTENANCE_URL; }';
  assert.deepEqual(violations(read, worker), ['maintenance-address']);
  assert.deepEqual(violations(dispatchOnly(read), worker), []);
  assert.deepEqual(violations(select, subscriptions), []);
  assert.deepEqual(violations(select, formerSubscriptions), ['maintenance-address']);
  assert.deepEqual(violations(select, gateway), ['maintenance-address']);
  const direct = dispatchOnly(read + 'fetch(host);');
  assert.deepEqual(violations(direct, worker), ['maintenance-client']);
}

test('only dispatcher setup and subscription checks read the Memory address', maintenanceSettings);

function maintenanceClients()
{
  const client = 'maintenance-client';
  const handler = [
    'function memoryPrepareHandler(maintenanceUrl) {',
    '  function prepare() { return fetch(maintenanceUrl + path); }',
    '  return prepare;',
    '}',
  ].join('\n');
  const path = 'libs/memory/preparation/src/handler.ts';
  const oldPath = 'libs/handlers/main/src/memory-prepare.ts';
  assert.deepEqual(violations(handler, oldPath), [client]);
  assert.deepEqual(violations(handler, path), []);
  assert.deepEqual(violations(handler, gateway), [client]);
  assert.deepEqual(violations(handler.replace('prepare()', 'send()'), path), [client]);
  for (const host of ['server:43007', '127.0.0.1:43007', '127.0.0.1:25117', '127.0.0.1:25217'])
  {
    const source = "fetch('http://" + host + "/maintenance/prepare');";
    assert.deepEqual(violations(source, worker), [client]);
  }
  const wrong = "fetch('http://server:43001/maintenance/prepare');";
  assert.deepEqual(violations(wrong, gateway), ['retired-maintenance-route']);
}

test('only the saved Memory job sends a preparation request to the gateway', maintenanceClients);

function gatewayCommandOwner()
{
  const receiver = [
    "import { gatewayCommands as accept } from '@opencrane/models/gateway-commands';",
    'const receive = accept(writer, identity, binding, providers, start);',
  ].join('\n');
  const gatewayPath = 'apps/agent-gateway/src/commands/listener.ts';
  assert.deepEqual(violations(receiver, gatewayPath), []);
  assert.deepEqual(violations(receiver, 'apps/approver/src/main.ts'), ['command-receiver']);
  const setting = "const url = process.env['GATEWAY_COMMAND_URL'];";
  assert.deepEqual(violations(setting, 'apps/server/src/main.ts'), []);
  assert.deepEqual(violations(setting, 'apps/computer/src/main.ts'), ['command-address']);
  const action = "fetch(options.gatewayCommandUrl + '/personal-plan');";
  assert.deepEqual(violations(action, worker), ['command-client']);
  const hosts = ['127.0.0.1:43008', '127.0.0.1:25118', '127.0.0.1:25218'];
  for (const host of hosts)
  {
    const call = "fetch('http://" + host + "/providers/verify');";
    assert.deepEqual(violations(call, 'apps/approver/src/main.ts'), ['command-client']);
  }
}

test('keep the signed command receiver in Gateway and the address out of Computers',
  gatewayCommandOwner);

/** Keep the scheduler and dispatch callbacks out of permission checks and retry handling. */
function deniesRoutineDependencies()
{
  const samples = [
    "import type { Guard } from '../routine-dispatch.ts';",
    "import { start } from '@opencrane/routines-schedule';",
    "import * as operations from '@opencrane/routines';",
    "const handler = await import('@opencrane/authz/routines');",
    "type Run = import('@opencrane/events-routines-state').RoutineState;",
    "require('@opencrane/events-routines-records');",
  ];
  const paths = [
    'apps/approver/src/main.ts',
    'libs/models/main/src/decision.ts',
    'libs/models/main/src/decision-context.ts',
    'libs/models/main/src/admission/turn-allocation.ts',
    'libs/models/main/src/admission/decision-refusal.ts',
    'libs/models/main/src/call-retry.ts',
    ...permissionPaths,
  ];
  for (const path of paths) {
    for (const source of samples)
      assert.deepEqual(violations(source, path), ['approver-routines'], path + ' ' + source);
    const forward = "export { wake } from '../../server/src/routines/recovery/routine-lifecycle.ts';";
    assert.deepEqual(violations(forward, path), ['barrel', 'approver-routines']);
    const policy = "import { readTurnOrigin } from '@opencrane/authz-turns/origin';";
    assert.deepEqual(violations(policy, path), []);
  }
  const history = "import { foldRoutineHistory } from '@opencrane/authz/routines';";
  assert.deepEqual(violations(history, 'libs/authz/turns/src/turn-origin.ts'), []);
  const call = "import { prepareRoutineDispatch } from './admission/turn-allocation.ts';";
  const retired = call + ' prepareRoutineDispatch(actor, claims);';
  assert.deepEqual(violations(retired, 'libs/models/main/src/decision.ts'), ['routine-dispatch']);
  const direct = retired.replace('./admission/turn-allocation.ts',
    '@opencrane/models-decisions-turn-claims/allocation');
  assert.deepEqual(violations(direct), ['routine-dispatch']);
}

test('Approver uses the saved turn policy without importing Routines', deniesRoutineDependencies);

/** Keep a personal key in Server settings and an agent request at the authorised Gateway. */
function personalKeyRoles()
{
  const settings = [
    "import { installedKeyCheck as setup } from '@opencrane/tools-credentials-verification/client';",
    "import * as api from '@opencrane/tools-credentials-verification/client';",
    'await setup(env);',
    'api.gatewayKeyCheck(address, role);',
  ].join('\n');
  const agent = [
    "import { requestIdentity as verify } from '@opencrane/agents-personal-verification/check';",
    'await verify(name, gateway);',
  ].join('\n');
  const direct = [
    "import { requestIdentity } from '../../../libs/agents/personal/verification/src/check.ts';",
    'const send = requestIdentity.bind(null, tool);',
    'await send(gateway);',
  ].join('\n');
  assert.deepEqual(violations(settings, 'apps/server/src/main.ts'), []);
  const denied = ['personal-key-client', 'personal-key-client'];
  assert.deepEqual(violations(settings, 'apps/admin-api/src/main.ts'), denied);
  assert.deepEqual(violations(settings, 'apps/approver/src/main.ts'), denied);
  assert.deepEqual(violations(agent, 'apps/agent-gateway/src/credentials/identity.ts'), []);
  assert.deepEqual(violations(agent), ['personal-verification-agent']);
  assert.deepEqual(violations(direct), ['personal-verification-agent']);
  assert.deepEqual(violations(agent, 'apps/server/test/identity.test.ts'), []);
  assert.deepEqual(violations('const requestIdentity = test; requestIdentity();'), []);
}
test('restrict the private key client and the verification agent to their owners', personalKeyRoles);

/** Keep the private Memory preparation request on the Gateway path even with aliases. */
function memoryPreparationOwners()
{
  const factory = [
    "import { memoryPreparation as bind } from '@opencrane/tools-dispatch/memory';",
    "import * as dispatch from '@opencrane/tools-dispatch/memory';",
    'bind(routes);',
    'dispatch.memoryPreparation(routes);',
  ].join('\n');
  const sends = [
    'const destination = `http://${route.upstream}/mcp/memory/server/prepare`;',
    'fetch(destination, request);',
    "fetch('http://memory:9001/mcp/memory/server/prepare', request);",
    "fetch(new URL('/mcp/memory/server/prepare', origin), request);",
    "fetch(origin + '/mcp/memory/server/prepare', request);",
  ].join('\n');
  const approver = 'apps/approver/src/main.ts';
  const gateway = 'apps/agent-gateway/src/tool-listener.ts';
  const transport = 'libs/tools/dispatch/src/memory.ts';
  const denied = ['memory-preparation-client', 'memory-preparation-client'];
  assert.deepEqual(violations(factory, gateway), []);
  assert.deepEqual(violations(factory, approver), denied);
  assert.deepEqual(violations(factory), denied);
  assert.deepEqual(violations(sends, approver), [...denied, ...denied]);
  assert.deepEqual(violations(sends, transport), []);
  assert.deepEqual(violations("app.post('/mcp/memory/server/prepare', receive);"), []);
}

test('keep signed Memory preparation under Agent Gateway', memoryPreparationOwners);
