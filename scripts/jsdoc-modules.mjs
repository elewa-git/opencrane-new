/** @file Check that a module and the declarations it exports explain their purpose. */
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

/** Match both kinds of local export while leaving re-exports to their source file. */
function localExports(statements)
{
  const types = new Set();
  const values = new Set();
  for (const statement of statements)
  {
    if (ts.isExportAssignment(statement))
    {
      const value = ts.skipOuterExpressions(statement.expression);
      if (ts.isIdentifier(value))
      {
        values.add(value.text);
        types.add(value.text);
      }
      continue;
    }
    if (!ts.isExportDeclaration(statement) || statement.moduleSpecifier)
      continue;
    const clause = statement.exportClause;
    if (!clause || !ts.isNamedExports(clause))
      continue;
    for (const item of clause.elements)
    {
      const name = (item.propertyName ?? item.name).text;
      types.add(name);
      if (!statement.isTypeOnly && !item.isTypeOnly)
        values.add(name);
    }
  }
  return { values, types };
}

/** A local declaration can be visible through its own modifiers or a later export. */
function isExported(statement, name, names)
{
  return Boolean(ts.getCombinedModifierFlags(statement) & ts.ModifierFlags.Export) || names.has(name);
}

/** Require the purpose of each member consumers can use directly. */
function publicMember(member)
{
  if (member.name && ts.isPrivateIdentifier(member.name))
    return false;
  const hidden = ts.ModifierFlags.Private | ts.ModifierFlags.Protected;
  return !(ts.getCombinedModifierFlags(member) & hidden);
}

/** Identify signatures without names, including dictionary keys and callable interfaces. */
function memberName(member)
{
  if (member.name)
    return member.name.getText();
  if (ts.isIndexSignatureDeclaration(member))
    return '[index]';
  if (ts.isCallSignatureDeclaration(member))
    return '[call]';
  if (ts.isConstructSignatureDeclaration(member))
    return '[new]';
  if (ts.isConstructorDeclaration(member))
    return 'constructor';
}

/** Find object fields inside unions, intersections and generic wrappers such as Readonly. */
function checkTypeFields(type, owner, report)
{
  /** Continue with the field's own name when descending into a nested object. */
  function visit(node)
  {
    if (ts.isTypeLiteralNode(node))
      checkMembers(node.members, owner, report);
    else
      ts.forEachChild(node, visit);
  }
  if (type)
    visit(type);
}

/** Treat a constructor parameter that creates a public field like a class property. */
function checkParameterFields(constructor, owner, report)
{
  for (const parameter of constructor.parameters)
  {
    if (ts.isParameterPropertyDeclaration(parameter, constructor))
      checkMembers([parameter], owner, report);
  }
}

/** Include the owner to prevent a missing field description from moving to another public type. */
function checkMembers(members, owner, report)
{
  for (const member of members)
  {
    if (ts.isConstructorDeclaration(member))
      checkParameterFields(member, owner, report);
    const name = memberName(member);
    if (!name || !publicMember(member))
      continue;
    const path = owner + '.' + name;
    if (!hasValueSummary(member, name))
      report(member, path);
    checkTypeFields(member.type, path, report);
  }
}

/** Check public class members and named state choices on exported expressions. */
function checkExpressionMembers(expression, owner, report)
{
  if (!expression)
    return;
  const value = ts.skipOuterExpressions(expression);
  if (ts.isClassExpression(value))
  {
    checkMembers(value.members, owner, report);
    return;
  }
  if (!ts.isObjectLiteralExpression(value))
    return;
  for (let wrapper = value.parent; wrapper !== expression.parent; wrapper = wrapper.parent)
  {
    if (ts.isAssertionExpression(wrapper) && wrapper.type.getText() === 'const')
    {
      checkMembers(value.properties, owner, report);
      return;
    }
  }
}

/** Document exported types at their definition and inspect their public members. */
function checkType(statement, types, report)
{
  const name = statement.name?.text ?? 'default';
  if (!isExported(statement, name, types))
    return;
  if (!hasValueSummary(statement, name))
    report(statement, name);
  if (ts.isTypeAliasDeclaration(statement))
    checkTypeFields(statement.type, name, report);
  else
    checkMembers(statement.members, name, report);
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

/** Require a separate declaration for each public constant so its purpose is unambiguous. */
function checkConstants(statement, exported, report)
{
  const declarations = statement.declarationList;
  if (!(declarations.flags & ts.NodeFlags.Const))
    return;
  for (const declaration of declarations.declarations)
  {
    const names = [];
    collectBindings(declaration.name, names);
    for (const name of names)
    {
      if (!isExported(statement, name, exported))
        continue;
      const separate = names.length === 1 && declarations.declarations.length === 1;
      if (!separate || !hasValueSummary(statement, name))
        report(declaration, name);
      checkExpressionMembers(declaration.initializer, name, report);
    }
  }
}

/** A default identifier has a declaration elsewhere. An inline default has only this statement. */
function checkDefault(statement, report)
{
  const expression = statement.expression;
  const value = ts.skipOuterExpressions(expression);
  if (ts.isIdentifier(value))
    return;
  if (!hasValueSummary(statement, 'default'))
    report(statement, 'default');
  checkExpressionMembers(expression, 'default', report);
}

/** Check all local public declarations, including anonymous functions and classes. */
function checkDeclaration(statement, exported, report)
{
  if (ts.isVariableStatement(statement))
    checkConstants(statement, exported.values, report);
  else if (ts.isExportAssignment(statement))
    checkDefault(statement, report);
  else if (ts.isClassDeclaration(statement) || ts.isInterfaceDeclaration(statement) ||
    ts.isTypeAliasDeclaration(statement) || ts.isEnumDeclaration(statement))
    checkType(statement, exported.types, report);
  else if (ts.isFunctionDeclaration(statement))
  {
    const name = statement.name?.text ?? 'default';
    if (isExported(statement, name, exported.values) && !hasValueSummary(statement, name))
      report(statement, name);
  }
}

/** Record missing descriptions by declaration kind and name, independent of line numbers. */
export function moduleOmissions(file, code)
{
  const missing = [];
  const source = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true);
  const first = source.statements[0] ?? source.endOfFileToken;
  const introduction = fileTag(first.jsDoc?.[0]);
  const fileName = basename(file, extname(file));
  const title = fileName.replace(/[^\p{L}\p{N}]/gu, '');
  if (!hasSummary(introduction?.comment, title))
  {
    const header = { rule: 'file', path: file, line: 1, detail: '@file' };
    missing.push(header);
  }

  /** Keep repeated declarations separate even when their names match. */
  function report(statement, name)
  {
    const position = source.getLineAndCharacterOfPosition(statement.getStart());
    const rule = ts.SyntaxKind[statement.kind];
    const issue = { rule, path: file, detail: name, line: position.line + 1 };
    missing.push(issue);
  }

  const exported = localExports(source.statements);
  for (const statement of source.statements)
    checkDeclaration(statement, exported, report);
  return missing;
}
