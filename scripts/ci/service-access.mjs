/** @file Identify direct calls that still need to move behind the service that owns them. */
import { dirname, join } from 'node:path/posix';
import ts from 'typescript';

import {
  fieldName, importedBinding, moduleReference, objectBinding, original, propertyName,
} from './bindings.mjs';

/** Keep startup and dispatch operations in the process responsible for each one. */
const operations = new Map([
  ['BudgetActor', { owner: 'budget', rule: 'budget-writer' }],
  ['decisionHandler', { owner: 'approver', rule: 'approver-handler' }],
  ['gatewayCommands', { owner: 'agent-gateway', rule: 'command-receiver' }],
  ['startGateway', { owner: 'agent-gateway', rule: 'gateway-start' }],
  ['mcpDispatch', { owner: 'agent-gateway', rule: 'mcp-dispatch' }],
  ['prepareRoutineDispatch', { rule: 'routine-dispatch' }],
]);

/** Require both the import source and operation to match. Ignore unrelated local APIs. */
function modelOperation(binding, path)
{
  if (!binding || !operations.has(binding.name))
    return;
  if (binding.name === 'BudgetActor' && binding.path === '@opencrane/budgets-actor')
    return operations.get(binding.name);
  const relativeIndex = binding.path.startsWith('.') &&
    join(dirname(path), binding.path) === 'libs/models/main/src/index.ts';
  if (relativeIndex || /^@opencrane\/(?:models(?:[/-]|$)|tools-mcp-sender(?:\/|$))/u.test(binding.path) ||
    /\/(?:decision|actor|gateway|gateway-commands|mcp-dispatch|routine-dispatch|turn-allocation)\.ts$/u.test(binding.path))
    return operations.get(binding.name);
}

/** Restrict setup and verification to their two owners, including renamed imports. */
function personalKeyViolation(binding, path, app)
{
  if (!binding)
    return;
  const source = binding.path.startsWith('.') ? join(dirname(path), binding.path) : binding.path;
  if (app !== 'server' &&
      (source === '@opencrane/tools-credentials-verification/client' ||
        source === 'libs/tools/credentials/verification/src/client.ts') &&
      (binding.name === 'gatewayKeyCheck' || binding.name === 'installedKeyCheck'))
    return 'personal-key-client';

  if (app !== 'agent-gateway' && binding.name === 'requestIdentity' &&
      (source === '@opencrane/agents-personal-verification/check' ||
        source === 'libs/agents/personal/verification/src/check.ts'))
    return 'personal-verification-agent';
}

const memoryClient = 'memory-preparation-client';
const memoryTransport = 'libs/tools/dispatch/src/memory.ts';
const memoryPath = '/mcp/memory/server/prepare';

/** Allow only the Gateway to select the destination for signed Memory preparations. */
function bindsMemory(binding, path)
{
  if (binding?.name !== 'memoryPreparation')
    return false;
  if (binding.path.startsWith('.'))
    return join(dirname(path), binding.path) === memoryTransport;
  return binding.path === '@opencrane/tools-dispatch/memory';
}

/** A saved bound function invokes its original operation only when the caller uses it. */
function callTarget(expression, checker)
{
  const target = original(expression, checker);
  if (ts.isCallExpression(target) && propertyName(target.expression, checker) === 'bind')
    return original(target.expression.expression, checker);
  return target;
}

/** Follow a namespace member or a destructured binding without loading the imported file. */
function namespaceBinding(target, checker)
{
  let name = propertyName(target, checker);
  let source = name ? original(target.expression, checker) : target;
  if (!name && ts.isIdentifier(source))
  {
    const field = objectBinding(source, checker);
    if (!field || !ts.isVariableDeclaration(field.owner) || !field.owner.initializer)
      return;
    name = field.name;
    source = original(field.owner.initializer, checker);
    const namespace = importedBinding(source, checker);
    if (namespace?.name === '*')
      return { path: namespace.path, name };
  }
  if (ts.isAwaitExpression(source))
    source = ts.skipOuterExpressions(source.expression);
  if (!ts.isCallExpression(source) || source.expression.kind !== ts.SyntaxKind.ImportKeyword)
    return;
  const path = source.arguments[0];
  if (path && ts.isStringLiteralLike(path))
    return { path: path.text, name };
}

