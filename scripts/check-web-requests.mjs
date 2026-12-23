import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import ts from 'typescript';
import { readAtBase } from './ci/baseline.mjs';

const baselinePath = 'scripts/web-component-requests.json';

/** Include new files before staging and scan the whole Web workspace for components. */
function webSources() {
  const args = ['ls-files', '--cached', '--others', '--exclude-standard', '-z', '--', 'apps/web'];
  const paths = execFileSync('git', args, { encoding: 'utf8' });
  const files = new Set();
  for (const file of paths.split('\0')) {
    if (!file.endsWith('.ts') || /\.(spec|test|d)\.ts$/.test(file)) continue;
    if (existsSync(file)) files.add(file);
  }
  return files;
}

/** Keep renamed Angular imports visible to both decorator and HTTP checks. */
function angularNames(source) {
  const names = new Map();
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement)) continue;
    if (!statement.moduleSpecifier.text.startsWith('@angular/')) continue;
    const bindings = statement.importClause?.namedBindings;
    if (!bindings || !ts.isNamedImports(bindings)) continue;
    for (const entry of bindings.elements) {
      names.set(entry.name.text, (entry.propertyName ?? entry.name).text);
    }
  }
  return names;
}

/** Recognise direct, aliased and namespace access without matching comments or strings. */
function identifier(node, names) {
  if (ts.isIdentifier(node)) return names.get(node.text) ?? node.text;
  if (ts.isPropertyAccessExpression(node)) return node.name.text;
  if (ts.isElementAccessExpression(node)) return node.argumentExpression.text;
  return undefined;
}

/** Include file-level helpers such as the account screen's request function. */
function containsComponent(source, names) {
  for (const statement of source.statements) {
    if (!ts.isClassDeclaration(statement)) continue;
    for (const decorator of ts.getDecorators(statement) ?? []) {
      const call = decorator.expression;
      if (ts.isCallExpression(call) && identifier(call.expression, names) === 'Component') return true;
    }
  }
  return false;
}

/** Track each operation separately so deleting one call cannot fund a new one. */
function operation(node) {
  const names = [];
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (ts.isClassDeclaration(parent) || ts.isMethodDeclaration(parent) ||
      ts.isFunctionDeclaration(parent) || ts.isPropertyDeclaration(parent)) {
      if (parent.name) names.unshift(parent.name.getText());
    }
  }
  return names.join('.') || 'module';
}

/** Reject HTTP client injection and aliases as well as direct browser requests. */
function request(node, names) {
  if (ts.isCallExpression(node) || ts.isNewExpression(node)) {
    const name = identifier(node.expression, names);
    if (name === 'fetch' || name === 'XMLHttpRequest') {
      const target = node.arguments?.[0]?.getText() ?? '';
      return `${name}(${target})`;
    }
  }
  if (ts.isVariableDeclaration(node) && node.initializer &&
    identifier(node.initializer, names) === 'fetch') return 'fetch alias';
  if (ts.isIdentifier(node) && identifier(node, names) === 'HttpClient' &&
    !ts.isImportSpecifier(node.parent)) return 'HttpClient';
  return undefined;
}

/** Preserve duplicates and ignore changes to line numbers. */
function requestSites(file) {
  const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
  const names = angularNames(source);
  if (!containsComponent(source, names)) return [];
  const sites = [];
  /** Walk the complete file once a component has been identified. */
  function visit(node) {
    const call = request(node, names);
    if (call) sites.push(`${operation(node)} ${call}`);
    ts.forEachChild(node, visit);
  }
  visit(source);
  return sites.sort();
}

/** Report the inventory for review when requests move into stores. */
function inventory() {
  const entries = {};
  for (const file of webSources()) {
    const sites = requestSites(file);
    if (sites.length) entries[file] = sites;
  }
  return entries;
}

/** Consume one old site per current call, including repeated calls to the same endpoint. */
function checkSites(file, sites, previous) {
  const remaining = [...previous];
  for (const site of sites) {
    const index = remaining.indexOf(site);
    if (index === -1) throw new Error(`${file}: move this HTTP request to a store: ${site}`);
    remaining.splice(index, 1);
  }
}

/** Verify source counts and refuse new allowances against the merge base. */
function main() {
  const actual = inventory();
  if (process.argv.includes('--list')) {
    console.log(JSON.stringify(actual, null, 2));
    return;
  }
  const recorded = JSON.parse(readFileSync(baselinePath, 'utf8'));
  const base = readAtBase(baselinePath);
  const previous = base === undefined ? recorded : JSON.parse(base);
  const files = new Set([...Object.keys(actual), ...Object.keys(recorded)]);
  for (const file of files) {
    checkSites(file, actual[file] ?? [], previous[file] ?? []);
    if (!isDeepStrictEqual(actual[file], recorded[file])) {
      throw new Error(`${file}: update the component request list after moving calls to a store`);
    }
  }
  console.log(`Web component files with HTTP requests: ${files.size}.`);
}

main();
