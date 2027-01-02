/** @file Recognise a declaration moved verbatim between production packages of one domain. */
import ts from 'typescript';

/** Relate a finding in a nested callback or expression to its enclosing top-level declaration. */
export function declarationName(node)
{
  let statement = node;
  while (statement.parent && !ts.isSourceFile(statement.parent))
    statement = statement.parent;
  if (ts.isVariableStatement(statement))
  {
    const list = statement.declarationList;
    if (!(list.flags & ts.NodeFlags.Const) || list.declarations.length !== 1)
      return;
    const name = list.declarations[0].name;
    if (ts.isIdentifier(name))
      return name.text;
  }
  if (ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement) ||
      ts.isInterfaceDeclaration(statement) || ts.isTypeAliasDeclaration(statement))
    return statement.name?.text;
}

/** Mark duplicate names as ambiguous even when both declarations have the same text. */
export function recordDeclarations(source, path, registry, options)
{
  const domain = /^libs\/([^/]+)\/(?:[^/]+\/)*src\//u.exec(path)?.[1];
  if (!domain || /\/(?:tests?|fixtures)\/|\.(?:test|spec|d)\.[cm]?tsx?$/u.test(path))
    return;
  for (const statement of source.statements)
  {
    const name = declarationName(statement);
    if (!name)
      continue;
    // A direct export and an unrelated file-local constant cannot be the same statement.
    const exported = ts.getCombinedModifierFlags(statement) & ts.ModifierFlags.Export;
    const scope = options?.distinguishExports && exported ? '/exported/' : '/';
    const key = domain + scope + name;
    if (registry.has(key))
      registry.set(key, null);
    else
      registry.set(key, { path, name, text: statement.getText(source) });
  }
}

/** Match the whole statement except leading comments. A changed body must earn its own review. */
export function transferredDeclarations(previous, current)
{
  const transfers = new Map();
  for (const [key, original] of previous)
  {
    const destination = current.get(key);
    if (!original || !destination || original.path === destination.path)
      continue;
    if (original.text !== destination.text)
      continue;
    const moved = transfers.get(original.path) ?? new Map();
    moved.set(original.name, destination.path);
    transfers.set(original.path, moved);
  }
  return transfers;
}
