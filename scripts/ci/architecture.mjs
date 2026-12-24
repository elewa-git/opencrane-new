/** @file Flag oversized workspaces, indirect exports and services launched from libraries. */
import { dirname } from 'node:path/posix';
import { pathToFileURL } from 'node:url';

import ts from 'typescript';

import { qualityBase } from './baseline.mjs';
import { priorTree, workingTree } from './quality-files.mjs';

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

/** Match aliases and namespace imports, including a local export list below the import. */
function importedNames(file)
{
  const names = new Map();
  for (const statement of file.statements)
  {
    if (!ts.isImportDeclaration(statement) || !statement.importClause)
      continue;
    const { name, namedBindings } = statement.importClause;
    const owner = statement.moduleSpecifier.text;
    if (name)
      names.set(name.text, owner);
    if (!namedBindings)
      continue;
    if (ts.isNamespaceImport(namedBindings))
      names.set(namedBindings.name.text, owner);
    else
      for (const item of namedBindings.elements)
        names.set(item.name.text, owner);
  }
  return names;
}

/** Report individual names so adding one item to an old export list cannot pass unnoticed. */
function checkExports(node, names, add)
{
  if (ts.isExportAssignment(node) && ts.isIdentifier(node.expression) && names.has(node.expression.text))
    add('barrel', node, names.get(node.expression.text) + ' default ' + node.expression.text);
  if (!ts.isExportDeclaration(node))
    return;
  const target = node.moduleSpecifier?.text;
  if (!node.exportClause || ts.isNamespaceExport(node.exportClause))
  {
    add('barrel', node, target + ' *');
    return;
  }
  for (const item of node.exportClause.elements)
  {
    const local = item.propertyName ?? item.name;
    const owner = target ?? names.get(local.text);
    if (owner)
      add('barrel', item, owner + ' ' + local.text + ' as ' + item.name.text);
  }
}

/** Detect live listeners and worker launchers without matching comments or example strings. */
function launchesService(node)
{
  if (ts.isNewExpression(node))
    return ['Worker', 'WebSocketServer'].includes(node.expression.getText());
  if (!ts.isCallExpression(node))
    return false;
  if (ts.isPropertyAccessExpression(node.expression))
    return node.expression.name.text === 'listen';
  if (ts.isElementAccessExpression(node.expression))
    return node.expression.argumentExpression.text === 'listen';
  return false;
}

/** Keep a line number for the review and a stable identity when lines move. */
function inspectModule(path, text, findings)
{
  const file = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
  const names = importedNames(file);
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
    if (launchesService(node))
      add('service-entry', node, node.expression.getText());
    ts.forEachChild(node, visit);
  }

  for (const statement of file.statements)
    checkExports(statement, names, add);
  if (library)
    visit(file);
}

/** Return the whole inventory, including unresolved issues from the original migration. */
export function inspectArchitecture(tree)
{
  const groups = new Map();
  const findings = [];
  for (const [path, text] of tree)
  {
    if (!selected(path) || !source.test(path))
      continue;
    const folder = group(path, tree);
    groups.set(folder, (groups.get(folder) ?? 0) + 1);
    if (runtime.test(path) && !tests.test(path))
      inspectModule(path, text, findings);
  }
  for (const [path, count] of groups)
  {
    if (count <= fileLimit)
      continue;
    const rule = path.startsWith('libs/') ? 'library-review' : 'app-folder';
    findings.push({ rule, path, count });
  }
  return findings;
}

/** Use one allowance for one previous finding, never for a different file or export. */
export function regressions(before, after)
{
  const allowances = new Map();
  const added = [];
  for (const issue of before)
  {
    const key = JSON.stringify([issue.rule, issue.path, issue.detail]);
    allowances.set(key, (allowances.get(key) ?? 0) + (issue.count ?? 1));
  }
  for (const issue of after)
  {
    const key = JSON.stringify([issue.rule, issue.path, issue.detail]);
    const remaining = (allowances.get(key) ?? 0) - (issue.count ?? 1);
    if (remaining < 0)
      added.push(issue);
    allowances.set(key, remaining);
  }
  return added;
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
