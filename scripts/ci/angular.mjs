/** @file Keep Angular rendering in components, mutable state in stores and contracts in libraries. */

import { basename, dirname, join } from 'node:path/posix';
import { pathToFileURL } from 'node:url';

import ts from 'typescript';

import { angularNames, identifier, operation, requestSites } from '../check-web-requests.mjs';
import { inspectTemplate } from './angular-templates.mjs';
import { qualityBase } from './baseline.mjs';
import { priorTree, regressions, workingTree } from './quality-files.mjs';

const app = 'apps/web/src/app/';
const state = 'apps/web/state/';
const shells = new Set([app + 'app.component.ts', app + 'app-page.component.ts']);
const feature = /^apps\/web\/src\/app\/features\/[a-z0-9-]+\//u;
const store = /^apps\/web\/state\/[a-z0-9-]+\//u;
const componentFile = /^[a-z0-9]+(?:-[a-z0-9]+)*\.component\.ts$/u;
const storeFile = /^[a-z0-9]+(?:-[a-z0-9]+)*\.store\.ts$/u;
const stateFactories = new Set([
  'signal', 'linkedSignal', 'model', 'resource', 'httpResource', 'rxResource',
  'BehaviorSubject', 'Subject', 'ReplaySubject', 'FormControl', 'FormGroup',
]);
const oldBindings = new Set(['Input', 'Output', 'ViewChild', 'ViewChildren', 'ContentChild', 'ContentChildren']);
const mutations = new Set(['set', 'update', 'mutate', 'next']);
const timers = new Set(['setTimeout', 'setInterval']);
const parsing = new Set(['parse', 'safeParse', 'parseAsync', 'safeParseAsync', 'json']);

/** Inspect all production TypeScript, including a screen outside its intended location. */
function selected(path)
{
  return path.startsWith('apps/web/') && !path.startsWith('apps/web/test/') &&
    /\.(?:ts|html)$/u.test(path) &&
    !/\.(?:spec|test|d)\.ts$/u.test(path);
}

/** Keep references to aliases and namespace members visible to the same checks. */
function nameOf(expression, names)
{
  if (ts.isPropertyAccessExpression(expression) && expression.name.text === 'required')
    return identifier(expression.expression, names);
  return identifier(expression, names);
}

/** Locate the component metadata without relying on file names or decorator spelling. */
function componentMetadata(declaration, names)
{
  for (const decorator of ts.getDecorators(declaration) ?? [])
  {
    const call = decorator.expression;
    if (ts.isCallExpression(call) && identifier(call.expression, names) === 'Component')
      return call;
  }
}

/** Match the external template and stylesheet names to the component that declares them. */
function resource(context, node, isTemplate)
{
  const { path, report } = context;
  const suffix = isTemplate ? '.html' : '.css';
  const expected = path.slice(0, -3) + suffix;
  if (!ts.isStringLiteralLike(node) || join(dirname(path), node.text) !== expected)
    report('component-resource', node);
}

/** A screen should be standalone and should only update when its inputs or signals change. */
function metadata(context, call)
{
  const { names, report, path, findings } = context;
  const options = call.arguments[0];
  let onPush = false;
  if (options && ts.isObjectLiteralExpression(options))
  {
    for (const field of options.properties)
    {
      if (!ts.isPropertyAssignment(field))
        continue;
      const value = field.initializer;
      const key = field.name.text;
      if (key === 'changeDetection')
        onPush = identifier(value, names) === 'OnPush';
      if (key === 'standalone' && value.kind !== ts.SyntaxKind.TrueKeyword)
        report('component-standalone', field);
      if (key === 'templateUrl' || key === 'styleUrl')
        resource(context, value, key === 'templateUrl');
      if (key === 'styleUrls' && ts.isArrayLiteralExpression(value))
        for (const item of value.elements)
          resource(context, item, false);
      if (key === 'template' && ts.isStringLiteralLike(value))
        inspectTemplate(path, value.text, findings, context.line(value));
    }
  }
  if (!onPush)
    report('component-on-push', call, call.parent.parent.name?.text);
}

/** Check each declaration even when a module includes more than one decorated class. */
function screen(context, declaration, call)
{
  const { path, names, report } = context;
  const name = declaration.name?.text ?? 'anonymous';
  if (!feature.test(path) && !path.startsWith(app + 'elements/') && !shells.has(path))
    report('component-path', declaration, name);
  if (!componentFile.test(basename(path)) || !name.endsWith('Component'))
    report('component-name', declaration, name);
  metadata(context, call);
  for (const member of declaration.members)
  {
    if (ts.isConstructorDeclaration(member) && member.parameters.length)
      report('component-inject', member, name);
    if (ts.isPropertyDeclaration(member) && !hasModifier(member, ts.SyntaxKind.ReadonlyKeyword))
      report('component-state', member, name + '.' + member.name.getText());
    for (const decorator of ts.getDecorators(member) ?? [])
    {
      const expression = decorator.expression;
      const target = ts.isCallExpression(expression) ? expression.expression : expression;
      if (oldBindings.has(identifier(target, names)))
        report('component-input', decorator);
    }
  }
}

