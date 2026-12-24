/** @file Keep browser requests in stores and compare existing component requests with Git. */

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { basename, dirname, join, relative } from 'node:path/posix';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import ts from 'typescript';
import { baseCommit, readAtBase } from './ci/baseline.mjs';
import { sameImplementation } from './whole-stream-moves.mjs';

const baselinePath = 'scripts/web-component-requests.json';

/** Include new files before staging and scan the whole Web workspace for components. */
function webSources(base) {
  const args = base
    ? ['ls-tree', '-r', '--name-only', '-z', base, '--', 'apps/web']
    : ['ls-files', '--cached', '--others', '--exclude-standard', '-z', '--', 'apps/web'];
  const paths = execFileSync('git', args, { encoding: 'utf8' });
  const files = new Set();
  for (const file of paths.split('\0')) {
    if (!file.endsWith('.ts') || /\.(spec|test|d)\.ts$/.test(file)) continue;
    if (base || existsSync(file)) files.add(file);
  }
  return files;
}

/** Keep renamed Angular imports visible to both decorator and HTTP checks. */
export function angularNames(source) {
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
export function identifier(node, names) {
  if (ts.isIdentifier(node)) return names.get(node.text) ?? node.text;
  if (ts.isPropertyAccessExpression(node)) return node.name.text;
  if (ts.isElementAccessExpression(node)) return node.argumentExpression.text;
  return undefined;
}

/** Include file-level helpers such as the account screen's request function. */
function componentCall(source, names) {
  for (const statement of source.statements) {
    if (!ts.isClassDeclaration(statement)) continue;
    for (const decorator of ts.getDecorators(statement) ?? []) {
      const call = decorator.expression;
      if (ts.isCallExpression(call) && identifier(call.expression, names) === 'Component') return call;
    }
  }
}

/** Track each operation separately so deleting one call cannot fund a new one. */
export function operation(node) {
  const names = [];
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (ts.isClassDeclaration(parent) || ts.isMethodDeclaration(parent) ||
      ts.isFunctionDeclaration(parent) || ts.isPropertyDeclaration(parent)) {
      if (parent.name) names.unshift(parent.name.getText());
    }
  }
  return names.join('.') || 'module';
}

// Keep raw request functions inside state. Some modules also export display helpers.
// An empty list means every runtime export in that module makes requests.
const requestModules = new Map([
  ['state/conversations/requests/chat-session-http', [
    'readChatIdentity', 'requestChat', 'postChat', 'readChatTail', 'savedChatChange', 'sendChatMessage',
  ]],
  ['state/conversations/direct/requests/chat-api', []],
  ['state/people/members/search/member-search-api', []],
  ['state/people/members/members-api', []],
  ['state/people/ownership/ownership-api', []],
  ['state/people/groups/requests/groups-api', [
    'fetchGroups', 'fetchGroup', 'sendCreateGroup', 'sendRemoveMember', 'sendAddMember',
    'fetchChange', 'followChange',
  ]],
  ['state/people/shared-assistants/shared-assistant-choices', ['readAdminChoices']],
  ['state/onboarding/entry', ['onboardingEntry']],
  ['state/onboarding/survey/survey-work', ['readCurrentGroups']],
  ['state/onboarding/requests/onboarding-command', ['postOnboardingCommand']],
  ['state/models/providers/provider-api', [
    'readJson', 'readProvider', 'readProviders', 'readProviderChange', 'readRegistry',
    'sendProviderCommand',
  ]],
  ['state/models/spending/spending-reads', ['readBudget', 'readEffects', 'readEffect']],
  ['state/tools/approvals/requests/approval-requests', ['requestApprovalPage', 'submitApprovalDecision']],
  ['state/tools/approvals/requests/approval-tool-choice', ['saveApprovalToolChoice']],
  ['state/memory/requests/memory-change', ['requestChange']],
  ['state/memory/requests/memory-panel-reads', ['readScopes', 'readPage', 'readDetail']],
  ['state/files/uploads/upload', ['sendUpload']],
]);

/** Check the imported name before an alias can hide a request or pass it to another function. */
function importedRequest(target, bindings)
{
  const directory = dirname(target.getSourceFile().fileName);
  const path = relative('apps/web', join(directory, target.text));
  const name = path.replace(/\.[cm]?[jt]s$/u, '');
  const requests = requestModules.get(name);
  if (!requests)
    return undefined;

  if (!bindings || ts.isNamespaceImport(bindings) || ts.isNamespaceExport(bindings))
    return name + ' namespace';

  for (const entry of bindings.elements)
  {
    const original = (entry.propertyName ?? entry.name).text;
    if (!entry.isTypeOnly && (!requests.length || requests.includes(original)))
      return name + '.' + original;
  }
  return undefined;
}

