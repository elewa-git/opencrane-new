/** @file Follow protected spending routes into their shared Fastify handler. */

import ts from 'typescript';

const factoryName = 'spendingHandler';
const callbackName = 'handle';
const printer = ts.createPrinter({ removeComments: true });

/** Match the statements before the query, including the return on an organisation mismatch. */
const authorisedStart = [
  "reply.header('cache-control', 'no-store');",
  'const session = sessionFor(request, config, new Date());',
  'if (!session) return sendIntegrationFailure(reply, 401);',
  'if (!options?.store || !options.modelDb || !config.expectedOrgId) ' +
    'return sendIntegrationFailure(reply, 503);',
  'if (!isOrganisationSession(config, session) || options.silo !== options.binding.silo) ' +
    'return sendIntegrationFailure(reply, 403);',
];

/** Accept a direct named import used only as a function. A second binding invalidates the proof. */
function callsImport(file: ts.SourceFile, name: string, path: string): boolean
{
  let bindings = 0;
  let shadowed = false;

  /** Count named imports and reject local declarations or assignments to the same name. */
  function visit(node: ts.Node)
  {
    if (!ts.isIdentifier(node) || node.text !== name)
    {
      ts.forEachChild(node, visit);
      return;
    }
    const parent = node.parent;
    if (ts.isCallExpression(parent) && parent.expression === node)
      return;
    if (ts.isImportSpecifier(parent) && !parent.propertyName && !parent.isTypeOnly)
    {
      const clause = parent.parent.parent;
      const source = clause.parent.moduleSpecifier;
      if (!clause.isTypeOnly && ts.isStringLiteral(source) && source.text === path)
      {
        bindings++;
        return;
      }
    }
    shadowed = true;
  }
  visit(file);
  return bindings === 1 && !shadowed;
}

/** Ignore comments and layout while retaining statement order and the structure of each return. */
function matches(statement: ts.Statement, expected: string)
{
  const printed = printer.printNode(ts.EmitHint.Unspecified, statement, statement.getSourceFile());
  const code = printed.replace(/\s+/gu, ' ');
  return code === expected;
}

/** Require plain parameters so no default or destructuring can read the report first. */
function hasParameters(operation: ts.FunctionDeclaration, names: string[])
{
  if (operation.parameters.length !== names.length)
    return false;
  for (const [index, parameter] of operation.parameters.entries())
  {
    if (parameter.initializer || parameter.dotDotDotToken)
      return false;
    if (!ts.isIdentifier(parameter.name) || parameter.name.text !== names[index])
      return false;
  }
  return true;
}

/**
 * Reject an unexported copy of the checked function next to an unrelated exported implementation.
 */
function firstExport(file: ts.SourceFile)
{
  const operation = file.statements.find(ts.isFunctionDeclaration);
  if (!operation)
    return undefined;
  const flags = ts.getCombinedModifierFlags(operation);
  if (flags !== ts.ModifierFlags.Export)
    return undefined;
  return operation;
}

/** Follow the imported factory result to the exact handler used by the only registration. */
function registersHandler(file: ts.SourceFile)
{
  const register = firstExport(file);
  if (!register?.body || !hasParameters(register, ['app', 'config', 'options']))
    return false;
  const [factory, route] = register.body.statements;
  if (register.body.statements.length !== 2 || !factory || !route)
    return false;
  return matches(factory, 'const handle = spendingHandler(config, options, report);')
    && matches(route, 'app.get(reportPath, handle);');
}

/** Require the exported factory to return this handler without running any other statement. */
function returnsGuardedHandler(file: ts.SourceFile)
{
  const factory = firstExport(file);
  if (factory?.name?.text !== factoryName || !factory.body)
    return false;
  if (!hasParameters(factory, ['config', 'options', 'report']))
    return false;
  const [handle, result] = factory.body.statements;
  if (factory.body.statements.length !== 2 || !handle || !result)
    return false;
  if (!ts.isFunctionDeclaration(handle) || handle.name?.text !== callbackName || !handle.body)
    return false;
  if (!hasParameters(handle, ['request', 'reply']) || !matches(result, 'return handle;'))
    return false;
  for (const [index, expected] of authorisedStart.entries())
  {
    const statement = handle.body.statements[index];
    if (!statement || !matches(statement, expected))
      return false;
  }
  return true;
}

/** Keep the handler registration and the policy check on the actual callback returned to Fastify. */
export function guardedSpendingRoute(route: string, handler: string): boolean
{
  const source = ts.createSourceFile('spending.ts', route, ts.ScriptTarget.Latest, true);
  const report = ts.createSourceFile('report.ts', handler, ts.ScriptTarget.Latest, true);
  return registersHandler(source)
    && returnsGuardedHandler(report)
    && callsImport(source, factoryName, './report.ts')
    && callsImport(report, 'isOrganisationSession', '@opencrane/auth/config')
    && callsImport(report, 'sessionFor', '@opencrane/auth-sessions/request')
    && callsImport(report, 'sendIntegrationFailure', '../../integrations/integration-failure.ts');
}
