/** @file Check why code exists and count undocumented functions for gradual backfilling. */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { basename, extname } from 'node:path';

import ts from 'typescript';

import { baseCommit, formerLibraryPath } from './ci/baseline.mjs';

const roots = ['apps', 'libs', 'infra', 'tools', 'scripts', 'tests/fixtures'];
const printer = ts.createPrinter({ removeComments: true });

/** Check these reviewed modules in full, including their unchanged public values. */
const reviewedModules = [
  'apps/web/state/tools/tool-changes.ts',
  'apps/web/state/tools/tool-changes.types.ts',
  'apps/web/state/tools/tool-policy-choices.ts',
  'apps/web/state/tools/tool-policy.types.ts',
  'apps/web/state/tools/tool-review-value.ts',
  'libs/protocol/main/src/tool-definition.ts',
  'libs/protocol/main/src/tool-definition.types.ts',
  'libs/observability/main/src',
  'tests/fixtures/demo-mcp/src',
];

/** Preserve unusual file names and fail if Git cannot read the requested revision. */
function git(...args) {
  return execFileSync('git', args, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
}

/** Include new local files before staging and ignore files removed from the working tree. */
function sourceFiles(base, selectedRoots = roots)
{
  const paths = base
    ? git('diff', '--name-only', '--no-renames', '-z', base, '--', ...selectedRoots)
    : git('ls-files', '-z', '--', ...selectedRoots);
  const added = git('ls-files', '--others', '--exclude-standard', '-z', '--', ...selectedRoots);
  const files = new Set((paths + added).split('\0'));
  const selected = [...files].filter(isSource);
  return selected.sort();
}

/** Skip declarations and build output because they have no implementation to explain here. */
function isSource(file) {
  return /\.[cm]?[jt]sx?$/.test(file) && !/\.d\.[cm]?ts$/.test(file) &&
    !/\/(node_modules|dist|coverage|\.angular|out-tsc)\//.test(file) && existsSync(file);
}

/** Check shared fixture source like an app while counting its tests separately. */
function isTest(path)
{
  const file = path.replace(/^tests\/fixtures\//, '');
  return /\/(tests?|__tests__|fixtures|__fixtures__|__snapshots__)\//.test(file) ||
    /\.(test|spec)\.[cm]?[jt]sx?$/.test(file);
}

/** Look through type assertions and parentheses to find the actual binding or call argument. */
function outerExpression(node) {
  let parent = node.parent;
  while (ts.isParenthesizedExpression(parent) || ts.isAsExpression(parent) ||
      ts.isSatisfiesExpression(parent) || ts.isTypeAssertionExpression(parent) ||
      ts.isNonNullExpression(parent)) {
    node = parent;
    parent = node.parent;
  }
  return node;
}

/** Count methods and assigned functions by their visible name, including private members. */
function functionName(node, parent) {
  if (ts.isConstructorDeclaration(node)) return 'constructor';
  if (node.name) return node.name.getText();
  if (ts.isVariableDeclaration(parent) || ts.isPropertyDeclaration(parent) ||
      ts.isPropertyAssignment(parent) || ts.isParameter(parent) || ts.isBindingElement(parent)) {
    return parent.name.getText();
  }
  if (ts.isBinaryExpression(parent) && parent.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
    return parent.left.getText();
  }
  if (ts.isExportAssignment(parent)) return 'default';
}

/** Reject empty comments, placeholders and labels that repeat the name alone. */
function hasSummary(comment, name)
{
  const text = ts.getTextOfJSDocComment(comment)?.trim();
  if (!text || /^(?:todo|fixme|tbd|placeholder)\b/i.test(text))
    return false;
  const words = text.match(/[\p{L}\p{N}]+/gu);
  return words?.length > 1 && words.join('').toLowerCase() !== name.toLowerCase();
}

/** Read the actual tag so strings, ordinary comments and unrelated tags cannot introduce a file. */
function fileTag(doc)
{
  for (const tag of doc?.tags ?? [])
  {
    if (tag.tagName.text === 'file')
      return tag;
  }
}

/** Use the last attached block for a value. An @file block belongs only to the file. */
function hasValueSummary(statement, name)
{
  const doc = statement.jsDoc?.at(-1);
  if (!doc || fileTag(doc))
    return false;
  const identifier = name.replace(/[_$]/gu, '');
  return hasSummary(doc.comment, identifier);
}

/** Match exports to their local declarations even when an alias comes before the declaration. */
function localValueExports(statements)
{
  const names = new Set();
  for (const statement of statements)
  {
    if (ts.isExportAssignment(statement))
    {
      const value = ts.skipOuterExpressions(statement.expression);
      if (ts.isIdentifier(value))
        names.add(value.text);
      continue;
    }
    if (!ts.isExportDeclaration(statement) || statement.isTypeOnly || statement.moduleSpecifier)
      continue;
    const clause = statement.exportClause;
    if (!clause || !ts.isNamedExports(clause))
      continue;
    for (const item of clause.elements)
    {
      if (!item.isTypeOnly)
        names.add((item.propertyName ?? item.name).text);
    }
  }
  return names;
}

/** Follow destructuring into local binding names, skipping omitted array elements. */
function collectBindings(binding, names)
{
  if (ts.isIdentifier(binding))
  {
    names.push(binding.text);
    return;
  }
  for (const element of binding.elements)
  {
    if (ts.isBindingElement(element))
      collectBindings(element.name, names);
  }
}

/** Require each public constant to have a declaration and purpose of its own. */
function checkConstants(statement, exported, report)
{
  const declarations = statement.declarationList;
  if (!(declarations.flags & ts.NodeFlags.Const))
    return;
  const direct = ts.getCombinedModifierFlags(statement) & ts.ModifierFlags.Export;
  const names = [];
  for (const declaration of declarations.declarations)
    collectBindings(declaration.name, names);
  for (const name of names)
  {
    if (!direct && !exported.has(name))
      continue;
    if (names.length !== 1 || !hasValueSummary(statement, name))
      report(statement, name);
  }
}

/** A default identifier has a declaration elsewhere. An inline default has only this statement. */
function inlineDefault(statement)
{
  if (ts.isExportAssignment(statement))
    return !ts.isIdentifier(ts.skipOuterExpressions(statement.expression));
  if (!ts.isFunctionDeclaration(statement) && !ts.isClassDeclaration(statement))
    return false;
  return !statement.name && (ts.getCombinedModifierFlags(statement) & ts.ModifierFlags.Default);
}

/** Inspect the first JSDoc block and each value exported by this module. */
function inspectModule(file, failures)
{
  const code = readFileSync(file, 'utf8');
  const source = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true);
  const first = source.statements[0] ?? source.endOfFileToken;
  const introduction = fileTag(first.jsDoc?.[0]);
  const fileName = basename(file, extname(file));
  const title = fileName.replace(/[^\p{L}\p{N}]/gu, '');
  if (!hasSummary(introduction?.comment, title))
    failures.push(file + ':1 @file');

  /** Identify the declaration that needs a separate summary, including local aliases. */
  function report(statement, name)
  {
    const position = source.getLineAndCharacterOfPosition(statement.getStart());
    failures.push(file + ':' + (position.line + 1) + ' ' + name);
  }

  const exported = localValueExports(source.statements);
  for (const statement of source.statements)
  {
    if (ts.isVariableStatement(statement))
      checkConstants(statement, exported, report);
    if (inlineDefault(statement) && !hasValueSummary(statement, 'default'))
      report(statement, 'default');
  }
}

/** Inspect selected production files in full, even when the base revision lacks a summary too. */
function checkModules(paths)
{
  const failures = [];
  const files = sourceFiles(undefined, paths);
  let count = 0;
  for (const file of files)
  {
    if (isTest(file))
      continue;
    inspectModule(file, failures);
    count++;
  }
  if (failures.length)
  {
    console.error('Start each module with /** @file ... */ and document each public value separately.');
    console.error(failures.join('\n'));
    process.exitCode = 1;
  }
  else if (count)
    console.log(`Checked file introductions and public values in ${count} modules.`);
  return count;
}

/** Fail an incomplete path request without falling back to checking unrelated files. */
function checkRequestedModules(paths)
{
  if (!paths.length || !paths.every(existsSync))
  {
    console.error('Pass existing module files or folders after --modules.');
    process.exitCode = 1;
    return;
  }
  const count = checkModules(paths);
  if (!count)
  {
    console.error('No production JavaScript or TypeScript files found in the selected paths.');
    process.exitCode = 1;
  }
}

/** Require a summary above the implementation or its binding. Tags alone give no purpose. */
function hasPurpose(node, name) {
  const binding = outerExpression(node);
  const declaration = binding.parent;
  if (ts.isVariableDeclaration(declaration) && ts.isVariableDeclarationList(declaration.parent) &&
      declaration.parent.declarations.length > 1) return false;
  for (const doc of ts.getJSDocCommentsAndTags(binding)) {
    if (!ts.isJSDoc(doc)) continue;
    if (hasSummary(doc.comment, name))
      return true;
  }
  return false;
}

/** Visit implementations once, including local helpers, without counting overload signatures. */
function inspect(file, code, visit) {
  const source = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true);
  /** Descend into named and anonymous bodies so local helpers inherit the same checks. */
  function walk(node) {
    if (ts.isFunctionLike(node) && node.body) {
      const expression = outerExpression(node);
      const parent = expression.parent;
      const name = functionName(node, parent);
      const line = source.getLineAndCharacterOfPosition(node.getStart()).line + 1;
      const callback = (ts.isCallExpression(parent) || ts.isNewExpression(parent)) &&
        parent.arguments?.includes(expression);
      visit({ node, name, callback, location: file + ':' + line, documented: name && hasPurpose(node, name) });
    }
    ts.forEachChild(node, walk);
  }
  walk(source);
}

