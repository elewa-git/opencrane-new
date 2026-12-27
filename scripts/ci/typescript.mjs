/** @file Check the syntax of TypeScript implementations and exported contracts against Git. */

import { pathToFileURL } from 'node:url';

import ts from 'typescript';

import { movedSources } from './module-moves.mjs';
import { qualityBase } from './baseline.mjs';
import { declaration, sourceProgram } from './bindings.mjs';
import {
  declarationName, recordDeclarations, transferredDeclarations,
} from './declaration-moves.mjs';
import { priorTree, regressions, reportFindings, workingTree } from './quality-files.mjs';

// Match ESLint's production limit in tests and shared fixtures as well.
const parameterLimit = 5;
// Keep the exception to Vitest matchers. A method beginning with “to” is not necessarily a test.
const vitestMatchers = new Set([
  'toBe', 'toBeCalled', 'toBeCalledTimes', 'toBeCalledWith', 'toBeCloseTo', 'toBeDefined',
  'toBeFalsy', 'toBeGreaterThan', 'toBeGreaterThanOrEqual', 'toBeInstanceOf', 'toBeLessThan',
  'toBeLessThanOrEqual', 'toBeNaN', 'toBeNull', 'toBeNullable', 'toBeOneOf', 'toBeTruthy',
  'toBeTypeOf', 'toBeUndefined', 'toContain', 'toContainEqual', 'toEqual', 'toHaveBeenCalled',
  'toHaveBeenCalledAfter', 'toHaveBeenCalledBefore', 'toHaveBeenCalledExactlyOnceWith',
  'toHaveBeenCalledOnce', 'toHaveBeenCalledTimes', 'toHaveBeenCalledWith',
  'toHaveBeenLastCalledWith', 'toHaveBeenNthCalledWith', 'toHaveLastResolvedWith',
  'toHaveLastReturnedWith', 'toHaveLength', 'toHaveNthResolvedWith', 'toHaveNthReturnedWith',
  'toHaveProperty', 'toHaveResolved', 'toHaveResolvedTimes', 'toHaveResolvedWith',
  'toHaveReturned', 'toHaveReturnedTimes', 'toHaveReturnedWith', 'toMatch', 'toMatchFileSnapshot',
  'toMatchInlineSnapshot', 'toMatchObject', 'toMatchSnapshot', 'toReturn', 'toReturnTimes',
  'toReturnWith', 'toSatisfy', 'toStrictEqual', 'toThrow', 'toThrowError',
  'toThrowErrorMatchingInlineSnapshot', 'toThrowErrorMatchingSnapshot',
]);

const syntaxScope = { distinguishExports: true };
const decisionKinds = new Set([
  ts.SyntaxKind.IfStatement, ts.SyntaxKind.SwitchStatement, ts.SyntaxKind.CaseClause,
  ts.SyntaxKind.ForStatement, ts.SyntaxKind.ForOfStatement, ts.SyntaxKind.ForInStatement,
  ts.SyntaxKind.WhileStatement, ts.SyntaxKind.DoStatement, ts.SyntaxKind.CatchClause,
]);

/** Include tests and fixtures in the same inventory as application code. */
function selected(path)
{
  return /\.(?:[cm]?ts|tsx)$/u.test(path);
}

/** Keep the name of the implementation, including a method's class and an assigned function. */
function owner(node)
{
  const names = [];
  for (let parent = node; parent; parent = parent.parent)
  {
    if (ts.isConstructorDeclaration(parent))
      names.unshift('constructor');
    if (!parent.name)
      continue;
    if (ts.isFunctionLike(parent) || ts.isClassLike(parent) ||
      ts.isVariableDeclaration(parent) || ts.isPropertyDeclaration(parent))
      names.unshift(parent.name.getText());
  }
  return names.join('.') || 'module';
}

/** Do not mistake a return type's braces or a class decorator for the opening brace. */
function openingBrace(context, node, token, rule)
{
  const previous = ts.findPrecedingToken(token.getStart(), context.source);
  if (previous && context.line(previous.end - 1) === context.line(token.getStart()))
    context.report(rule, token, owner(node));
}

/** A declared name or an assignment provides a stable name. Inline callbacks do not. */
function named(node)
{
  if (node.name || ts.isConstructorDeclaration(node))
    return true;
  const parent = node.parent;
  return ts.isVariableDeclaration(parent) || ts.isPropertyDeclaration(parent) ||
    ts.isPropertyAssignment(parent);
}