// Match the packaged service and the three development stacks only on known routes.
const decisionOrigins = new Set([
  'http://server:43001', 'http://127.0.0.1:43001',
  'http://127.0.0.1:25108', 'http://127.0.0.1:25208',
]);
const settlementOrigins = new Set([
  'http://server:43005', 'http://127.0.0.1:43005',
  'http://127.0.0.1:25115', 'http://127.0.0.1:25215',
]);
const commandOrigins = new Set([
  'http://127.0.0.1:43008', 'http://127.0.0.1:25118', 'http://127.0.0.1:25218',
]);
const serviceCommands = new Set(['/providers/verify', '/budgets', '/child-start', '/personal-plan']);
const commandClients = new Map([
  ['apps/server/src/providers/routes.ts', 'verify'],
  ['apps/server/src/integrations/routes.ts', 'setBudget'],
  ['apps/server/src/chat/children/child-start-client.ts', 'requestChildStart'],
  ['libs/models/chatgpt/client/src/plan-client.ts', 'postCommand'],
]);
const maintenanceOrigins = new Set([
  'http://server:43007', 'http://127.0.0.1:43007',
  'http://127.0.0.1:25117', 'http://127.0.0.1:25217',
]);
const maintenancePath = '/maintenance/prepare';
const settlementPaths = new Set(['/settle', '/computer-lost']);
const decisionPaths = new Set([
  '/authorize', '/authorize/egress', '/authorize/models/managed', '/budgets', '/child-start',
  '/egress/capability', '/jwks.json', '/personal-plan',
  '/providers/verify', '/v1/responses',
]);

/** A port can be reused by an unrelated local service. Check the route too. */
function serviceEndpoint(url)
{
  if (url.pathname === memoryPath)
    return memoryClient;
  if (commandOrigins.has(url.origin) && serviceCommands.has(url.pathname))
    return 'command-client';
  if (settlementOrigins.has(url.origin) && settlementPaths.has(url.pathname))
    return 'settlement-client';
  if (maintenanceOrigins.has(url.origin) && url.pathname === maintenancePath)
    return 'maintenance-client';
  if (!decisionOrigins.has(url.origin))
    return;
  if (url.pathname === maintenancePath)
    return 'retired-maintenance-route';
  if (settlementPaths.has(url.pathname))
    return 'retired-settlement-route';
  if (decisionPaths.has(url.pathname) || url.pathname.startsWith('/authorize/providers/') ||
    url.pathname.startsWith('/authorize/mcp/') || url.pathname.startsWith('/dispatch/mcp/'))
    return 'approver-client';
}

/** Read only literal strings and their constant aliases, without evaluating source code. */
function literalText(node, checker)
{
  const value = original(node, checker);
  if (ts.isStringLiteralLike(value))
    return value.text;
}

/** Resolve a fixed base and route when a fetch builds its URL from separate strings. */
function literalAddress(expression, checker)
{
  if (ts.isStringLiteralLike(expression))
    return URL.parse(expression.text);
  if (ts.isNewExpression(expression) && expression.expression.getText() === 'URL' &&
    expression.arguments?.length === 2)
  {
    const path = literalText(expression.arguments[0], checker);
    const base = literalText(expression.arguments[1], checker);
    if (path && base)
      return URL.parse(path, base);
  }
  if (ts.isBinaryExpression(expression) && expression.operatorToken.kind === ts.SyntaxKind.PlusToken)
  {
    const left = literalText(expression.left, checker);
    const right = literalText(expression.right, checker);
    if (left !== undefined && right !== undefined)
      return URL.parse(left + right);
  }
  if (ts.isTemplateExpression(expression))
  {
    let text = expression.head.text;
    for (const part of expression.templateSpans)
    {
      const value = literalText(part.expression, checker);
      if (value === undefined)
        return;
      text += value + part.literal.text;
    }
    return URL.parse(text);
  }
}