/** Match old omissions within the same file and owner, including separate copies of a helper. */
function omissions(file, code) {
  const missing = new Map();
  /** Keep the source text so an edited implementation needs its own explanation. */
  function record({ node, name, documented, location }) {
    if (!name || documented) return;
    const owners = [];
    for (let parent = node.parent; parent; parent = parent.parent) {
      if (parent.name) owners.push(parent.name.getText());
    }
    const key = JSON.stringify([owners, name, node.getText()]);
    const entries = missing.get(key) ?? [];
    entries.push(location + ' ' + name);
    missing.set(key, entries);
  }
  inspect(file, code, record);
  return missing;
}

/** Allow only unchanged, previously undocumented functions until their owners backfill them. */
function check(base) {
  const previous = new Set(base ? git('ls-tree', '-r', '--name-only', '-z', base, '--', ...roots).split('\0') : []);
  const failures = [];
  for (const file of sourceFiles(base)) {
    if (isTest(file)) continue;
    const current = omissions(file, readFileSync(file, 'utf8'));
    if (!current.size) continue;
    const path = previous.has(file) ? file : formerLibraryPath(file);
    const before = previous.has(path) ? omissions(path, git('show', base + ':' + path)) : new Map();
    for (const [key, entries] of current) {
      failures.push(...entries.slice(before.get(key)?.length ?? 0));
    }
  }
  if (failures.length) {
    console.error('Explain why each named function is needed in a /** ... */ summary.');
    console.error(failures.join('\n'));
    process.exitCode = 1;
    return;
  }
  console.log('Named functions pass the JSDoc check.');
}