/** Keep named operations small enough to call with real arguments rather than inline shapes. */
function implementation(context, node)
{
  if (!named(node))
    context.report('named-function', node, owner(node) + ' ' + node.getText());
  if (ts.isBlock(node.body))
    openingBrace(context, node, node.body, 'function-brace');
  let count = 0;
  for (const parameter of node.parameters)
  {
    if (ts.isIdentifier(parameter.name) && parameter.name.text === 'this')
      continue;
    count++;
    if (parameter.type && ts.isTypeLiteralNode(parameter.type))
      context.report('parameter-object', parameter);
  }
  if (count > parameterLimit)
    context.report('parameter-limit', node, owner(node) + ' (' + count + ')');
}

/** Relate a one-line if to its closing parenthesis, including a condition on several lines. */
function ifBody(context, node)
{
  const body = node.thenStatement;
  const first = ts.isBlock(body) ? body.statements[0] : body;
  if (!first)
    return;
  const close = ts.findPrecedingToken(body.getStart(), context.source);
  if (close && context.line(close.getStart()) === context.line(first.getStart()))
    context.report('if-body', first, owner(node) + ' if (' + node.expression.getText() + ')');
}

/** Do not associate a nested function's own conditional with an enclosing ternary. */
function insideConditional(node)
{
  for (let parent = node.parent; parent; parent = parent.parent)
  {
    if (ts.isConditionalExpression(parent))
      return true;
    if (ts.isFunctionLike(parent) || ts.isStatement(parent))
      return false;
  }
  return false;
}

/** Count branch points on the line where the decision is written. */
function decision(context, node)
{
  const conditional = ts.isConditionalExpression(node);
  if (!conditional && !decisionKinds.has(node.kind))
    return;
  const token = conditional ? node.questionToken : node;
  const line = context.line(token.getStart());
  if (context.decisions.has(line))
    context.report('decisions', token, owner(node) + ' ' + ts.SyntaxKind[node.kind]);
  context.decisions.add(line);
  if (conditional && insideConditional(node))
    context.report('nested-ternary', node);
}

/** Unwrap harmless notation without descending into an argument or another statement. */
function unwrap(node)
{
  let current = node;
  while (ts.isParenthesizedExpression(current) || ts.isNonNullExpression(current) ||
    ts.isAsExpression(current) || ts.isTypeAssertionExpression(current) ||
    ts.isAwaitExpression(current) || ts.isSatisfiesExpression(current))
    current = current.expression;
  return current;
}

/** A second method on the result of a call needs a named intermediate value. */
function chained(node)
{
  let receiver = unwrap(node);
  while (ts.isPropertyAccessExpression(receiver) || ts.isElementAccessExpression(receiver))
    receiver = unwrap(receiver.expression);
  return ts.isCallExpression(receiver);
}

/** Bind only tests that use Vitest so shadowed names still count as ordinary calls. */
function testProgram(path, text)
{
  const testFile = /(?:^tests?\/|\/test\/|\.(?:test|spec)\.[cm]?tsx?$)/u.test(path);
  if (!testFile || !text.includes('vitest'))
    return;
  return sourceProgram(new Map([[path, text]]), [path]);
}

/** Treat a direct Vitest matcher as one assertion. Its operands still receive normal checks. */
function directAssertion(context, target)
{
  if (!context.program || !ts.isPropertyAccessExpression(target))
    return false;
  if (!vitestMatchers.has(target.name.text) || ts.isOptionalChain(target.parent))
    return false;
  let receiver = target.expression;
  if (ts.isPropertyAccessExpression(receiver) && receiver.name.text === 'not')
    receiver = receiver.expression;
  if (ts.isPropertyAccessExpression(receiver) && ['resolves', 'rejects'].includes(receiver.name.text))
    receiver = receiver.expression;
  if (!ts.isCallExpression(receiver) || !ts.isIdentifier(receiver.expression))
    return false;
  const binding = declaration(receiver.expression, context.program.getTypeChecker());
  if (!binding || !ts.isImportSpecifier(binding) || ts.isTypeOnlyImportDeclaration(binding))
    return false;
  const entry = ts.findAncestor(binding, ts.isImportDeclaration);
  const imported = binding.propertyName ?? binding.name;
  return entry.moduleSpecifier.text === 'vitest' && imported.text === 'expect';
}

/** Count map and filter once per statement, even for sibling calls passed to another method. */
function collection(context, node, method)
{
  const callback = node.arguments[0];
  if (callback && !ts.isIdentifier(callback) && !ts.isPropertyAccessExpression(callback))
    context.report('collection-callback', callback);
  const statement = ts.findAncestor(node, ts.isStatement) ?? context.source;
  if (context.collections.has(statement))
    context.report('collection-steps', node, owner(node) + ' ' + method);
  context.collections.add(statement);
}

/** Check optional calls and literal bracket access in addition to ordinary method calls. */
function call(context, node)
{
  const target = unwrap(node.expression);
  if (!ts.isPropertyAccessExpression(target) && !ts.isElementAccessExpression(target))
    return;
  const method = ts.isPropertyAccessExpression(target) ? target.name.text : target.argumentExpression.text;
  if (chained(target.expression) && !directAssertion(context, target))
    context.report('call-chain', target, owner(node) + ' ' + target.getText());
  if (method === 'map' || method === 'filter')
    collection(context, node, method);
}

