import { isDeepStrictEqual } from 'node:util';
import ts from 'typescript';

/** Retain both the exported and local names, including type-only imports split into a new line. */
function namedBinding(specifier, typeOnly) {
  const kind = typeOnly || specifier.isTypeOnly ? 'type' : 'value';
  const exported = specifier.propertyName ?? specifier.name;
  return [kind, 'named', exported.text, specifier.name.text];
}

/** Ignore module paths but keep the exact set of bindings, including duplicates. */
function importBindings(clause) {
  const bindings = [];
  const kind = clause.isTypeOnly ? 'type' : 'value';
  if (clause.name) bindings.push([kind, 'default', clause.name.text]);
  const names = clause.namedBindings;
  if (!names) return bindings;
  if (ts.isNamespaceImport(names)) {
    bindings.push([kind, 'namespace', names.name.text]);
    return bindings;
  }
  for (const entry of names.elements) {
    bindings.push(namedBinding(entry, clause.isTypeOnly));
  }
  return bindings;
}

/** Ignore only documentation attached to a declaration, never text inside strings or templates. */
function documentation(source) {
  const comments = [];
  /** Collect the original offsets so the remaining source can be compared verbatim. */
  function visit(node) {
    for (const doc of node.jsDoc ?? []) {
      comments.push({ start: doc.getStart(source), end: doc.end, text: doc.getText(source) });
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  return comments;
}

/** Compare ordinary imports as bindings. Keep side effects and import attributes verbatim. */
function imports(source) {
  const declarations = [];
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement) || !statement.importClause || statement.attributes) {
      continue;
    }
    const bindings = importBindings(statement.importClause);
    if (bindings.length) {
      declarations.push({ start: statement.getStart(source), end: statement.end, bindings });
    }
  }
  return declarations;
}

/** Compare code between imports byte for byte. Ignore indentation following added declarations. */
function moveParts(content) {
  const source = ts.createSourceFile('move.ts', content, ts.ScriptTarget.Latest, true);
  const comments = documentation(source);
  const parts = [...comments, ...imports(source)];
  parts.sort(byStart);
  const bindings = [];
  const summaries = [];
  let code = '';
  let position = 0;
  for (const part of parts) {
    code += content.slice(position, part.start);
    if (part.bindings) {
      for (const binding of part.bindings) bindings.push([code.length, ...binding]);
    } else {
      summaries.push([code.length, part.text]);
    }
    position = part.end;
    while (position < content.length && /\s/u.test(content[position])) position++;
  }
  code += content.slice(position);
  bindings.sort(compareBindings);
  return { code, bindings, summaries };
}

/** Process disjoint source ranges in their original order. */
function byStart(first, second) {
  return first.start - second.start;
}

/** Permit a split to group type imports separately from runtime imports. */
function compareBindings(first, second) {
  return first.join('\0').localeCompare(second.join('\0'));
}

/** Keep existing summaries at their original declarations while permitting new ones. */
function retainsSummaries(before, after) {
  let index = 0;
  for (const summary of after) {
    if (isDeepStrictEqual(before[index], summary)) index++;
  }
  return index === before.length;
}

/** A path change must not hide a refactor or transfer a read to a different operation. */
export function sameImplementation(before, after) {
  if (before === after) return true;
  const previous = moveParts(before);
  const current = moveParts(after);
  return previous.code === current.code &&
    isDeepStrictEqual(previous.bindings, current.bindings) &&
    retainsSummaries(previous.summaries, current.summaries);
}

/** Keep both actor exports pointed at the same files when the writer joins its budget helpers. */
export function sameMovedModule(previous, before, file, after) {
  if (previous !== 'libs/models/main/src/actor.ts' ||
      file !== 'libs/models/main/src/budgets/actor.ts') {
    return sameImplementation(before, after);
  }
  const source = ts.createSourceFile(previous, before, ts.ScriptTarget.Latest, true);
  let expected = before;
  for (const statement of source.statements.toReversed()) {
    if (!ts.isExportDeclaration(statement)) continue;
    const specifier = statement.moduleSpecifier;
    if (!specifier || !ts.isStringLiteral(specifier)) continue;
    let path;
    if (specifier.text === './budgets/budget-refusal.ts') path = './budget-refusal.ts';
    else if (specifier.text === './budget-migration.ts') path = '../budget-migration.ts';
    else continue;
    expected = expected.slice(0, specifier.getStart(source) + 1) + path +
      expected.slice(specifier.end - 1);
  }
  return sameImplementation(expected, after);
}

/** Match a separately imported list only when its file contains the original declaration alone. */
function importedList(statement, checker) {
  if (!ts.isImportDeclaration(statement) || statement.attributes) return;
  const clause = statement.importClause;
  if (!clause || clause.name || clause.isTypeOnly) return;
  const names = clause.namedBindings;
  if (!names || !ts.isNamedImports(names) || names.elements.length !== 1) return;
  const entry = names.elements[0];
  if (entry.isTypeOnly || entry.propertyName) return;
  const alias = checker.getSymbolAtLocation(entry.name);
  if (!alias || !(alias.flags & ts.SymbolFlags.Alias)) return;
  const target = checker.getAliasedSymbol(alias);
  const declaration = target.valueDeclaration;
  if (!declaration || !ts.isVariableDeclaration(declaration)) return;
  const source = declaration.getSourceFile();
  if (source.statements.length !== 1) return;
  const list = source.statements[0];
  if (!isStringList(list) || declaration.name.getText() !== entry.name.text) return;
  return list.getText(source);
}

/** Allow no executable initialiser, spread or other declaration to leave the checked reader. */
function isStringList(statement) {
  if (!ts.isVariableStatement(statement)) return false;
  const variables = statement.declarationList;
  if (!(variables.flags & ts.NodeFlags.Const) || variables.declarations.length !== 1) return false;
  const value = variables.declarations[0].initializer;
  if (!value || !ts.isArrayLiteralExpression(value)) return false;
  return value.elements.every(ts.isStringLiteral);
}

/** Keep the read and every other statement identical after a separate list extraction. */
export function sameAfterListMove(before, program, file) {
  const current = program.getSourceFile(file);
  if (!current) return false;
  const previous = ts.createSourceFile('prior.ts', before, ts.ScriptTarget.Latest, true);
  const lists = previous.statements.filter(isStringList);
  if (!lists.length) return false;
  const checker = program.getTypeChecker();
  for (const statement of current.statements) {
    const text = importedList(statement, checker);
    if (!text) continue;
    for (const list of lists) {
      if (list.getText(previous) !== text) continue;
      const remaining = before.slice(0, list.getFullStart()) + before.slice(list.end);
      const reconstructed = statement.getText(current) + '\n' + remaining;
      if (sameImplementation(reconstructed, current.text)) return true;
    }
  }
  return false;
}