/** Inspect only values used to build an address, including the source of a URL's href. */
function addressParts(expression, checker)
{
  if (ts.isCallExpression(expression) && propertyName(expression.expression, checker) === 'trim')
    return [expression.expression.expression];
  if (propertyName(expression, checker) === 'href')
    return [expression.expression];
  if (ts.isNewExpression(expression) && expression.expression.getText() === 'URL')
    return expression.arguments ?? [];
  if (ts.isBinaryExpression(expression))
    return [expression.left, expression.right];
  const parts = [];
  if (ts.isTemplateExpression(expression))
    for (const part of expression.templateSpans)
      parts.push(part.expression);
  return parts;
}

const decisionField = /^(?:.*[dD]ecisionUrl|childStartUrl|MODEL_DECISION_URL)$/u;
const commandFields = new Set(['gatewayCommandUrl', 'GATEWAY_COMMAND_URL']);
const maintenanceFields = new Set(['maintenanceUrl', 'GATEWAY_MAINTENANCE_URL']);
const settlementFields = new Set([
  'budgetUrl', 'settlementUrl', 'budgetSettlementUrl', 'BUDGET_SETTLEMENT_URL',
]);

/** Read a fixed request path even if its host is supplied at runtime. */
function requestPath(expression, checker)
{
  if (ts.isTemplateExpression(expression))
    return expression.templateSpans.at(-1).literal.text;
  if (ts.isBinaryExpression(expression))
    return literalText(expression.right, checker);
  if (ts.isNewExpression(expression) && expression.arguments?.length)
    return literalText(expression.arguments[0], checker);
}

/** Follow a local URL constant or a template substitution to the configured private address. */
function privateAddress(value, checker, seen = new Set())
{
  const expression = original(value, checker);
  if (seen.has(expression))
    return;
  seen.add(expression);
  const url = literalAddress(expression, checker);
  if (url)
    return serviceEndpoint(url);
  const route = requestPath(expression, checker);
  if (route === memoryPath)
    return memoryClient;
  const name = ts.isIdentifier(expression) ? expression.text : propertyName(expression, checker);
  const field = objectBinding(expression, checker)?.name;
  if (commandFields.has(name) || commandFields.has(field))
    return 'command-client';
  if (maintenanceFields.has(name) || maintenanceFields.has(field))
    return 'maintenance-client';
  if (settlementFields.has(name) || settlementFields.has(field))
    return 'settlement-client';
  if (decisionField.test(name) || decisionField.test(field))
    return 'approver-client';
  for (const part of addressParts(expression, checker))
  {
    const rule = privateAddress(part, checker, seen);
    if (rule === 'approver-client' && settlementPaths.has(route))
      return 'retired-settlement-route';
    if (rule)
      return rule;
  }
}

/** Keep a stable identifier for the caller even if comments or blank lines move. */
function caller(node)
{
  const owner = ts.findAncestor(node, ts.isFunctionLike);
  return owner?.name?.getText() ?? 'module';
}

/** Report request construction separately from calls to a network client. */
const toolMessages = new Map([
  ['tools/call', 'mcp-call'],
  ['tools/list', 'mcp-discovery-request'],
  ['server/discover', 'mcp-discovery-request'],
]);

/** Recognise an outbound request even if the method name comes from a local constant. */
function toolMessage(node, checker)
{
  let method;
  if (ts.isPropertyAssignment(node) && fieldName(node.name, checker) === 'method')
    method = original(node.initializer, checker);
  if (ts.isShorthandPropertyAssignment(node) && node.name.text === 'method')
  {
    const symbol = checker.getShorthandAssignmentValueSymbol(node);
    const variable = symbol?.valueDeclaration;
    if (variable && ts.isVariableDeclaration(variable) && variable.initializer &&
      (variable.parent.flags & ts.NodeFlags.Const))
      method = original(variable.initializer, checker);
  }
  if (!method)
    return;
  if (ts.isStringLiteralLike(method))
    return toolMessages.get(method.text);
  const binding = importedBinding(method, checker);
  if (binding?.path === '@opencrane/protocol-tools-requests/call' &&
      binding.name === 'toolCallMethod')
    return 'mcp-call';
}