/** Keep test callbacks visible for comparison without mixing them into the production backlog. */
function totals() {
  return { named: 0, documented: 0, anonymous: 0, callbacks: 0 };
}

/** Report matching bodies for review. Different callers can need different contracts. */
function audit() {
  const counts = { source: totals(), tests: totals() };
  const bodies = new Map();
  for (const file of sourceFiles()) {
    const test = isTest(file);
    const count = test ? counts.tests : counts.source;
    /** Compare printed multi-statement blocks to omit most trivial delegates and formatting noise. */
    function measure({ node, name, documented, callback, location }) {
      if (!name) {
        count.anonymous++;
        if (callback) count.callbacks++;
        return;
      }
      count.named++;
      if (documented) count.documented++;
      if (test || !(node.body.statements?.length >= 2)) return;
      const body = printer.printNode(ts.EmitHint.Unspecified, node.body, node.getSourceFile());
      const key = name + '\0' + body;
      const group = bodies.get(key) ?? { name, files: new Set(), locations: [] };
      group.files.add(file);
      group.locations.push(location);
      bodies.set(key, group);
    }
    inspect(file, readFileSync(file, 'utf8'), measure);
  }
  const duplicates = [];
  for (const { files, name, locations } of bodies.values()) {
    if (files.size > 1) duplicates.push({ name, locations });
  }
  console.log(JSON.stringify({ ...counts, duplicates }, null, 2));
}

/** Compare local edits against HEAD without a remote and scan the whole first commit. */
function localBase() {
  const base = baseCommit();
  if (base) return base;
  return git('rev-list', '--max-count=1', '--all') ? 'HEAD' : undefined;
}

if (process.argv.includes('--audit'))
  audit();
else if (process.argv.includes('--all'))
  check(undefined);
else if (process.argv[2] === '--modules')
  checkRequestedModules(process.argv.slice(3));
else
{
  check(localBase());
  checkModules(reviewedModules);
}
