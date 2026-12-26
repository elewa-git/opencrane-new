/** @file Resolve local constants and imports for the architecture and service checks. */
import ts from 'typescript';

/** Distinguish erased types from references that cause Node to load a module. */
export function moduleReference(node)
{
  if (!ts.isStringLiteralLike(node))
    return;
  const parent = node.parent;
  if (ts.isLiteralTypeNode(parent) && ts.isImportTypeNode(parent.parent))
    return 'type';
  if (ts.isImportDeclaration(parent) || ts.isExportDeclaration(parent))
  {
    if (parent.isTypeOnly || parent.importClause?.isTypeOnly)
      return 'type';
    // With verbatimModuleSyntax even an empty list of remaining bindings loads the module.
    return 'runtime';
  }
  if (!ts.isCallExpression(parent) || parent.arguments[0] !== node)
    return;
  const loader = parent.expression;
  if (loader.kind === ts.SyntaxKind.ImportKeyword ||
    (ts.isIdentifier(loader) && loader.text === 'require'))
    return 'runtime';
}

/** Follow the local side of an export and respect shadowed names in nested functions. */
export function declaration(name, checker)
{
  if (!ts.isIdentifier(name))
    return;
  const symbol = ts.isExportSpecifier(name.parent)
    ? checker.getExportSpecifierLocalTargetSymbol(name.parent)
    : checker.getSymbolAtLocation(name);
  return symbol?.declarations?.[0];
}

/** Resolve only direct constant aliases, never the result of a call or a mutable binding. */
export function original(expression, checker)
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

/** Recover the field chosen by an object pattern, including a renamed or computed key. */
export function objectBinding(identifier, checker)
{
  const entry = declaration(identifier, checker);
  if (!entry || !ts.isBindingElement(entry) || !ts.isObjectBindingPattern(entry.parent) ||
    entry.dotDotDotToken)
    return;
  const key = entry.propertyName ?? entry.name;
  const owner = entry.parent.parent;
  const name = fieldName(key, checker);
  if (name)
    return { name, owner };
}

/** Accept computed keys only when a local constant gives the exact property name. */
export function fieldName(key, checker)
{
  if (!ts.isComputedPropertyName(key))
    return key.text;
  const value = original(key.expression, checker);
  if (ts.isStringLiteralLike(value))
    return value.text;
}

/** Read a literal property name without confusing an unrelated variable called listen with a key. */
export function propertyName(value, checker)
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
export function importedBinding(expression, checker)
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

/** Resolve local names only. Both the old and new revision must use their own declarations. */
export function sourceProgram(tree, paths)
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