/** Match the catalogue client used by installation and refresh, including local imports. */
function catalogueClient(binding, path)
{
  if (binding?.name !== 'remoteRequest')
    return false;
  if (binding.path.startsWith('.'))
  {
    const client = join(dirname(path), binding.path);
    return client === 'libs/tools/catalogue/src/remote.ts' ||
      client === 'libs/tools/catalogue/main/src/remote.ts' ||
      client === 'libs/tools/discovery/src/remote.ts';
  }
  if (binding.path === '@opencrane/tools-discovery/remote')
    return true;
  return /^@opencrane\/tools(?:-catalogue)?(?:\/remote)?$/u.test(binding.path);
}

const dispatcherNames = 'libs/handlers/selection/src/dispatcher-handlers.ts';
const nightlyReaction = 'libs/memory/preparation/src/handler.ts';
const reaction = 'libs/budgets/writer/src/settlement-handler.ts';

/** Other worker modes share the same entry point. Allow only its dispatcher branch. */
function dispatcherSetup(path, node)
{
  if (path !== 'apps/ops/src/worker.ts' || ts.findAncestor(node, ts.isFunctionLike))
    return false;
  const block = ts.findAncestor(node, ts.isBlock);
  if (!block || !ts.isIfStatement(block.parent) || block.parent.thenStatement !== block)
    return false;
  const check = block.parent.expression;
  return ts.isBinaryExpression(check) &&
    check.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken &&
    check.left.getText() === 'mode' && check.right.getText() === 'WorkerMode.Dispatcher';
}

/** Find direct, bracket and destructured reads of the private addresses. */
function addressSetting(node)
{
  if (ts.isPropertyAccessExpression(node))
    return node.name.text;
  if (ts.isStringLiteralLike(node))
    return node.text;
  if (ts.isBindingElement(node) && ts.isObjectBindingPattern(node.parent))
  {
    const field = node.propertyName ?? node.name;
    if (ts.isIdentifier(field))
      return field.text;
  }
}

/** Allow handler selection during setup and upgrades without granting it network access. */
function addressViolation(path, node, gateway)
{
  const setting = addressSetting(node);
  if (setting === 'GATEWAY_COMMAND_URL' && path !== 'apps/server/src/main.ts')
    return 'command-address';
  if (setting === 'MODEL_DECISION_URL' && !gateway)
    return 'approver-address';
  if (setting !== 'BUDGET_SETTLEMENT_URL' && setting !== 'GATEWAY_MAINTENANCE_URL')
    return;
  if (dispatcherSetup(path, node))
    return;
  if (path === dispatcherNames && caller(node) === 'dispatcherHandlerNames')
    return;
  if (setting === 'GATEWAY_MAINTENANCE_URL')
    return 'maintenance-address';
  return 'settlement-address';
}

/** Only the registered reaction may send an event reference to the writer. */
function clientViolation(path, node, checker, gateway)
{
  const rule = privateAddress(node.arguments[0], checker);
  if (rule === memoryClient && path === memoryTransport)
    return;
  if (rule === 'command-client' && commandClients.get(path) === caller(node))
    return;
  if (gateway && rule === 'approver-client')
    return;
  if (rule === 'maintenance-client' && path === nightlyReaction)
  {
    const handler = ts.findAncestor(node, ts.isFunctionLike);
    if (handler?.name?.getText() === 'prepare' && caller(handler.parent) === 'memoryPrepareHandler')
      return;
  }
  if (rule === 'settlement-client' && path === reaction)
  {
    const handler = ts.findAncestor(node, ts.isFunctionLike);
    if (handler?.name?.getText() === 'settleBudget' &&
      caller(handler.parent) === 'settlementHandler')
      return;
  }
  return rule;
}

