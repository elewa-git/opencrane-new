/** @file Use the project compiler to find operations that lose their checked TypeScript contracts. */
import { createRequire } from 'node:module';
import { dirname, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

const launched = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
const check = process.argv[2] === '--check';
const args = process.argv.slice(check ? 3 : 2);
const [projectPath = 'tsconfig.lint.json', ...selectedPaths] = args;

// Angular and the standalone experiments can pin a different compiler from the root.
const load = createRequire(import.meta.url);
const projectFolder = launched ? dirname(resolve(projectPath)) : import.meta.dirname;
const paths = [projectFolder, import.meta.dirname];
const ts = load(load.resolve('typescript', { paths }));

/** Check yielded values. Built-in iterators also have optional return and input types. */
const iterators = new Set([
  'Iterable', 'Iterator', 'Generator', 'IterableIterator',
  'AsyncIterable', 'AsyncIterator', 'AsyncGenerator', 'AsyncIterableIterator',
]);

/** Look inside containers that carry values across callbacks, queues or promises. */
const containers = new Set([
  'Array', 'ReadonlyArray', 'Promise', 'PromiseLike',
  // PromiseSettledResult is a union. Only its fulfilled branch carries the result type.
  'PromiseWithResolvers', 'PromiseFulfilledResult',
  'Set', 'ReadonlySet', 'WeakSet', 'Map', 'ReadonlyMap', 'WeakMap',
]);

/** Check inferred type arguments, including the value in each Object.entries pair. */
function _children(type, checker)
{
  if (type.isUnionOrIntersection())
    return type.types;
  if (type.aliasSymbol?.name === 'Record')
    return type.aliasTypeArguments ?? [];
  if (!(type.flags & ts.TypeFlags.Object) || !(type.objectFlags & ts.ObjectFlags.Reference))
    return [];
  const name = type.target.symbol?.name;
  if (iterators.has(name))
    return checker.getTypeArguments(type).slice(0, 1);
  if (containers.has(name) || checker.isTupleType(type))
    return checker.getTypeArguments(type);
  return [];
}

/** Follow container values once, including recursive aliases and generic defaults. */
function _uncheckedType(type, checker, visited = new Set())
{
  if (type.flags & ts.TypeFlags.Any)
    return 'any';
  if (type.flags & ts.TypeFlags.Unknown)
    return 'unknown';
  if (visited.has(type))
    return;
  visited.add(type);
  for (const child of _children(type, checker))
  {
    const unchecked = _uncheckedType(child, checker, visited);
    if (unchecked)
      return unchecked;
  }
}

/** A declaration may start untyped and acquire a precise type from later assignments. */
function _evolves(node)
{
  if (!ts.isVariableDeclaration(node) || node.type)
    return false;
  if (ts.isVariableDeclarationList(node.parent) && ts.isForOfStatement(node.parent.parent))
    return false;
  const value = node.initializer;
  if (!value || value.kind === ts.SyntaxKind.NullKeyword)
    return true;
  return ts.isArrayLiteralExpression(value) && value.elements.length === 0;
}

/** Find a single name or literal key. Inspect each leaf of a destructured value separately. */
function _bindingKey(node)
{
  if (!ts.isVariableDeclaration(node) && !ts.isBindingElement(node) &&
      !ts.isParameter(node) && !ts.isPropertyDeclaration(node) &&
      !ts.isPropertyAssignment(node) && !ts.isShorthandPropertyAssignment(node))
    return;
  if (ts.isIdentifier(node.name))
    return node.name;
  const key = ts.isComputedPropertyName(node.name) ? node.name.expression : node.name;
  if (ts.isStringLiteralLike(key) || ts.isNumericLiteral(key))
    return key;
}

/** Avoid counting a construction twice when the variable already carries the same type. */
function _uncheckedConstruction(node, checker)
{
  const parent = node.parent;
  const unchecked = _uncheckedType(checker.getTypeAtLocation(node), checker);
  if (!unchecked)
    return;
  if (_bindingKey(parent))
  {
    const binding = checker.getTypeAtLocation(parent.name);
    if (_uncheckedType(binding, checker) === unchecked)
      return;
  }
  return unchecked;
}

/** Resolve both declarations in the active compiler, including projects with their own version. */
const library = dirname(ts.getDefaultLibFilePath({}));

/** A local constructor may have the same name and signature as one of these globals. */
const nativeErrors = new Map([
  ['Error', resolve(library, 'lib.es5.d.ts')],
  ['AggregateError', resolve(library, 'lib.es2021.promise.d.ts')],
]);

/** The standard constructor overloads first accepted a cause in ES2022. */
const errorOptions = resolve(library, 'lib.es2022.error.d.ts');

/** Resolve the actual global declaration so a shadowing class cannot imitate a native error. */
function _nativeError(expression, checker)
{
  if (!ts.isIdentifier(expression))
    return false;
  const declaration = checker.getSymbolAtLocation(expression)?.valueDeclaration;
  if (!declaration)
    return false;
  const path = resolve(declaration.getSourceFile().fileName);
  return nativeErrors.get(expression.text) === path;
}

/** Require an undecorated class that directly inherits the native error constructor. */
function _errorSubclass(expression, checker)
{
  let symbol = checker.getSymbolAtLocation(expression);
  if (!symbol)
    return;
  if (symbol.flags & ts.SymbolFlags.Alias)
    symbol = checker.getAliasedSymbol(symbol);
  const declaration = symbol.valueDeclaration;
  if (!declaration || !ts.isClassDeclaration(declaration) || !declaration.name)
    return;
  if (declaration.getSourceFile().isDeclarationFile || ts.getDecorators(declaration)?.length)
    return;
  if (ts.getCombinedModifierFlags(declaration) & ts.ModifierFlags.Ambient)
    return;
  const clauses = declaration.heritageClauses;
  if (clauses?.length !== 1 || clauses[0].token !== ts.SyntaxKind.ExtendsKeyword)
    return;
  if (_nativeError(clauses[0].types[0].expression, checker))
    return declaration;
}

/** Resolve the exact argument position against TypeScript's own ErrorOptions overload. */
function _nativeOverload(call, options, checker)
{
  const signature = checker.getResolvedSignature(call)?.declaration;
  if (!signature || resolve(signature.getSourceFile().fileName) !== errorOptions)
    return false;
  const index = call.arguments.indexOf(options);
  const type = signature.parameters[index]?.type;
  return type && ts.isTypeReferenceNode(type) && type.typeName.text === 'ErrorOptions';
}

/** Only a plain parameter can carry the unchecked rejection straight to the base constructor. */
function _optionsParameter(parameter, checker)
{
  if (!ts.isIdentifier(parameter.name) || parameter.modifiers?.length || parameter.initializer)
    return false;
  const type = parameter.type;
  if (!type || !ts.isTypeReferenceNode(type) || type.typeName.text !== 'ErrorOptions')
    return false;
  const declarations = checker.getSymbolAtLocation(type.typeName)?.declarations;
  if (declarations?.length !== 1)
    return false;
  return resolve(declarations[0].getSourceFile().fileName) === errorOptions;
}

/**
 * Allow a field to check the type of this.cause. Reject writes, escaping references and calls
 * that could replace the cause while initialising the class.
 */
function _exposesInstance(node)
{
  if (ts.isCallExpression(node) || ts.isNewExpression(node) || ts.isTaggedTemplateExpression(node))
    return true;
  if (node.kind === ts.SyntaxKind.SuperKeyword)
    return true;
  if (node.kind !== ts.SyntaxKind.ThisKeyword)
    return ts.forEachChild(node, _exposesInstance);
  const access = node.parent;
  if (!ts.isPropertyAccessExpression(access) || access.name.text !== 'cause')
    return true;
  const check = access.parent;
  return !ts.isBinaryExpression(check) || check.left !== access ||
    check.operatorToken.kind !== ts.SyntaxKind.InstanceOfKeyword;
}

/** A plain field cannot access a parameter scoped to the constructor body. */
function _instanceField(member)
{
  if (!ts.isPropertyDeclaration(member) || !ts.isIdentifier(member.name))
    return false;
  if (member.name.text === 'cause' || ts.getDecorators(member)?.length)
    return false;
  if (ts.getCombinedModifierFlags(member) & ts.ModifierFlags.Static)
    return false;
  return !member.initializer || !_exposesInstance(member.initializer);
}

/** Prove that the only statement is super with a fixed message and the untouched parameter. */
function _fixedMessage(constructor, checker)
{
  const statements = constructor.body?.statements;
  if (statements?.length !== 1 || !ts.isExpressionStatement(statements[0]))
    return false;
  const parent = statements[0].expression;
  if (!ts.isCallExpression(parent) || parent.expression.kind !== ts.SyntaxKind.SuperKeyword)
    return false;
  const [message, options] = parent.arguments;
  if (parent.arguments.length !== 2 || !ts.isStringLiteral(message) || !ts.isIdentifier(options))
    return false;
  const supplied = checker.getSymbolAtLocation(options)?.valueDeclaration;
  return supplied === constructor.parameters[0] && _nativeOverload(parent, options, checker);
}

/** Check for one unmodified parameter and no competing code in this class. */
function _forwardedCause(call, owner, checker)
{
  const constructor = checker.getResolvedSignature(call)?.declaration;
  if (!constructor || !ts.isConstructorDeclaration(constructor) || constructor.parent !== owner)
    return false;
  for (const member of owner.members)
  {
    if (member !== constructor && !_instanceField(member))
      return false;
  }
  const parameters = constructor.parameters;
  if (parameters.length !== 1 || !_optionsParameter(parameters[0], checker))
    return false;
  return _fixedMessage(constructor, checker);
}

/** Accept only direct native options or an exact forwarding constructor. */
function _nativeErrorOptions(options, checker)
{
  const call = options.parent;
  if (!ts.isNewExpression(call) || !ts.isIdentifier(call.expression))
    return false;
  if (_nativeError(call.expression, checker))
    return _nativeOverload(call, options, checker);
  const owner = _errorSubclass(call.expression, checker);
  if (!owner)
    return false;
  if (owner.members.length === 0)
    return _nativeOverload(call, options, checker);
  return call.arguments.length === 1 && _forwardedCause(call, owner, checker);
}

/** Forward only the caught value itself. Inspect stored options and derived values as usual. */
function _nativeCause(node, checker)
{
  if (!ts.isShorthandPropertyAssignment(node) && !ts.isPropertyAssignment(node))
    return false;
  if (!ts.isIdentifier(node.name) || node.name.text !== 'cause')
    return false;
  if (node.parent.properties.length !== 1 || !_nativeErrorOptions(node.parent, checker))
    return false;
  let symbol;
  if (ts.isShorthandPropertyAssignment(node))
    symbol = checker.getShorthandAssignmentValueSymbol(node);
  else if (ts.isIdentifier(node.initializer))
    symbol = checker.getSymbolAtLocation(node.initializer);
  const caught = symbol?.valueDeclaration;
  return caught && ts.isVariableDeclaration(caught) && !caught.type && ts.isCatchClause(caught.parent);
}

/** Check a typed target's initial value before its annotation can hide the source type. */
function _inspectBinding(node, key, checker, report)
{
  // Strict TypeScript gives an unannotated catch variable its own type. Check uses after narrowing.
  if (ts.isCatchClause(node.parent) && !node.type)
    return;
  const binding = checker.getTypeAtLocation(node.name);
  const unchecked = _uncheckedType(binding, checker);
  if (unchecked)
  {
    if (unchecked === 'unknown' && _nativeCause(node, checker))
      return;
    const label = _evolves(node) ? 'evolving' : 'binding';
    report(node.name, label, key.text, unchecked);
    return;
  }
  if (!node.initializer || ts.isNewExpression(node.initializer))
    return;
  const value = checker.getTypeAtLocation(node.initializer);
  const source = _uncheckedType(value, checker);
  if (source)
    report(node.name, 'assignment', key.text, source);
}

/** Compare literal keys by value in memory but never print a private field from a fixture. */
function _displayName(node, name)
{
  if (ts.isStringLiteralLike(node) || ts.isNumericLiteral(node) || ts.isComputedPropertyName(node))
    return '<property>';
  return name;
}

/** Report locations and names only. Source expressions may contain private fixture data. */
function _inspect(file, checker)
{
  const path = relative(process.cwd(), file.fileName);

  /** Keep the category and the affected type separate in the report. */
  function _report(node, label, name, problem)
  {
    const position = file.getLineAndCharacterOfPosition(node.getStart(file));
    const location = path + ':' + (position.line + 1);
    const subject = name ? ' ' + _displayName(node, name) : '';
    console.log(location + ' ' + label + subject + ' ' + problem);
    // Keep reporting the remaining files even after the first failed check.
    if (check)
      process.exitCode = 1;
  }

  inspectInferred(file, checker, _report);
}

/** Use a local binding to identify a named arrow function without printing its body. */
function _functionName(node)
{
  const name = node.name ?? node.parent.name;
  if (name && ts.isIdentifier(name))
    return name.text;
  return '<anonymous>';
}

/** Catch an unchecked expression even when the return annotation claims a narrower result. */
function _returnExpression(expression, owner, checker, report)
{
  if (!owner || !expression || ts.isNewExpression(expression))
    return;
  const problem = _uncheckedType(checker.getTypeAtLocation(expression), checker);
  if (!problem)
    return;
  const signature = checker.getSignatureFromDeclaration(owner);
  if (signature && !_uncheckedType(checker.getReturnTypeOfSignature(signature), checker))
    report(expression, 'return', _functionName(owner), problem);
}

/** Inspect the source of a later assignment before the declared target type can hide it. */
function _laterAssignment(node, checker, report)
{
  if (node.operatorToken.kind !== ts.SyntaxKind.EqualsToken || ts.isNewExpression(node.right))
    return;
  const problem = _uncheckedType(checker.getTypeAtLocation(node.right), checker);
  if (!problem)
    return;
  const target = ts.isPropertyAccessExpression(node.left) ? node.left.name : node.left;
  const name = ts.isIdentifier(target) ? target.text : '<target>';
  report(node.right, 'assignment', name, problem);
}

/** Inspect each source file once and provide each finding to the audit or the Git comparison. */
export function inspectInferred(file, checker, report)
{
  /** Check the type used by callers, after annotations and contextual typing. */
  function _visit(node)
  {
    const key = _bindingKey(node);
    if (key)
      _inspectBinding(node, key, checker, report);
    if (ts.isNewExpression(node))
    {
      const problem = _uncheckedConstruction(node, checker);
      if (problem)
      {
        const name = ts.isIdentifier(node.expression) ? node.expression.text : '<constructor>';
        report(node, 'construction', name, problem);
      }
    }
    if (ts.isFunctionLike(node) && node.body)
    {
      const signature = checker.getSignatureFromDeclaration(node);
      const problem = signature && _uncheckedType(checker.getReturnTypeOfSignature(signature), checker);
      if (problem)
        report(node, 'return', _functionName(node), problem);
      else if (!ts.isBlock(node.body))
        _returnExpression(node.body, node, checker, report);
    }
    if (ts.isReturnStatement(node))
      _returnExpression(node.expression, ts.findAncestor(node, ts.isFunctionLike), checker, report);
    if (ts.isBinaryExpression(node))
      _laterAssignment(node, checker, report);
    if (ts.isAsExpression(node) || ts.isTypeAssertionExpression(node))
    {
      const source = checker.getTypeAtLocation(node.expression);
      const problem = _uncheckedType(source, checker);
      if (problem)
        report(node, 'assertion', '', problem);
    }
    ts.forEachChild(node, _visit);
  }

  _visit(file);
}

/** Missing modules can make valid code look untyped. Show the compiler error first. */
function _requireValid(diagnostics)
{
  if (!diagnostics.length)
    return;
  const host = ts.createCompilerHost({});
  const message = ts.formatDiagnostics(diagnostics, host);
  throw new Error(message);
}

/** Check one project's own files with its actual compiler options and dependencies. */
function _audit(configPath, paths)
{
  const config = resolve(configPath);
  const host = { ...ts.sys, onUnRecoverableConfigFileDiagnostic: _configError };
  const project = ts.getParsedCommandLineOfConfigFile(config, {}, host);
  _requireValid(project.errors);
  const program = ts.createProgram(project.fileNames, project.options);
  _requireValid(ts.getPreEmitDiagnostics(program));
  const checker = program.getTypeChecker();
  let count = 0;
  for (const name of project.fileNames)
  {
    const file = program.getSourceFile(name);
    if (!file || file.isDeclarationFile || !/\.(?:[cm]?ts|tsx)$/u.test(name))
      continue;
    if (!_selected(name, paths))
      continue;
    _inspect(file, checker);
    count += 1;
  }
  if (!count)
    throw new Error('No implementation files matched. Select a project that includes these files.');
  console.log(`Checked ${count} TypeScript files in ${configPath} with TypeScript ${ts.version}.`);
}

/** Resolve folder arguments at directory boundaries so similarly named packages stay separate. */
function _selected(name, paths)
{
  if (!paths.length)
    return true;
  for (const path of paths)
  {
    const target = resolve(path);
    if (name === target || name.startsWith(target + sep))
      return true;
  }
  return false;
}

/** Pass a single unreadable configuration error to the same reporter as type errors. */
function _configError(diagnostic)
{
  _requireValid([diagnostic]);
}

if (launched)
  _audit(projectPath, selectedPaths);
