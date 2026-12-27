/** @file Check workspace sizes, runtime dependencies, direct imports and service ownership. */
import { basename, dirname, join } from 'node:path/posix';
import { pathToFileURL } from 'node:url';

import ts from 'typescript';

import {
  declaration, importedBinding, moduleReference, original, propertyName, sourceProgram,
} from './bindings.mjs';
import { processRule } from './process-ownership.mjs';
import { serviceAccess } from './service-access.mjs';
import { qualityBase } from './baseline.mjs';
import {
  priorTree, publishTable, regressions, reportFindings, workingTree,
} from './quality-files.mjs';

const fileLimit = 5;
const roots = ['apps', 'libs', 'tests/events', 'tests/fixtures', 'tests/integration', 'package.json'];
const runners = new Set(['node', 'nodejs', 'tsx', 'ts-node', 'ts-node-esm', 'python3', 'bash', 'sh']);
const runnerOptionsWithValue = new Set([
  '-r', '-C', '--require', '--conditions', '--import', '--loader', '--experimental-loader',
  '--env-file', '--env-file-if-exists', '--inspect-port', '--title', '--tsconfig', '--project',
]);
const source = /\.(?:[cm]?[jt]sx?|html|s?css|less|py|sh|go|rs|c|cc|cpp|h|sql)$/u;
const manifests = /^(?:(?:apps|tests\/(?:events|fixtures|integration\/[^/]+))\/[^/]+\/|libs\/(?:[^/]+\/)+)?package\.json$/u;
const runtime = /\.[cm]?[jt]sx?$/u;
const tests = /\/(?:tests?|__tests__|fixtures)\/|\.(?:spec|test)\./u;

/** Keep templates, styles, tests and type files visible while excluding build settings. */
function selected(path)
{
  if (manifests.test(path))
    return !path.startsWith('libs/') || (!tests.test(path) && !path.includes('/src/'));
  if (path.startsWith('tests/fixtures/'))
    return false;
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

/** Follow worker replies and subscriptions back to Node's parent port, including local aliases. */
function usesParentPort(expression, checker)
{
  const target = original(expression, checker);
  const method = propertyName(target, checker);
  if (!['postMessage', 'on', 'once', 'addEventListener', 'start'].includes(method))
    return false;
  const port = importedBinding(target.expression, checker);
  return port?.name === 'parentPort' && ['node:worker_threads', 'worker_threads'].includes(port.path);
}

/** Match actual service constructors and globals, leaving unrelated local classes alone. */
function launchesService(node, checker)
{
  if (ts.isCallExpression(node))
    return startsListener(node.expression, checker) || usesParentPort(node.expression, checker);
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

/** Require the package that loads a workspace to declare it in the runtime graph. */
function checkDependency(node, owner, add)
{
  if (!owner || moduleReference(node) !== 'runtime')
    return;
  const dependency = /^@opencrane\/[^/]+/u.exec(node.text)?.[0];
  if (!dependency || dependency === owner.name)
    return;
  if (!Object.hasOwn(owner.dependencies ?? {}, dependency))
    add('runtime-dependency', node, dependency);
}

/** Keep a line number for the review and a stable identity when lines move. */
function inspectModule(file, checker, findings, owner)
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
    checkDependency(node, owner, add);
    checkAccess(node);
    if (library && launchesService(node, checker))
      add('service-entry', node, node.expression.getText());
    else if (library && ts.isCallExpression(node))
    {
      const rule = processRule(node, checker);
      if (rule)
        add(rule, node, node.expression.getText());
    }
    ts.forEachChild(node, visit);
  }

  for (const statement of file.statements)
    checkExports(statement, checker, add);
  const checkAccess = serviceAccess(file, checker, add);
  visit(file);
}

