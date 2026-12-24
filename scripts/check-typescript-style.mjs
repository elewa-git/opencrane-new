import { execFileSync } from 'node:child_process';
import { lstatSync, readFileSync } from 'node:fs';

import ts from 'typescript';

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

/** Recognise runtime schema choices without reporting every string in an array or a call. */
function _isSchemaLiteral(parent)
{
  const call = ts.isArrayLiteralExpression(parent) ? parent.parent : parent;
  if (!ts.isCallExpression(call) || !ts.isPropertyAccessExpression(call.expression))
    return false;
  const method = call.expression.name.text;
  return method === 'literal' || method === 'enum';
}

/** Flag choices for a person to classify. The language itself owns the results of typeof. */
function _literalUse(node)
{
  const parent = node.parent;
  if (ts.isCaseClause(parent) && parent.expression === node)
    return 'case';
  if (ts.isLiteralTypeNode(parent) && ts.isUnionTypeNode(parent.parent))
    return 'union';
  if (_isSchemaLiteral(parent))
    return 'schema';
  if (ts.isBinaryExpression(parent) && equality.has(parent.operatorToken.kind))
  {
    if (!ts.isTypeOfExpression(parent.left) && !ts.isTypeOfExpression(parent.right))
      return 'comparison';
  }
  return undefined;
}

/** Point to the exact line even in a multiline declaration. */
function _location(source, node)
{
  const position = source.getLineAndCharacterOfPosition(node.getStart(source));
  return `${source.fileName}:${position.line + 1}`;
}

/** Read the syntax tree so comments, identifiers and examples in strings cannot count as types. */
function _inspect(path, audit, totals, program)
{
  const checker = program?.getTypeChecker();
  const source = program
    ? program.getSourceFile(path)
    : ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest, true);

  /** Visit nested type arguments, casts and defaults as well as direct annotations. */
  function _visit(node)
  {
    if (node.kind === ts.SyntaxKind.AnyKeyword)
    {
      console.error(`${_location(source, node)} explicit any. Validate the value at entry.`);
      totals.any += 1;
    }
    if (node.kind === ts.SyntaxKind.UnknownKeyword)
    {
      if (checker)
        console.error(`${_location(source, node)} explicit unknown. Supply a checked domain type.`);
      totals.unknown += 1;
    }
    if (checker && ts.isCallExpression(node))
    {
      const schema = _openSchema(node.expression, checker);
      if (schema)
      {
        const where = _location(source, schema.location);
        const type = schema.name === 'any' ? 'any' : 'unknown';
        console.error(`${where} Zod ${schema.name}() exposes ${type}. Check the input shape.`);
        totals.schemas += 1;
      }
    }
    if (audit && ts.isStringLiteralLike(node))
    {
      const use = _literalUse(node);
      if (use)
        console.log(`${_location(source, node)} ${use} ${node.getText(source)}`);
    }
    ts.forEachChild(node, _visit);
  }

  _visit(source);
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
  // Bind imports only for contract checks. Other modes need only the syntax of one file at a time.
  const options = { noLib: true, noResolve: true, types: [] };
  const program = contracts ? ts.createProgram(files, options) : undefined;
  const totals = { any: 0, unknown: 0, schemas: 0 };
  for (const file of files)
    _inspect(file, audit, totals, program);
  console.log(`Checked ${files.length} TypeScript files. Found ${totals.any} explicit any types.`);
  console.log(`Found ${totals.unknown} explicit unknown types.`);
  if (totals.any || totals.schemas || (contracts && totals.unknown))
    process.exitCode = 1;
}

_main(process.argv.slice(2));