/** Check runtime imports, re-exports and literal dynamic imports in the same way. */
function requestDependency(node)
{
  if (ts.isImportDeclaration(node) && node.importClause && !node.importClause.isTypeOnly)
    return importedRequest(node.moduleSpecifier, node.importClause.namedBindings);
  if (ts.isExportDeclaration(node) && node.moduleSpecifier && !node.isTypeOnly)
    return importedRequest(node.moduleSpecifier, node.exportClause);
  if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword)
  {
    const target = node.arguments[0];
    if (target && ts.isStringLiteralLike(target))
      return importedRequest(target);
  }
  return undefined;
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
export function requestSites(file, text) {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const names = angularNames(source);
  const feature = file.startsWith('apps/web/src/app/features/');
  if (!feature && !componentCall(source, names))
    return [];
  const sites = [];
  /** Include helpers so a request cannot move from a component into an adjacent feature file. */
  function visit(node) {
    const call = request(node, names) ?? requestDependency(node);
    if (call) sites.push(`${operation(node)} ${call}`);
    ts.forEachChild(node, visit);
  }
  visit(source);
  return sites.sort();
}

/** Report the inventory for review when requests move into stores. */
function inventory(base) {
  const entries = {};
  for (const file of webSources(base)) {
    const text = base ? readAtBase(file) : readFileSync(file, 'utf8');
    const sites = requestSites(file, text);
    if (sites.length) entries[file] = sites;
  }
  return entries;
}

/** The first ledger must agree with Git even when the same change introduces this check. */
function previousInventory(recorded) {
  const ledger = readAtBase(baselinePath);
  if (ledger !== undefined) return JSON.parse(ledger);
  const base = baseCommit();
  return base ? inventory(base) : recorded;
}

/** Keep a shared stylesheet at its original location when the component changes folder. */
function expectedResource(value, key, old, file) {
  const name = basename(old, '.ts');
  if (key === 'templateUrl' && value === './' + name + '.html') {
    return './' + name + '.component.html';
  }
  if (key !== 'styleUrl' || !value.endsWith('.css')) return value;
  if (value === './' + name + '.css') return './' + name + '.component.css';
  if (!value.startsWith('./') && !value.startsWith('../')) return value;
  const original = join(dirname(old), value);
  const path = relative(dirname(file), original);
  return path.startsWith('../') ? path : './' + path;
}

/** Rewrite only direct resource literals in the original Angular component metadata. */
function renamedResources(before, old, file) {
  const source = ts.createSourceFile(old, before, ts.ScriptTarget.Latest, true);
  const call = componentCall(source, angularNames(source));
  const metadata = call?.arguments[0];
  if (!metadata || !ts.isObjectLiteralExpression(metadata)) return before;
  let result = '';
  let offset = 0;
  for (const property of metadata.properties) {
    if (!ts.isPropertyAssignment(property)) continue;
    const value = property.initializer;
    if (!ts.isStringLiteral(value)) continue;
    const expected = expectedResource(value.text, property.name.getText(), old, file);
    if (expected === value.text) continue;
    result += before.slice(offset, value.getStart() + 1) + expected;
    offset = value.end - 1;
  }
  return result + before.slice(offset);
}

/** Transfer all sites together, once, when the original component leaves its old folder. */
function movedSites(file, sites, previous) {
  if (!file.startsWith('apps/web/src/app/features/') || !file.endsWith('.component.ts')) return [];
  if (readAtBase(file) !== undefined) return [];
  const name = basename(file, '.component.ts');
  for (const [old, requests] of previous) {
    if (basename(old) !== name + '.ts' || existsSync(old)) continue;
    if (!isDeepStrictEqual(sites, requests)) continue;
    const before = readAtBase(old);
    if (before === undefined || !isDeepStrictEqual(requestSites(old, before), requests)) continue;
    const expected = renamedResources(before, old, file);
    if (!sameImplementation(expected, readFileSync(file, 'utf8'))) continue;
    previous.delete(old);
    return requests;
  }
  return [];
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
  const previous = new Map(Object.entries(previousInventory(recorded)));
  const files = new Set([...Object.keys(actual), ...Object.keys(recorded)]);
  for (const file of files) {
    const sites = actual[file] ?? [];
    const allowed = previous.get(file) ?? movedSites(file, sites, previous);
    checkSites(file, sites, allowed);
    if (!isDeepStrictEqual(actual[file], recorded[file])) {
      throw new Error(`${file}: update the component request list after moving calls to a store`);
    }
  }
  console.log(`Web component or feature files with HTTP requests: ${files.size}.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main();
