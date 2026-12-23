import { createRequire } from 'node:module';
import { dirname, relative, resolve, sep } from 'node:path';

const [projectPath = 'tsconfig.lint.json', ...selectedPaths] = process.argv.slice(2);

// Angular and the standalone experiments can pin a different compiler from the root.
const load = createRequire(import.meta.url);
const paths = [dirname(resolve(projectPath)), import.meta.dirname];
const ts = load(load.resolve('typescript', { paths }));

/** Check yielded values. Built-in iterators also have optional return and input types. */
const iterators = new Set([
  'Iterable', 'Iterator', 'Generator', 'IterableIterator',
  'AsyncIterable', 'AsyncIterator', 'AsyncGenerator', 'AsyncIterableIterator',
]);

/** Look inside containers that carry values across callbacks, queues or promises. */
const containers = new Set([
  'Array', 'ReadonlyArray', 'Promise', 'PromiseLike',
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

/** Stop on recursive type references without imposing a depth limit on nested arrays. */
function _containsAny(type, checker, visited = new Set())
{
  if (type.flags & ts.TypeFlags.Any)
    return true;
  if (visited.has(type))
    return false;
  visited.add(type);
  for (const child of _children(type, checker))
  {
    if (_containsAny(child, checker, visited))
      return true;
  }
  return false;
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

/** Destructuring gives each leaf a separate type. A parameter can inherit any from its caller. */
function _isBinding(node)
{
  return ts.isVariableDeclaration(node) || ts.isBindingElement(node) ||
    ts.isParameter(node) || ts.isPropertyDeclaration(node) || ts.isPropertyAssignment(node);
}

/** A typed destination can hide an untyped collection created inside an assignment. */
function _uncheckedConstruction(node, checker)
{
  const parent = node.parent;
  if (_isBinding(parent) && ts.isIdentifier(parent.name))
  {
    const binding = checker.getTypeAtLocation(parent.name);
    if (_containsAny(binding, checker))
      return false;
  }
  return _containsAny(checker.getTypeAtLocation(node), checker);
}

/** Report locations and names only. Source expressions may contain private fixture data. */
function _inspect(file, checker)
{
  const path = relative(process.cwd(), file.fileName);

  /** Keep inferred results separate from casts that overwrite the apparent type. */
  function _report(node, label, name)
  {
    const position = file.getLineAndCharacterOfPosition(node.getStart(file));
    console.log(`${path}:${position.line + 1} ${label} ${name}`.trimEnd());
  }

  /** Check the type used by callers, after annotations and contextual typing. */
  function _visit(node)
  {
    if (_isBinding(node) && ts.isIdentifier(node.name))
    {
      const type = checker.getTypeAtLocation(node.name);
      if (_containsAny(type, checker))
        _report(node.name, _evolves(node) ? 'evolving' : 'binding', node.name.text);
    }
    if (ts.isNewExpression(node) && _uncheckedConstruction(node, checker))
    {
      const name = ts.isIdentifier(node.expression) ? node.expression.text : '<constructor>';
      _report(node, 'construction', name);
    }
    if (ts.isFunctionLike(node) && node.body)
    {
      const signature = checker.getSignatureFromDeclaration(node);
      if (signature && _containsAny(checker.getReturnTypeOfSignature(signature), checker))
      {
        const name = node.name && ts.isIdentifier(node.name) ? node.name.text : '<anonymous>';
        _report(node, 'return', name);
      }
    }
    if (ts.isAsExpression(node) || ts.isTypeAssertionExpression(node))
    {
      const target = checker.getTypeAtLocation(node);
      const source = checker.getTypeAtLocation(node.expression);
      if (!(target.flags & ts.TypeFlags.Unknown) && _containsAny(source, checker))
        _report(node, 'assertion', '');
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

_audit(projectPath, selectedPaths);
