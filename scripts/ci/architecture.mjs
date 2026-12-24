/** @file Flag oversized workspaces, indirect exports and services launched from libraries. */
import { dirname } from 'node:path/posix';
import { pathToFileURL } from 'node:url';

import ts from 'typescript';

import { qualityBase } from './baseline.mjs';
import { priorTree, regressions, workingTree } from './quality-files.mjs';

const fileLimit = 5;
const source = /\.(?:[cm]?[jt]sx?|html|s?css|less|py|sh|go|rs|c|cc|cpp|h|sql)$/u;
const manifests = /^libs\/(?:[^/]+\/)+package\.json$/u;
const runtime = /\.[cm]?[jt]sx?$/u;
const tests = /\/(?:tests?|__tests__|fixtures)\/|\.(?:spec|test)\./u;

/** Keep templates, styles, tests and type files visible while excluding build settings. */
function selected(path)
{
  if (manifests.test(path))
    return true;
  return source.test(path) && !/\/(?:vite|vitest|eslint|postcss|tailwind)\.config\./u.test(path);
}

/** Count a library once, including files under a further subfolder. */
function group(path, tree)
{
  let parent = dirname(path);
  if (path.startsWith('apps/'))
    return parent;
  while (parent !== 'libs' && parent !== '.')
  {
    if (tree.has(parent + '/package.json'))
      return parent;
    parent = dirname(parent);
  }
  throw new Error('No library package owns ' + path);
}

/** Resolve local names only. Both the old and new revision must use their own declarations. */
function sourceProgram(tree, paths)
{
  const options = {
    target: ts.ScriptTarget.Latest, allowJs: true, types: [], noLib: true, noResolve: true,
  };
  const host = ts.createCompilerHost(options, true);
  host.fileExists = tree.has.bind(tree);
  host.readFile = tree.get.bind(tree);

  /** Parse source supplied by Git or the worktree without fetching any imported module. */
  function readSource(path)
  {
    if (tree.has(path))
      return ts.createSourceFile(path, tree.get(path), options.target, true);
  }

  host.getSourceFile = readSource;
  return ts.createProgram(paths, options, host);
}

/** Follow the local side of an export and respect shadowed names in nested functions. */
function declaration(name, checker)
{
  if (!ts.isIdentifier(name))
    return;
  const symbol = ts.isExportSpecifier(name.parent)
    ? checker.getExportSpecifierLocalTargetSymbol(name.parent)
    : checker.getSymbolAtLocation(name);
  return symbol?.declarations?.[0];
}

/** Resolve only direct constant aliases, never the result of a call or a mutable binding. */
function original(expression, checker)
{
  const seen = new Set();
  let value = ts.skipOuterExpressions(expression);
  while (ts.isIdentifier(value))
  {
    const source = declaration(value, checker);
    if (!source || seen.has(source) || !ts.isVariableDeclaration(source) ||
      !(source.parent.flags & ts.NodeFlags.Const) || !source.initializer)
      break;
    seen.add(source);
    value = ts.skipOuterExpressions(source.initializer);
  }
  return value;
}

/** Read a literal property name without confusing an unrelated variable called listen with a key. */
function propertyName(value, checker)
{
  if (ts.isPropertyAccessExpression(value))
    return value.name.text;
  if (ts.isElementAccessExpression(value))
  {
    const key = original(value.argumentExpression, checker);
    if (ts.isStringLiteralLike(key))
      return key.text;
  }
}

/** Retain the original package and symbol when a caller renames an import. */
function importedBinding(expression, checker)
{
  const value = original(expression, checker);
  const property = propertyName(value, checker);
  const base = property ? value.expression : value;
  const source = declaration(base, checker);
  if (!source)
    return;
  const owner = ts.findAncestor(source, ts.isImportDeclaration);
  if (!owner)
    return;
  const path = owner.moduleSpecifier.text;
  if (ts.isNamespaceImport(source))
    return { path, name: property ?? '*' };
  if (ts.isImportClause(source))
    return { path, name: property ?? 'default' };
  if (!property && ts.isImportSpecifier(source))
    return { path, name: (source.propertyName ?? source.name).text };
}

/** Recognise a type passed straight through, leaving derived and parameterised types alone. */
function forwardedType(type, checker)
{
  if (ts.isImportTypeNode(type) && !type.typeArguments && ts.isLiteralTypeNode(type.argument))
    return { path: type.argument.literal.text, name: type.qualifier?.getText() ?? '*' };
  if (!ts.isTypeReferenceNode(type) || type.typeArguments)
    return;
  const name = type.typeName;
  if (!ts.isQualifiedName(name))
    return importedBinding(name, checker);
  const owner = importedBinding(name.left, checker);
  if (owner?.name === '*')
    return { path: owner.path, name: name.right.text };
}

