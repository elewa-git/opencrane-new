/** @file Identify direct calls that still need to move behind the service that owns them. */
import ts from 'typescript';

import { declaration, importedBinding, original, propertyName } from './bindings.mjs';

/** Keep startup and dispatch operations in the process responsible for each one. */
const operations = new Map([
  ['BudgetActor', { owner: 'budget', rule: 'budget-writer' }],
  ['decisionHandler', { owner: 'approver', rule: 'approver-handler' }],
  ['startGateway', { owner: 'agent-gateway', rule: 'gateway-start' }],
  ['mcpDispatch', { owner: 'agent-gateway', rule: 'mcp-dispatch' }],
  ['prepareRoutineDispatch', { rule: 'routine-dispatch' }],
]);

/** Require both the import source and operation to match. Ignore unrelated local APIs. */
function modelOperation(binding)
{
  if (!binding || !operations.has(binding.name))
    return;
  if (/^@opencrane\/models(?:[/-]|$)/u.test(binding.path) ||
    /\/(?:decision|actor|gateway|mcp-dispatch|routine-dispatch)\.ts$/u.test(binding.path))
    return operations.get(binding.name);
}

/** Match an awaited namespace or a destructured binding without loading the imported file. */
function dynamicBinding(expression, checker)
{
  const target = original(expression, checker);
  let name = propertyName(target, checker);
  let source = name ? original(target.expression, checker) : target;
  if (ts.isIdentifier(source))
  {
    const entry = declaration(source, checker);
    if (!entry || !ts.isBindingElement(entry) || !ts.isObjectBindingPattern(entry.parent))
      return;
    const variable = entry.parent.parent;
    if (!ts.isVariableDeclaration(variable) || !variable.initializer)
      return;
    name = (entry.propertyName ?? entry.name).text;
    source = original(variable.initializer, checker);
  }
  if (ts.isAwaitExpression(source))
    source = ts.skipOuterExpressions(source.expression);
  if (!ts.isCallExpression(source) || source.expression.kind !== ts.SyntaxKind.ImportKeyword)
    return;
  const path = source.arguments[0];
  if (path && ts.isStringLiteralLike(path))
    return { path: path.text, name };
}

/** Follow a local URL constant or a template substitution to the configured private address. */
function privateAddress(value, checker, seen = new Set())
{
  const expression = original(value, checker);
  if (seen.has(expression))
    return false;
  seen.add(expression);
  const name = ts.isIdentifier(expression) ? expression.text : propertyName(expression, checker);
  if (name && /^(?:.*[dD]ecisionUrl|childStartUrl|MODEL_DECISION_URL)$/u.test(name))
    return true;
  if (ts.isTemplateExpression(expression))
    for (const part of expression.templateSpans)
      if (privateAddress(part.expression, checker, seen))
        return true;
  if (ts.isBinaryExpression(expression))
    return privateAddress(expression.left, checker, seen) ||
      privateAddress(expression.right, checker, seen);
  if (ts.isNewExpression(expression) && expression.expression.getText() === 'URL')
    for (const argument of expression.arguments ?? [])
      if (privateAddress(argument, checker, seen))
        return true;
  return false;
}

/** Keep a stable identifier for the caller even if comments or blank lines move. */
function caller(node)
{
  const owner = ts.findAncestor(node, ts.isFunctionLike);
  return owner?.name?.getText() ?? 'module';
}

/** Recognise an outbound request even if the method name comes from a local constant. */
function toolRequest(node, checker)
{
  let method;
  if (ts.isPropertyAssignment(node) && node.name.text === 'method')
    method = original(node.initializer, checker);
  if (ts.isShorthandPropertyAssignment(node) && node.name.text === 'method')
  {
    const symbol = checker.getShorthandAssignmentValueSymbol(node);
    const variable = symbol?.valueDeclaration;
    if (variable && ts.isVariableDeclaration(variable) && variable.initializer &&
      (variable.parent.flags & ts.NodeFlags.Const))
      method = original(variable.initializer, checker);
  }
  return method && ts.isStringLiteralLike(method) && method.text === 'tools/call';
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
    if (!gateway && app !== 'computer' && toolRequest(node, checker))
      add('mcp-call', node, caller(node));
    if (!ts.isCallExpression(node) && !ts.isNewExpression(node))
      return;
    const target = original(node.expression, checker);
    const name = ts.isIdentifier(target) ? target.text : propertyName(target, checker);
    if (!gateway && name === 'fetch' && node.arguments?.length &&
      privateAddress(node.arguments[0], checker))
      add('approver-client', node, caller(node));
    const binding = importedBinding(target, checker) ?? dynamicBinding(target, checker);
    const operation = modelOperation(binding);
    if (operation && (!operation.owner || operation.owner !== app))
      add(operation.rule, node, caller(node) + ' uses ' + binding.name);
  }
  return visit;
}