/** Follow local export lists so a second statement cannot hide the public contract. */
function publicContracts(context)
{
  const source = context.source;
  if (/\.(?:types|model|d)\.[cm]?tsx?$/u.test(source.fileName))
    return;
  const names = new Set();
  for (const statement of source.statements)
  {
    if (!ts.isExportDeclaration(statement) || statement.moduleSpecifier)
      continue;
    if (!statement.exportClause || !ts.isNamedExports(statement.exportClause))
      continue;
    for (const entry of statement.exportClause.elements)
      names.add((entry.propertyName ?? entry.name).text);
  }
  for (const statement of source.statements)
  {
    if (!ts.isInterfaceDeclaration(statement) && !ts.isTypeAliasDeclaration(statement))
      continue;
    const exported = ts.getCombinedModifierFlags(statement) & ts.ModifierFlags.Export;
    if (exported || names.has(statement.name.text))
      context.report('public-type', statement, statement.name.text);
  }
}

/** Read actual syntax and line numbers, ignoring text examples, comment bodies and signatures. */
function inspectFile(path, text, findings, registry, unchanged)
{
  const program = testProgram(path, text);
  const source = program?.getSourceFile(path) ??
    ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
  const context = { source, program, line, report, decisions: new Set(), collections: new Set() };
  recordDeclarations(source, path, registry, syntaxScope);
  if (unchanged)
    recordDeclarations(source, path, unchanged, syntaxScope);

  /** Show positions as an editor displays them. */
  function line(position)
  {
    return source.getLineAndCharacterOfPosition(position).line + 1;
  }

  /** Match previous issues by their owner and expression, independently of the current line. */
  function report(rule, node, detail)
  {
    const site = detail ?? owner(node) + ' ' + node.getText();
    const declaration = declarationName(node);
    findings.push({ rule, path, detail: site, line: line(node.getStart()), declaration });
  }

  /** Visit each implementation and decision once, including nested callbacks. */
  function visit(node)
  {
    if (ts.isFunctionLike(node) && node.body)
      implementation(context, node);
    if (ts.isClassLike(node))
    {
      for (const token of node.getChildren(source))
        if (token.kind === ts.SyntaxKind.OpenBraceToken)
          openingBrace(context, node, token, 'class-brace');
    }
    if (ts.isIfStatement(node))
      ifBody(context, node);
    if (ts.isCallExpression(node))
      call(context, node);
    decision(context, node);
    ts.forEachChild(node, visit);
  }

  publicContracts(context);
  visit(source);
}

/** Retain individual findings for the strict audit and the ordinary Git comparison. */
export function inspectTypeScript(tree)
{
  return compare(new Map(), tree).current;
}

/** Parse an unchanged file just once while still detecting ambiguous declaration names. */
function compare(before, after)
{
  const current = [];
  const prior = [];
  const registry = new Map();
  const previous = new Map();
  for (const [path, text] of after)
  {
    if (!selected(path))
      continue;
    const unchanged = before.get(path) === text;
    const start = current.length;
    inspectFile(path, text, current, registry, unchanged ? previous : undefined);
    if (unchanged)
      for (let i = start; i < current.length; i++)
        prior.push(current[i]);
  }
  for (const [path, text] of before)
  {
    if (!selected(path) || after.get(path) === text)
      continue;
    inspectFile(path, text, prior, previous);
  }
  const files = movedSources(before, after);
  const declarations = transferredDeclarations(previous, registry);
  const allowed = [];
  for (const issue of prior)
  {
    // A deleted module must satisfy the full binding check. An extraction leaves its source.
    let path = files.get(issue.path);
    if (after.has(issue.path))
      path = declarations.get(issue.path)?.get(issue.declaration);
    allowed.push(path ? { ...issue, path } : issue);
  }
  return { current, blocked: regressions(allowed, current) };
}

/** Compare two source trees without trusting an editable inventory of older violations. */
export function syntaxChanges(before, after)
{
  return compare(before, after).blocked;
}

/** Print totals for all issues and make new violations fail even before staging a file. */
function main()
{
  const strict = process.argv.includes('--strict');
  const current = workingTree(selected, ['.']);
  const prior = strict ? new Map() : priorTree(qualityBase(), selected, ['.']);
  const { current: findings, blocked } = compare(prior, current);
  reportFindings('TypeScript syntax', findings, blocked);
  for (const issue of blocked)
    console.error(issue.path + (issue.line ? ':' + issue.line : ''), issue.rule);
  if (blocked.length)
    process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main();
