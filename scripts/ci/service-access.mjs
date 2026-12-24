/** @file Identify direct calls that still need to move behind the service that owns them. */
import { dirname, join } from 'node:path/posix';
import ts from 'typescript';

import { fieldName, importedBinding, objectBinding, original, propertyName } from './bindings.mjs';

/** Keep startup and dispatch operations in the process responsible for each one. */
const operations = new Map([
  ['BudgetActor', { owner: 'budget', rule: 'budget-writer' }],
  ['decisionHandler', { owner: 'approver', rule: 'approver-handler' }],
  ['startGateway', { owner: 'agent-gateway', rule: 'gateway-start' }],
  ['mcpDispatch', { owner: 'agent-gateway', rule: 'mcp-dispatch' }],
  ['prepareRoutineDispatch', { rule: 'routine-dispatch' }],
]);

/** Require both the import source and operation to match. Ignore unrelated local APIs. */
function modelOperation(binding, path)
{
  if (!binding || !operations.has(binding.name))
    return;
  const relativeIndex = binding.path.startsWith('.') &&
    join(dirname(path), binding.path) === 'libs/models/main/src/index.ts';
  if (relativeIndex || /^@opencrane\/models(?:[/-]|$)/u.test(binding.path) ||
    /\/(?:decision|actor|gateway|mcp-dispatch|routine-dispatch)\.ts$/u.test(binding.path))
    return operations.get(binding.name);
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

// Match the development Server and packaged worker defaults only on known decision routes.
const decisionOrigins = new Set(['http://127.0.0.1:43001', 'http://server:43001']);
const decisionPaths = new Set([
  '/authorize', '/authorize/egress', '/authorize/models/managed', '/budgets', '/child-start',
  '/computer-lost', '/egress/capability', '/jwks.json', '/maintenance/prepare', '/personal-plan',
  '/providers/verify', '/settle', '/v1/responses',
]);

/** A port can be reused by an unrelated local service. Check the route too. */
function decisionEndpoint(url)
{
  if (!decisionOrigins.has(url.origin))
    return false;
  return decisionPaths.has(url.pathname) || url.pathname.startsWith('/authorize/providers/') ||
    url.pathname.startsWith('/authorize/mcp/') || url.pathname.startsWith('/dispatch/mcp/');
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

const privateField = /^(?:.*[dD]ecisionUrl|childStartUrl|MODEL_DECISION_URL)$/u;

/** Follow a local URL constant or a template substitution to the configured private address. */
function privateAddress(value, checker, seen = new Set())
{
  const expression = original(value, checker);
  if (seen.has(expression))
    return false;
  seen.add(expression);
  const url = literalAddress(expression, checker);
  if (url)
    return decisionEndpoint(url);
  const name = ts.isIdentifier(expression) ? expression.text : propertyName(expression, checker);
  if (privateField.test(name) || privateField.test(objectBinding(expression, checker)?.name))
    return true;
  for (const part of addressParts(expression, checker))
    if (privateAddress(part, checker, seen))
      return true;
  return false;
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
  if (method && ts.isStringLiteralLike(method))
    return toolMessages.get(method.text);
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
      client === 'libs/tools/discovery/src/remote.ts';
  }
  if (binding.path === '@opencrane/tools-discovery/remote')
    return true;
  return /^@opencrane\/tools(?:-catalogue)?(?:\/remote)?$/u.test(binding.path);
}

/** Find bracket and dot access to the private permission address. */
function configuredAddress(node)
{
  if (ts.isPropertyAccessExpression(node))
    return node.name.text === 'MODEL_DECISION_URL';
  return ts.isStringLiteralLike(node) && node.text === 'MODEL_DECISION_URL';
}

/** Inspect runtime traffic and mixed launchers separately from forwarding exports. */
export function serviceAccess(file, checker, add)
{
  const app = file.fileName.startsWith('apps/') ? file.fileName.split('/')[1] : undefined;
  const gateway = app === 'agent-gateway';

  /** Distinguish an outbound JSON-RPC request from a method checked by an MCP server. */
  function visit(node)
  {
    if (!gateway && configuredAddress(node))
      add('approver-address', node, caller(node));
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
    if (!gateway && name === 'fetch' && node.arguments?.length &&
      privateAddress(node.arguments[0], checker))
      add('approver-client', node, caller(node));
    const binding = importedBinding(target, checker) ?? namespaceBinding(target, checker);
    if (!gateway && catalogueClient(binding, file.fileName))
      add('mcp-discovery-client', node, caller(node) + ' uses ' + binding.name);
    const operation = modelOperation(binding, file.fileName);
    if (operation && (!operation.owner || operation.owner !== app))
      add(operation.rule, node, caller(node) + ' uses ' + binding.name);
  }
  return visit;
}
