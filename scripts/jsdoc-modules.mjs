/** @file Check that a module and the declarations it exports explain their purpose. */
import { readFileSync } from 'node:fs';
import { basename, extname } from 'node:path';

import ts from 'typescript';

/** Reject empty comments, placeholders and labels that repeat the name alone. */
export function hasSummary(comment, name)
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
export function inspectModule(file, failures)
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