/** Do not report a local variable update as a change to component-owned data. */
function ownField(node)
{
  while (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node))
  {
    if (ts.isPropertyAccessExpression(node) && node.name.text === 'nativeElement')
      return false;
    node = node.expression;
  }
  return node.kind === ts.SyntaxKind.ThisKeyword;
}

/** Separate direct assignments and increment operators from equality tests. */
function assignment(node)
{
  if (ts.isBinaryExpression(node))
    return ts.isAssignmentOperator(node.operatorToken.kind) && ownField(node.left);
  if (ts.isPostfixUnaryExpression(node) || ts.isPrefixUnaryExpression(node))
    return (node.operator === ts.SyntaxKind.PlusPlusToken ||
      node.operator === ts.SyntaxKind.MinusMinusToken) && ownField(node.operand);
  return false;
}

/** Permit concrete protocol types and display values. Leave reply validation to the store. */
function validatorImport(node)
{
  if (node.importClause?.isTypeOnly)
    return false;
  const module = node.moduleSpecifier.text;
  if (module === 'zod' || module.startsWith('zod/'))
    return true;
  const bindings = node.importClause?.namedBindings;
  if (!bindings || !ts.isNamedImports(bindings))
    return false;
  for (const specifier of bindings.elements)
  {
    if (specifier.isTypeOnly)
      continue;
    const name = (specifier.propertyName ?? specifier.name).text;
    if (/(Schema|Validator)$/u.test(name))
      return true;
    if (module.startsWith('@opencrane/') && /^(validate|parse|decode)[A-Z]/u.test(name))
      return true;
  }
  return false;
}

/** Follow a renamed component import even if the module path has no component suffix. */
function importsComponent(node)
{
  if (/\.component(?:\.[jt]s)?$/u.test(node.moduleSpecifier.text))
    return true;
  const bindings = node.importClause?.namedBindings;
  if (bindings && ts.isNamedImports(bindings))
    for (const entry of bindings.elements)
      if ((entry.propertyName ?? entry.name).text.endsWith('Component'))
        return true;
  return false;
}

/** Reusable elements take inputs and emit actions without importing screens or a store. */
function imports(context, node)
{
  const { path, report, component, inState } = context;
  const owner = node.moduleSpecifier.text;
  if (inState && importsComponent(node))
    report('store-component', node);
  if (!component)
    return;
  if (validatorImport(node))
    report('component-validator', node);
  if (!path.startsWith(app + 'elements/') || !/(?:^|\/)(?:features|state)\//u.test(owner))
    return;
  const clause = node.importClause;
  if (!clause?.isTypeOnly)
    report('element-feature', node);
}

/** A named store belongs in a state domain. Only its private fields may own mutable signals. */
function stateClass(context, declaration)
{
  const { path, report, names } = context;
  const name = declaration.name?.text ?? 'anonymous';
  const named = name.endsWith('Store');
  const writable = writableMembers(declaration, names);
  if (!named && !writable.length && !path.endsWith('.store.ts'))
    return;
  if (!named && !writable.length && !hasModifier(declaration, ts.SyntaxKind.ExportKeyword))
    return;
  if (!store.test(path))
    report('store-path', declaration, name);
  if (!named || !storeFile.test(basename(path)))
    report('store-name', declaration, name);
  for (const member of writable)
  {
    if (!ts.isPrivateIdentifier(member.name) && !hasModifier(member, ts.SyntaxKind.PrivateKeyword))
      report('store-private', member);
  }
}

/** Find a store by its writable signals even if its class and filename both omit Store. */
function writableMembers(declaration, names)
{
  const writable = [];
  for (const member of declaration.members)
  {
    if (!ts.isPropertyDeclaration(member) || !member.initializer)
      continue;
    const initial = member.initializer;
    if (!ts.isCallExpression(initial) && !ts.isNewExpression(initial))
      continue;
    if (stateFactories.has(nameOf(initial.expression, names)))
      writable.push(member);
  }
  return writable;
}

/** Share modifier checks between the component and store rules. */
function hasModifier(node, kind)
{
  for (const modifier of ts.getModifiers(node) ?? [])
    if (modifier.kind === kind)
      return true;
  return false;
}

/** Check the entire component file, including helpers moved outside the decorated class. */
function screenCode(context, node)
{
  const { names, report } = context;
  if (assignment(node))
    report('component-state', node);
  if (!ts.isCallExpression(node) && !ts.isNewExpression(node))
    return;
  const target = node.expression;
  const name = nameOf(target, names);
  if (stateFactories.has(name) || (mutations.has(name) && ownField(target)))
    report('component-state', node);
  if (timers.has(name))
    report('component-timer', node);
  if (!parsing.has(name) || !ts.isPropertyAccessExpression(target))
    return;
  if (!ts.isIdentifier(target.expression) || target.expression.text !== 'Date')
    report('component-validator', node);
}

/** Require a store to check a JSON reply before returning it or putting it into a signal. */
function storeReply(context, node)
{
  if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression))
    return;
  if (node.expression.name.text !== 'json')
    return;
  let use = node.parent;
  while (ts.isAwaitExpression(use) || ts.isParenthesizedExpression(use) ||
    ts.isAsExpression(use) || ts.isTypeAssertionExpression(use))
    use = use.parent;
  if (ts.isReturnStatement(use) || ts.isArrowFunction(use))
    context.report('store-reply', node);
  if (ts.isCallExpression(use) && identifier(use.expression, context.names) === 'set')
    context.report('store-reply', node);
}

