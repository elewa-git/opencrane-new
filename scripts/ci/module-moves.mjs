/** @file Check whether a module kept the same behaviour and bindings when its path changed. */
import { isDeepStrictEqual } from 'node:util';

import ts from 'typescript';

/** Retain both the exported and local names, including type-only imports split into a new line. */
function namedBinding(specifier, typeOnly) {
  const kind = typeOnly || specifier.isTypeOnly ? 'type' : 'value';
  const exported = specifier.propertyName ?? specifier.name;
  return [kind, 'named', exported.text, specifier.name.text];
}

/** Ignore module paths but keep the exact set of bindings, including duplicates. */
export function importBindings(clause) {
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