/** Split common npm command chains without treating quoted paths or messages as commands. */
function scriptCommands(script)
{
  const tokens = /(?:"(?:\\.|[^"\\])*"|'[^']*'|\\.|[^\s;&|"'\\])+|[;&|\n]+/gu;
  const commands = [];
  let words = [];
  for (const [part] of script.matchAll(tokens))
  {
    if (/^[;&|\n]+$/u.test(part))
    {
      if (words.length)
        commands.push(words);
      words = [];
      continue;
    }
    const unquoted = part.replace(/^(['"])(.*)\1$/u, '$2');
    words.push(unquoted.replace(/\\ /gu, ' '));
  }
  if (words.length)
    commands.push(words);
  return commands;
}

/** Locate the executable after environment settings and the repository's priority wrapper. */
function executableIndex(words)
{
  let index = 0;
  while (index < words.length)
  {
    const word = words[index];
    if (/^[A-Za-z_]\w*=/u.test(word) || ['env', 'exec'].includes(word))
      index++;
    else if (word === 'nice')
      index += words[index + 1] === '-n' ? 3 : 1;
    else if (word === 'npx' || (word === 'npm' && words[index + 1] === 'exec'))
    {
      index += word === 'npx' ? 1 : 2;
      while (['--', '--yes', '-y', '--no-install'].includes(words[index]))
        index++;
    }
    else
      break;
  }
  return index;
}

/** Consume runner flags and stop at the script itself. Later paths belong to that script. */
function scriptTarget(words)
{
  const index = executableIndex(words);
  const executable = words[index];
  if (!executable)
    return;
  if (!runners.has(basename(executable)))
    return executable.includes('/') ? executable : undefined;
  for (let cursor = index + 1; cursor < words.length; cursor++)
  {
    const word = words[cursor];
    if (word === '--')
      return words[cursor + 1];
    if (!word.startsWith('-'))
      return word;
    if (/^(?:-c|-e|-p|--check|--eval|--print|--test)(?:=|$)/u.test(word))
      return;
    if (runnerOptionsWithValue.has(word))
      cursor++;
  }
}

/** Resolve executable paths from their owning workspace, including an explicit directory change. */
function inspectManifest(path, manifest, findings)
{
  const folder = dirname(path);

  /** Preserve the name and target so a new launcher cannot inherit a previous allowance. */
  function checkTarget(location, directory, target)
  {
    if (!target)
      return;
    const sourcePath = join(directory, target);
    if (!/^libs\/(?:[^/]+\/)+src\//u.test(sourcePath) || tests.test(sourcePath))
      return;
    const detail = location + ' runs ' + sourcePath;
    findings.push({ rule: 'service-entry', path, detail });
  }

  if (typeof manifest.bin === 'string')
    checkTarget('bin', folder, manifest.bin);
  else
    for (const [name, target] of Object.entries(manifest.bin ?? {}))
      checkTarget('bin.' + name, folder, target);

  for (const [name, script] of Object.entries(manifest.scripts ?? {}))
  {
    let directory = folder;
    for (const words of scriptCommands(script))
    {
      if (words[0] === 'cd' && words[1])
        directory = join(directory, words[1]);
      else
        checkTarget('scripts.' + name, directory, scriptTarget(words));
    }
  }
}

/** Return the whole inventory, including unresolved issues from the original migration. */
export function inspectArchitecture(tree)
{
  const groups = new Map();
  const packages = new Map();
  const findings = [];
  const files = [];
  for (const path of tree.keys())
  {
    if (!selected(path))
      continue;
    if (manifests.test(path))
    {
      const manifest = JSON.parse(tree.get(path));
      packages.set(dirname(path), manifest);
      inspectManifest(path, manifest, findings);
      continue;
    }
    const folder = group(path, tree);
    groups.set(folder, (groups.get(folder) ?? 0) + 1);
    if (runtime.test(path) && !tests.test(path))
      files.push(path);
  }
  const program = sourceProgram(tree, files);
  const checker = program.getTypeChecker();
  for (const file of program.getSourceFiles())
  {
    const path = file.fileName;
    const application = /^apps\/[^/]+/u.exec(path);
    const folder = application?.[0] ?? group(path, tree);
    inspectModule(file, checker, findings, packages.get(folder));
  }
  for (const [path, count] of groups)
  {
    if (count <= fileLimit)
      continue;
    const rule = path.startsWith('apps/') ? 'app-folder' : 'library-review';
    findings.push({ rule, path, count });
  }
  return findings;
}

const reviewPath = /^(?:apps|libs|tests\/(?:events|integration))\//u;
const sizeActions = new Map([
  ['app-folder', 'Split folder'],
  ['library-review', 'Review library'],
]);

/** Put the largest groups first. Keep equal file counts in stable path order. */
function bySize(left, right)
{
  if (left.count !== right.count)
    return right.count - left.count;
  return left.path.localeCompare(right.path, 'en');
}

/** Give reviewers a path for every size finding without copying source into the job summary. */
export function sizeReview(current, blocked)
{
  const groups = [];
  for (const issue of current)
  {
    if (sizeActions.has(issue.rule) && reviewPath.test(issue.path) &&
        !issue.path.split('/').includes('..'))
      groups.push(issue);
  }
  if (!groups.length)
    return '';

  const blockingPaths = new Set();
  for (const issue of blocked)
  {
    if (sizeActions.has(issue.rule))
      blockingPaths.add(issue.path);
  }

  groups.sort(bySize);
  const rows = [
    '', '<details>', '<summary>Oversized app folders and libraries</summary>', '',
    '| Path | Files | Action | Finding |', '| --- | ---: | --- | --- |',
  ];
  for (const group of groups)
  {
    const action = sizeActions.get(group.rule);
    const status = blockingPaths.has(group.path) ? 'Blocking' : 'Existing';
    // A path can contain a backtick, a table separator or even a newline.
    const path = encodeURI(group.path);
    rows.push('| `' + path + '` | ' + group.count + ' | ' + action + ' | ' + status + ' |');
  }
  rows.push('', '</details>');
  return rows.join('\n') + '\n\n';
}

/** Print actionable paths and fail on every outstanding finding in strict mode. */
function main()
{
  const strict = process.argv.includes('--strict');
  const current = inspectArchitecture(workingTree(selected, roots));
  const prior = strict ? [] : inspectArchitecture(priorTree(qualityBase(), selected, roots));
  const blocked = regressions(prior, current);
  reportFindings('Architecture', current, blocked);
  publishTable(sizeReview(current, blocked));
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