/** Follow local names for Angular imports and RxJS subjects before checking fields or calls. */
function localNames(file)
{
  const names = angularNames(file);
  for (const statement of file.statements)
  {
    if (ts.isImportDeclaration(statement) && statement.moduleSpecifier.text === 'rxjs')
    {
      const bindings = statement.importClause?.namedBindings;
      if (bindings && ts.isNamedImports(bindings))
        for (const entry of bindings.elements)
          names.set(entry.name.text, (entry.propertyName ?? entry.name).text);
    }
    if (!ts.isVariableStatement(statement))
      continue;
    for (const declaration of statement.declarationList.declarations)
    {
      if (!ts.isIdentifier(declaration.name) || !declaration.initializer)
        continue;
      const name = nameOf(declaration.initializer, names);
      if (stateFactories.has(name) || timers.has(name) || name === 'Component')
        names.set(declaration.name.text, name);
    }
  }
  return names;
}

/** Keep the operation, expression and path in each finding so existing debt cannot be reassigned. */
function inspectFile(path, text, findings)
{
  const file = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
  const names = localNames(file);

  /** Display the actual line but allow a change that only moves it within the same operation. */
  function line(node)
  {
    return file.getLineAndCharacterOfPosition(node.getStart()).line + 1;
  }

  /** Include the exact source for each decision without depending on its line number. */
  function report(rule, node, detail)
  {
    const site = detail ?? operation(node) + ' ' + node.getText();
    findings.push({ rule, path, line: line(node), detail: site });
  }

  const context = {
    path, names, line, report, findings, inState: path.startsWith(state), component: false,
  };
  for (const declaration of file.statements)
  {
    if (!ts.isClassDeclaration(declaration))
      continue;
    const call = componentMetadata(declaration, names);
    if (call)
    {
      context.component = true;
      screen(context, declaration, call);
    }
    else
      stateClass(context, declaration);
  }

  /** Follow nested operations so a local callback cannot bypass the declaration checks. */
  function visit(node)
  {
    if (ts.isImportDeclaration(node))
      imports(context, node);
    if (context.component)
      screenCode(context, node);
    if (context.inState)
      storeReply(context, node);
    ts.forEachChild(node, visit);
  }

  visit(file);
  if (context.component || feature.test(path))
    for (const detail of requestSites(path, text))
      findings.push({ rule: 'component-request', path, detail });
}

/** Count every legacy issue, including those that remain under the current comparison. */
export function inspectAngular(tree)
{
  const findings = [];
  for (const [path, text] of tree)
  {
    if (!selected(path))
      continue;
    if (path.endsWith('.ts'))
      inspectFile(path, text, findings);
    else if (path.startsWith(app))
      inspectTemplate(path, text, findings);
  }
  return findings;
}

/** Show current totals and block additions unless the caller asks for a full audit. */
function main()
{
  const current = inspectAngular(workingTree(selected));
  const strict = process.argv.includes('--strict');
  const before = strict ? [] : inspectAngular(priorTree(qualityBase(), selected));
  const blocked = regressions(before, current);
  const totals = new Map();
  for (const issue of current)
    totals.set(issue.rule, (totals.get(issue.rule) ?? 0) + 1);
  console.log('Outstanding Angular findings', Object.fromEntries(totals));
  for (const issue of blocked)
    console.error(issue.path + (issue.line ? ':' + issue.line : ''), issue.rule, issue.detail);
  if (blocked.length)
    process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main();