/** Follow the public writer exports and direct imports inside the writer package. */
function writerSource(binding, path, module)
{
  if (binding.path.startsWith('.'))
    return join(dirname(path), binding.path) === 'libs/budgets/writer/src/' + module + '.ts';
  return binding.path === '@opencrane/budgets-writer/' + module;
}

/** Keep the queue registration in Ops and the listener in Budget. */
function settlementViolation(binding, path, node)
{
  if (binding?.name === 'privateSettlementHandler' &&
    writerSource(binding, path, 'settlement-handler'))
    return 'settlement-registration';
  if (binding?.name === 'settlementHandler' && writerSource(binding, path, 'settlement-handler') &&
    !dispatcherSetup(path, node))
    return 'settlement-registration';
  if (binding?.name === 'settlementReceiver' && writerSource(binding, path, 'settlement') &&
    (path !== 'apps/budget/src/settlement.ts' || caller(node) !== 'listenForSettlement'))
    return 'settlement-receiver';
}

const permissionSources = new Set([
  'libs/models/main/src/call-retry.ts',
  'libs/models/main/src/admission/turn-allocation.ts',
]);

/** Keep Approver on the read-only Authz check, including when a callback is passed by reference. */
function checksPermission(path)
{
  return path.startsWith('apps/approver/src/') || permissionSources.has(path) ||
    path.startsWith('libs/models/decisions/') ||
    path.startsWith('libs/models/providers/policy/src/') ||
    path.startsWith('libs/tools/approval-decisions/src/') ||
    path.startsWith('libs/tools/personal-permissions/src/') ||
    /^libs\/models\/main\/src\/(?:admission\/)?decision(?:-|\.)/u.test(path);
}

/** Include static, dynamic and type-only dependencies, even without a call to a named method. */
function routineDependency(node)
{
  if (!moduleReference(node))
    return false;
  return /(?:^|[/-])routines?(?:[-/.]|$)/u.test(node.text);
}

/** Inspect runtime traffic and mixed launchers separately from forwarding exports. */
export function serviceAccess(file, checker, add)
{
  const app = file.fileName.startsWith('apps/') ? file.fileName.split('/')[1] : undefined;
  const gateway = app === 'agent-gateway';
  const permission = checksPermission(file.fileName);

  /** Distinguish an outbound JSON-RPC request from a method checked by an MCP server. */
  function visit(node)
  {
    if (permission && routineDependency(node))
      add('approver-routines', node, node.text);
    const address = addressViolation(file.fileName, node, gateway);
    if (address)
      add(address, node, caller(node));
    if (!gateway && app !== 'computer')
    {
      const message = toolMessage(node, checker);
      if (message)
        add(message, node, caller(node));
    }
    if (!ts.isCallExpression(node) && !ts.isNewExpression(node))
      return;
    const target = callTarget(node.expression, checker);
    const name = ts.isIdentifier(target) ? target.text : propertyName(target, checker);
    if (name === 'fetch' && node.arguments?.length)
    {
      const client = clientViolation(file.fileName, node, checker, gateway);
      if (client)
        add(client, node, caller(node));
    }
    const binding = importedBinding(target, checker) ?? namespaceBinding(target, checker);
    const settlement = settlementViolation(binding, file.fileName, node);
    if (settlement)
      add(settlement, node, caller(node) + ' uses ' + binding.name);
    if (!gateway && catalogueClient(binding, file.fileName))
      add('mcp-discovery-client', node, caller(node) + ' uses ' + binding.name);
    if (!gateway && bindsMemory(binding, file.fileName))
      add(memoryClient, node, caller(node) + ' uses ' + binding.name);
    const credentials = personalKeyViolation(binding, file.fileName, app);
    if (credentials)
      add(credentials, node, caller(node) + ' uses ' + binding.name);
    const operation = modelOperation(binding, file.fileName);
    if (operation && (!operation.owner || operation.owner !== app))
      add(operation.rule, node, caller(node) + ' uses ' + binding.name);
  }
  return visit;
}
