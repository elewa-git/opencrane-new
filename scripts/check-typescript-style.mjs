/** @file Identify unchecked TypeScript contracts and literal decisions in repository source. */
import { execFileSync } from 'node:child_process';
import { lstatSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import ts from 'typescript';

import { importedBinding, original } from './ci/bindings.mjs';

const compilerLibrary = dirname(ts.getDefaultLibFilePath({}));
const standardTypes = join(compilerLibrary, 'lib.es5.d.ts');

/** Include loose equality so switching operators cannot hide a decision from the audit. */
const equality = new Set([
  ts.SyntaxKind.EqualsEqualsToken,
  ts.SyntaxKind.ExclamationEqualsToken,
  ts.SyntaxKind.EqualsEqualsEqualsToken,
  ts.SyntaxKind.ExclamationEqualsEqualsToken,
]);

const zodEntries = new Set(['zod', 'zod/v3', 'zod/v4', 'zod/mini', 'zod/v4-mini', 'zod/v4/mini']);
const openFactories = new Set(['any', 'unknown', 'looseObject']);

/** Ignore grouping around a method, its receiver or a saved schema. */
function _withoutParentheses(node)
{
  let current = node;
  while (current && ts.isParenthesizedExpression(current))
    current = current.expression;
  return current;
}

/** Recognise a named method without guessing the value of a computed property. */
function _method(node)
{
  if (ts.isPropertyAccessExpression(node))
    return node.name;
  if (ts.isElementAccessExpression(node) && ts.isStringLiteralLike(node.argumentExpression))
    return node.argumentExpression;
}

/** Follow the local binding so an alias works and a shadowing parameter stays local. */
function _zodExport(expression, checker)
{
  const node = _withoutParentheses(expression);
  const method = _method(node);
  if (method)
  {
    const owner = _zodExport(node.expression, checker);
    if (owner === 'z' || owner === 'default')
      return method.text;
    return;
  }
  if (!ts.isIdentifier(node))
    return;
  const binding = checker.getSymbolAtLocation(node)?.declarations?.[0];
  const entry = ts.findAncestor(binding, ts.isImportDeclaration);
  if (!entry || !zodEntries.has(entry.moduleSpecifier.text) || ts.isTypeOnlyImportDeclaration(binding))
    return;
  if (ts.isImportSpecifier(binding))
    return (binding.propertyName ?? binding.name).text;
  return 'z';
}

/** Recognise a saved object schema only when the local binding cannot be reassigned. */
function _schemaSource(expression, checker)
{
  const receiver = _withoutParentheses(expression);
  if (!ts.isIdentifier(receiver))
    return receiver;
  const binding = checker.getSymbolAtLocation(receiver)?.valueDeclaration;
  if (binding && ts.isVariableDeclaration(binding) && (binding.parent.flags & ts.NodeFlags.Const))
    return _withoutParentheses(binding.initializer);
}

/** Point to the open factory or the method that lets unchecked object fields through. */
function _openSchema(expression, checker)
{
  const target = _withoutParentheses(expression);
  const method = _method(target);
  if (method?.text === 'passthrough')
  {
    const schema = _schemaSource(target.expression, checker);
    if (schema && ts.isCallExpression(schema) && _zodExport(schema.expression, checker) === 'object')
      return { name: method.text, location: method };
    return;
  }
  const name = _zodExport(target, checker);
  if (openFactories.has(name))
    return { name, location: method ?? target };
}

/** Skip deleted files and entries that are themselves symbolic links. */
function _isSource(path)
{
  if (!/\.(?:[cm]?ts|tsx)$/u.test(path))
    return false;
  const file = lstatSync(path, { throwIfNoEntry: false });
  return file?.isFile() === true;
}

/** Use the same inputs before and after staging a move. Include infrastructure and spike tests. */
function _sourceFiles(paths)
{
  const args = ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', ...paths];
  const output = execFileSync('git', args, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
  const pathsInGit = new Set(output.split('\0'));
  return [...pathsInGit].filter(_isSource);
}

/** Inspect the value argument of a schema, leaving its optional error message alone. */
function _isSchemaLiteral(expression, checker)
{
  const parent = expression.parent;
  const argument = ts.isArrayLiteralExpression(parent) ? _expression(parent) : expression;
  const call = argument.parent;
  if (!ts.isCallExpression(call) || call.arguments[0] !== argument)
    return false;
  const target = ts.skipOuterExpressions(call.expression);
  let method = _method(target)?.text;
  if (checker && ts.isIdentifier(target))
    method = _zodExport(original(target, checker), checker);
  return method === 'literal' || method === 'enum';
}

const defaults = new Set([
  ts.SyntaxKind.QuestionQuestionToken, ts.SyntaxKind.QuestionQuestionEqualsToken,
  ts.SyntaxKind.BarBarToken, ts.SyntaxKind.BarBarEqualsToken,
]);
const decisionNames = new Set([
  'action', 'command', 'decision', 'kind', 'mode', 'operation', 'outcome', 'permission',
  'phase', 'reason', 'role', 'scope', 'state', 'status', 'step', 'type',
]);
const presentationNames = new Set([
  'title', 'label', 'textContent', 'innerText', 'ariaLabel', 'placeholder', 'alt',
]);
const httpMethods = new Set(['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'HEAD', 'OPTIONS']);

/** Keep assignment checks on decision fields so labels and ordinary text remain independent. */
export function decisionField(name)
{
  if (typeof name !== 'string' || !name)
    return false;
  const lastWord = name.split(/(?=[A-Z])|_/u).at(-1);
  return decisionNames.has(lastWord.toLowerCase());
}

/** Look through parentheses and literal assertions, keeping the actual assigned expression. */
function _expression(node)
{
  let current = node;
  while (ts.isParenthesizedExpression(current.parent) || ts.isAssertionExpression(current.parent) ||
         ts.isSatisfiesExpression(current.parent) || ts.isNonNullExpression(current.parent))
    current = current.parent;
  return current;
}

/**
 * Recognise a variable, a named property or a literal index on the receiving side.
 * A dynamic key does not identify a particular field.
 */
function _targetName(node)
{
  const target = _withoutParentheses(node);
  if (ts.isIdentifier(target))
    return target.text;
  return _method(target)?.text;
}

/** Only treat a choice as visible text when its destination identifies it as a label. */
function _visibleChoice(conditional)
{
  let expression = _expression(conditional);
  while (ts.isConditionalExpression(expression.parent) && expression.parent.condition !== expression)
    expression = _expression(expression.parent);
  const parent = expression.parent;
  if (ts.isBinaryExpression(parent) && parent.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      expression === parent.right)
    return presentationNames.has(_targetName(parent.left));
  if (parent.initializer === expression)
    return presentationNames.has(parent.name?.text);
  return false;
}

/** Distinguish a decision from a language type tag or a standard HTTP method. */
function _binaryLiteral(value, expression)
{
  const parent = expression.parent;
  const operator = parent.operatorToken.kind;
  if (parent.right === expression && defaults.has(operator))
    return 'default';
  if (parent.right === expression && operator === ts.SyntaxKind.EqualsToken &&
      decisionField(_targetName(parent.left)))
    return 'assignment';
  if (!equality.has(operator))
    return;
  const other = parent.left === expression ? parent.right : parent.left;
  if (ts.isTypeOfExpression(_withoutParentheses(other)))
    return;
  if (_method(other)?.text === 'method' && httpMethods.has(value))
    return;
  return 'comparison';
}

/** Find the original signal behind a direct write, including a local alias of a store field. */
function _signalSource(call, checker)
{
  const target = ts.skipOuterExpressions(call.expression);
  if (_method(target)?.text !== 'set')
    return call;
  if (call.arguments.length !== 1)
    return;
  const receiver = original(target.expression, checker);
  if (ts.isCallExpression(receiver))
    return receiver;
  const field = checker.getSymbolAtLocation(receiver)?.valueDeclaration;
  if (field?.initializer)
    return original(field.initializer, checker);
  return field?.type;
}

/** Check domain choices supplied to Angular, leaving ordinary text and unrelated setters alone. */
function _signalChoice(call, checker)
{
  const source = _signalSource(call, checker);
  if (!source)
    return false;
  if (ts.isCallExpression(source))
  {
    const factory = importedBinding(source.expression, checker);
    if (factory?.path !== '@angular/core' || factory.name !== 'signal')
      return false;
  }
  else if (ts.isTypeReferenceNode(source))
  {
    const type = importedBinding(source.typeName, checker);
    if (type?.path !== '@angular/core' || type.name !== 'WritableSignal')
      return false;
  }
  else
    return false;

  const type = source.typeArguments?.[0];
  if (type && type.kind !== ts.SyntaxKind.StringKeyword)
    return true;
  const owner = _expression(source).parent;
  const name = ts.isBinaryExpression(owner) ? _targetName(owner.left) : owner.name?.text;
  return decisionField(name?.replace(/Value$/u, ''));
}

/** Find repeated choices in signals, lists and schema defaults as well as comparisons. */
function _callLiteral(expression, checker)
{
  const parent = expression.parent;
  if (ts.isCallExpression(parent) && _method(parent.expression)?.text === 'default')
    return 'default';
  if (checker && ts.isCallExpression(parent) && parent.arguments[0] === expression &&
      _signalChoice(parent, checker))
    return 'signal';
  if (!ts.isArrayLiteralExpression(parent))
    return;
  const array = _expression(parent);
  const access = array.parent;
  if (_method(access)?.text !== 'includes' || access.expression !== array)
    return;
  const target = _expression(access);
  if (ts.isCallExpression(target.parent) && target.parent.expression === target)
    return 'comparison';
}

/** Recognise defaults and assignments separately from a documented list of allowed values. */
function _assignedLiteral(expression)
{
  const parent = expression.parent;
  if (parent.initializer !== expression)
    return;
  if (ts.isParameter(parent) || ts.isBindingElement(parent))
    return 'default';
  if (ts.isVariableDeclaration(parent) || ts.isPropertyAssignment(parent) ||
      ts.isPropertyDeclaration(parent))
  {
    if (decisionField(parent.name.text))
      return 'assignment';
  }
}

/** Find values used to distinguish replies, including branches selected by Extract or Exclude. */
function _literalType(literal, checker)
{
  let type = literal;
  while (ts.isParenthesizedTypeNode(type.parent))
    type = type.parent;
  const parent = type.parent;
  if (ts.isUnionTypeNode(parent) && !_pickedField(parent, literal.literal, checker))
    return 'union';
  if (!ts.isPropertySignature(parent) || parent.type !== type)
    return;
  let name = parent.name;
  if (ts.isComputedPropertyName(name))
  {
    name = _withoutParentheses(name.expression);
    if (!ts.isStringLiteralLike(name))
      return;
  }
  if (decisionField(name.text))
    return 'discriminant';
}

/** Find the utility type in a type reference or an interface's list of base types. */
function _utilityName(reference)
{
  if (ts.isTypeReferenceNode(reference))
    return reference.typeName;
  if (ts.isExpressionWithTypeArguments(reference) && ts.isHeritageClause(reference.parent) &&
      ts.isInterfaceDeclaration(reference.parent.parent))
    return reference.expression;
}

/** Recognise a named field selected by TypeScript's Pick only when the compiler can prove it. */
function _pickedField(keys, literal, checker)
{
  const reference = keys.parent;
  if (!checker || reference.typeArguments?.[1] !== keys)
    return false;

  const name = _utilityName(reference);
  if (!name || !ts.isIdentifier(name) || name.text !== 'Pick')
    return false;

  const symbol = checker.getSymbolAtLocation(name);
  const declarations = symbol?.getDeclarations();
  if (declarations?.length !== 1)
    return false;

  const source = declarations[0].getSourceFile();
  if (resolve(source.fileName) !== standardTypes)
    return false;

  const record = checker.getTypeFromTypeNode(reference.typeArguments[0]);
  return checker.getPropertyOfType(record, literal.text) !== undefined;
}

/** Classify the use of a string, including choices inside template substitutions. */
export function decisionLiteral(node, checker)
{
  const expression = _expression(node);
  const parent = expression.parent;
  if (ts.isCaseClause(parent) && parent.expression === expression)
    return 'case';
  if (ts.isLiteralTypeNode(parent))
    return _literalType(parent, checker);
  if (_isSchemaLiteral(expression, checker))
    return 'schema';
  if (ts.isBinaryExpression(parent))
    return _binaryLiteral(node.text, expression);
  if (ts.isConditionalExpression(parent) && parent.condition !== expression &&
      !_visibleChoice(parent))
    return 'choice';
  return _assignedLiteral(expression) ?? _callLiteral(expression, checker);
}

/** Point to the exact line even in a multiline declaration. */
function _location(source, node)
{
  const position = source.getLineAndCharacterOfPosition(node.getStart(source));
  return `${source.fileName}:${position.line + 1}`;
}

/** Share the same checks between the full inventory and the comparison with Git. */
export function inspectStyle(source, checker, audit, report)
{
  const usesFactories = source.text.includes('@angular/core') || source.text.includes('zod');
  const needsBindings = usesFactories || source.text.includes('Pick');
  const literalChecker = audit && needsBindings ? checker : undefined;

  /** Visit nested type arguments, casts and defaults as well as direct annotations. */
  function _visit(node)
  {
    if (node.kind === ts.SyntaxKind.AnyKeyword)
      report(node, 'explicit', 'any');
    if (node.kind === ts.SyntaxKind.UnknownKeyword)
      report(node, 'explicit', 'unknown');
    if (checker && ts.isCallExpression(node))
    {
      const schema = _openSchema(node.expression, checker);
      if (schema)
        report(schema.location, 'schema', schema.name);
    }
    if (audit && ts.isStringLiteralLike(node))
    {
      if (ts.isPropertyAssignment(node.parent) && node.parent.name.text === 'template')
        report(node, 'template', 'inline');
      const use = decisionLiteral(node, literalChecker);
      if (use)
        report(node, 'literal', use);
    }
    ts.forEachChild(node, _visit);
  }

  _visit(source);
}

/** Keep the single-project audit readable while reporting every finding before failing. */
function _inspect(path, audit, totals, program)
{
  const checker = program?.getTypeChecker();
  const source = program
    ? program.getSourceFile(path)
    : ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest, true);

  /** Show values only in the requested local audit. */
  function _report(node, kind, detail)
  {
    if (kind === 'template' || (audit && kind === 'schema'))
      return;
    const where = _location(source, node);
    if (kind === 'literal')
    {
      console.log(`${where} ${detail} ${node.getText(source)}`);
      return;
    }
    if (kind === 'schema')
    {
      const type = detail === 'any' ? 'any' : 'unknown';
      console.error(`${where} Zod ${detail}() exposes ${type}. Check the input shape.`);
      totals.schemas += 1;
      return;
    }
    if (detail === 'any')
      console.error(`${where} explicit any. Validate the value at entry.`);
    else if (checker && !audit)
      console.error(`${where} explicit unknown. Supply a checked domain type.`);
    totals[detail] += 1;
  }
  inspectStyle(source, checker, audit, _report);
}

/** A selected directory is useful during a domain review. The root lint command checks all files. */
function _main(args)
{
  const audit = args[0] === '--audit';
  const contracts = args[0] === '--contracts';
  const paths = audit || contracts ? args.slice(1) : args;
  const files = _sourceFiles(paths);
  if (!files.length)
    throw new Error('No TypeScript files matched the selected paths.');
  // Resolve imported types for field checks. Only report findings in the requested files.
  const options = audit
    ? { module: ts.ModuleKind.NodeNext, strict: true, noEmit: true, types: [] }
    : { noLib: true, noResolve: true, types: [] };
  const program = contracts || audit ? ts.createProgram(files, options) : undefined;
  const totals = { any: 0, unknown: 0, schemas: 0 };
  for (const file of files)
    _inspect(file, audit, totals, program);
  console.log(`Checked ${files.length} TypeScript files. Found ${totals.any} explicit any types.`);
  console.log(`Found ${totals.unknown} explicit unknown types.`);
  if (totals.any || totals.schemas || (contracts && totals.unknown))
    process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  _main(process.argv.slice(2));