/** Report one issue per forwarded declaration so an old export cannot cover a new one. */
function checkExports(node, checker, add)
{
  /** Keep the original import name and its public alias in the review. */
  function report(source, binding, alias)
  {
    if (binding)
      add('barrel', source, binding.path + ' ' + binding.name + ' as ' + alias);
  }

  if (ts.isExportAssignment(node))
    report(node, importedBinding(node.expression, checker), 'default');
  if (ts.getCombinedModifierFlags(node) & ts.ModifierFlags.Export)
  {
    if (ts.isTypeAliasDeclaration(node))
      report(node, forwardedType(node.type, checker), node.name.text);
    if (ts.isVariableStatement(node))
    {
      for (const item of node.declarationList.declarations)
      {
        if (item.initializer && ts.isIdentifier(item.name))
          report(item, importedBinding(item.initializer, checker), item.name.text);
      }
    }
  }
  if (!ts.isExportDeclaration(node))
    return;
  const path = node.moduleSpecifier?.text;
  if (!node.exportClause || ts.isNamespaceExport(node.exportClause))
  {
    add('barrel', node, path + ' *');
    return;
  }
  for (const item of node.exportClause.elements)
  {
    const local = item.propertyName ?? item.name;
    const binding = path ? { path, name: local.text } : importedBinding(local, checker);
    report(item, binding, item.name.text);
  }
}

/** Recognise a datagram socket's bind operation without blocking Function.bind. */
function datagramSocket(expression, checker)
{
  const socket = original(expression, checker);
  if (!ts.isCallExpression(socket))
    return false;
  const factory = importedBinding(socket.expression, checker);
  return factory?.name === 'createSocket' && ['dgram', 'node:dgram'].includes(factory.path);
}

/** Follow a saved listener through a bound method without flagging the binding itself. */
function startsListener(expression, checker)
{
  const call = original(expression, checker);
  if (ts.isCallExpression(call) && propertyName(call.expression, checker) === 'bind')
    return propertyName(call.expression.expression, checker) === 'listen';
  const method = propertyName(call, checker);
  if (method === 'listen')
    return true;
  return method === 'bind' && datagramSocket(call.expression, checker);
}

/** Match actual service constructors and globals, leaving unrelated local classes alone. */
function launchesService(node, checker)
{
  if (ts.isCallExpression(node))
    return startsListener(node.expression, checker);
  if (!ts.isNewExpression(node))
    return false;
  const binding = importedBinding(node.expression, checker);
  if (binding)
  {
    if (binding.name === 'Worker')
      return ['worker_threads', 'node:worker_threads'].includes(binding.path);
    return binding.path === 'ws' && ['Server', 'WebSocketServer'].includes(binding.name);
  }
  const name = original(node.expression, checker);
  return ts.isIdentifier(name) && ['Worker', 'WebSocketServer'].includes(name.text) &&
    !declaration(name, checker);
}

/** Keep a line number for the review and a stable identity when lines move. */
function inspectModule(file, checker, findings)
{
  const path = file.fileName;
  const library = path.startsWith('libs/');

  /** Keep each forwarded binding and each live operation as a separate finding. */
  function add(rule, node, detail)
  {
    const position = file.getLineAndCharacterOfPosition(node.getStart());
    findings.push({ rule, path, detail, line: position.line + 1 });
  }

  /** A helper can start a service even if its module only exports a function. */
  function visit(node)
  {
    if (launchesService(node, checker))
      add('service-entry', node, node.expression.getText());
    ts.forEachChild(node, visit);
  }

  for (const statement of file.statements)
    checkExports(statement, checker, add);
  if (library)
    visit(file);
}

/** Return the whole inventory, including unresolved issues from the original migration. */
export function inspectArchitecture(tree)
{
  const groups = new Map();
  const findings = [];
  const files = [];
  for (const path of tree.keys())
  {
    if (!selected(path) || !source.test(path))
      continue;
    const folder = group(path, tree);
    groups.set(folder, (groups.get(folder) ?? 0) + 1);
    if (runtime.test(path) && !tests.test(path))
      files.push(path);
  }
  const program = sourceProgram(tree, files);
  const checker = program.getTypeChecker();
  for (const file of program.getSourceFiles())
    inspectModule(file, checker, findings);
  for (const [path, count] of groups)
  {
    if (count <= fileLimit)
      continue;
    const rule = path.startsWith('libs/') ? 'library-review' : 'app-folder';
    findings.push({ rule, path, count });
  }
  return findings;
}

/** Print actionable paths and fail on every outstanding finding in strict mode. */
function main()
{
  const strict = process.argv.includes('--strict');
  const current = inspectArchitecture(workingTree(selected));
  const prior = strict ? [] : inspectArchitecture(priorTree(qualityBase(), selected));
  const blocked = regressions(prior, current);
  const totals = new Map();
  for (const issue of current)
    totals.set(issue.rule, (totals.get(issue.rule) ?? 0) + 1);
  console.log('Outstanding architecture findings', Object.fromEntries(totals));
  for (const issue of blocked)
  {
    const location = issue.line ? issue.path + ':' + issue.line : issue.path;
    const detail = issue.detail ?? issue.count + ' files, limit ' + fileLimit;
    console.error(location, issue.rule, detail);
  }
  if (blocked.length)
    process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main();
