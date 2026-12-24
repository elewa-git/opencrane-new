/** @file Check that a structural move preserves each recorded read and its access checks. */
import { existsSync, readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import ts from 'typescript';
import { readAtBase } from './ci/baseline.mjs';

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

const originalMigration = 'libs/models/main/src/budget-migration.ts';
const groupedMigration = 'libs/models/main/src/budgets/budget-migration.ts';

/** Keep the only default payer reader beside the commands that save spending limits. */
export const ceilingMigration = 'libs/budgets/ceilings/src/budget-migration.ts';

/** Accept one recorded payer reader. Reject a duplicate at either earlier location. */
export function budgetMigrationFile() {
  if (existsSync(ceilingMigration))
  {
    if (existsSync(originalMigration) || existsSync(groupedMigration))
      return;
    return ceilingMigration;
  }
  if (!existsSync(groupedMigration)) return originalMigration;
  if (!existsSync(originalMigration)) return groupedMigration;
}

const firstDelivery = 'libs/models/src/gateway-delivery.ts';
const modelsDelivery = 'libs/models/main/src/gateway-delivery.ts';
const toolsDelivery = 'libs/tools/catalogue/src/gateway/gateway-delivery.ts';
const configurationTypes = 'libs/events/main/src/gateway-configuration.ts';
const eventExports = 'libs/events/main/src/index.ts';

/** Check the actual declaration so a comment or string cannot stand in for a type or export. */
export function hasStatement(file, expected) {
  if (!existsSync(file)) return false;
  const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest);
  for (const statement of source.statements) {
    if (statement.getText(source) === expected) return true;
  }
  return false;
}

/** Follow the separately reviewed type extraction from the original delivery module. */
function sameGatewayDelivery(before, file, after) {
  const imported = "import type { GatewayAcknowledgement } from '@opencrane/events';";
  const exported = "export type { GatewayAcknowledgement } from './gateway-configuration.ts';";
  if (!hasStatement(file, imported) || !hasStatement(eventExports, exported)) return false;
  const source = ts.createSourceFile(firstDelivery, before, ts.ScriptTarget.Latest);
  let acknowledgement;
  let configuration;
  for (const statement of source.statements) {
    if (!ts.isTypeAliasDeclaration(statement)) continue;
    if (statement.name.text === 'GatewayAcknowledgement') acknowledgement = statement;
    if (statement.name.text === 'Configuration') configuration = statement;
  }
  if (!acknowledgement || !configuration) return false;
  if (!hasStatement(configurationTypes, configuration.getText(source))) return false;
  if (!hasStatement(configurationTypes, acknowledgement.getText(source))) return false;
  const expected = imported + '\n' + before.slice(0, acknowledgement.getFullStart()) +
    before.slice(acknowledgement.end);
  return sameImplementation(expected, after);
}

const memoryContract = 'libs/memory/main/src/access.types.ts';
const previousAccessImports = `import { assistantCreatedDataSchema, assistantSettingsChangedDataSchema,
  type MemoryIdentity } from '@opencrane/events';
import { memoryScopeId, type Db } from '@opencrane/projections';
import type { ModelAccessOptions } from '../models/access-routes.ts';`;
const accessImports = `import { assistantCreatedDataSchema, assistantSettingsChangedDataSchema } from '@opencrane/events';
import { memoryScopeId } from '@opencrane/projections';
import type { MemoryOptions, Scope } from './access.types.ts';

export type { MemoryOptions, Scope } from './access.types.ts';`;

/** Follow the two type aliases into their own file without ignoring any function or read. */
function sameMemoryAccess(before, after) {
  const source = ts.createSourceFile('access.ts', before, ts.ScriptTarget.Latest);
  const statements = source.statements;
  for (let index = 3; index < statements.length - 1; index++) {
    const options = statements[index];
    const scope = statements[index + 1];
    if (!ts.isTypeAliasDeclaration(options) || options.name.text !== 'MemoryOptions') continue;
    if (!ts.isTypeAliasDeclaration(scope) || scope.name.text !== 'Scope') return false;
    if (!sameMemoryOptions(options.getText(source), scope.getText(source))) return false;
    const start = statements[index - 3].getStart(source);
    const imports = before.slice(start, options.getStart(source)).trimEnd();
    const alias = 'GroupOptions as ModelAccessOptions';
    const grouped = previousAccessImports.replace('ModelAccessOptions', alias);
    if (imports !== previousAccessImports && !sameImplementation(grouped, imports)) return false;
    const expected = before.slice(0, start) + accessImports + '\n' + before.slice(scope.end);
    return sameImplementation(expected, after);
  }
  return false;
}

/** Only the reviewed participation fields replace the Server chat settings. */
function sameMemoryOptions(options, scope) {
  if (!existsSync(memoryContract)) return false;
  const text = readFileSync(memoryContract, 'utf8');
  const source = ts.createSourceFile(memoryContract, text, ts.ScriptTarget.Latest);
  if (source.parseDiagnostics.length) return false;
  const group = options.replaceAll('ModelAccessOptions', 'GroupOptions');
  const chat = group.replace("import('../chat/access.ts').ChatOptions", 'ParticipationOptions');
  const moved = chat.replace("import('../chat/options.ts').ChatOptions", 'ParticipationOptions');
  const expected = moved.replace("import('jose').JSONWebKeySet", 'JSONWebKeySet');
  const contract = [
    "import type { MemoryIdentity } from '@opencrane/events/memory';",
    "import type { GroupOptions, ParticipationOptions } from '@opencrane/people';",
    "import type { Db } from '@opencrane/projections';",
    "import type { JSONWebKeySet } from 'jose';",
    expected,
    scope,
  ];
  const actual = [];
  for (const statement of source.statements) actual.push(statement.getText(source));
  return isDeepStrictEqual(actual, contract);
}

/** Keep both actor exports pointed at the same files when the writer joins its budget helpers. */
export function sameMovedModule(previous, before, file, after) {
  if (previous === 'apps/server/src/memory/access.ts' && file === 'libs/memory/main/src/access.ts') {
    return sameImplementation(before, after) || sameMemoryAccess(before, after);
  }
  if ((previous === firstDelivery || previous === modelsDelivery) &&
      (file === modelsDelivery || file === toolsDelivery)) {
    return sameImplementation(before, after) || sameGatewayDelivery(before, file, after);
  }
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
    else if (specifier.text === './budget-migration.ts') {
      const migration = budgetMigrationFile();
      if (!migration) return false;
      if (migration === groupedMigration) continue;
      path = '../budget-migration.ts';
    } else continue;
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

// Remove these comparisons when the split sources and their counts are in the base revision.
const assistantReads = new Set(['turnDetails', 'visibleAssistant', 'assistantRow', 'change', 'isBusy']);
const readImport = "import { change, visibleAssistant } from '@opencrane/agents-shared/reads';";
const readExport = 'export { change, visibleAssistant };';

/** Allow two files to use the same binding but reject duplicates within a file. */
function addBindings(bindings, names) {
  for (const name of names) {
    const key = name.join('\0');
    if (bindings.has(key)) return false;
    bindings.add(key);
  }
  return true;
}

/** Set aside only the exact imports and exports needed to join the split declarations. */
function declarationParts(content, wiring) {
  const source = ts.createSourceFile('split.ts', content, ts.ScriptTarget.Latest, true);
  const bindings = new Set();
  const statements = [];
  const required = new Set(wiring);
  for (const statement of source.statements) {
    if (required.delete(statement.getText(source))) continue;
    if (ts.isImportDeclaration(statement) && statement.importClause && !statement.attributes) {
      const names = importBindings(statement.importClause);
      if (!names.length || !addBindings(bindings, names)) return;
      continue;
    }
    const variable = statement.declarationList?.declarations[0];
    const name = statement.name?.text ?? variable?.name?.text;
    statements.push({ name, text: statement.getFullText(source).trim() });
  }
  if (required.size) return;
  return { bindings, statements };
}

/** Compare each file in declaration order and require all the original bindings and code. */
function sameDeclarations(before, files) {
  const original = declarationParts(before, []);
  if (!original) return false;
  const bindings = new Set();
  let remaining = original.statements;
  for (const file of files) {
    const current = declarationParts(file.content, file.wiring);
    if (!current) return false;
    for (const binding of current.bindings) bindings.add(binding);
    const expected = [];
    const other = [];
    for (const statement of remaining) {
      if (!file.names || file.names.has(statement.name)) expected.push(statement.text);
      else other.push(statement);
    }
    if (file.names && expected.length !== file.names.size) return false;
    const actual = [];
    for (const statement of current.statements) actual.push(statement.text);
    if (!sameImplementation(expected.join('\n'), actual.join('\n'))) return false;
    remaining = other;
  }
  return !remaining.length && isDeepStrictEqual(original.bindings, bindings);
}

/** Accept only the reviewed handover of both reads, keeping each declaration in one place. */
export function sameAssistantReads(before, handler, operations) {
  const readers = { content: operations, wiring: [readExport], names: assistantReads };
  const routes = { content: handler, wiring: [readImport] };
  return sameDeclarations(before, [readers, routes]);
}

const handler = 'apps/ops/src/departure-cleanup.ts';
const people = 'libs/people/main/src/membership/departure/cleanup.ts';
const computers = 'libs/computers/lifecycle/src/departure.ts';
const writer = '#appendChanges unresolved change.type';
const shared = '  actor, type Change, readHistory, savedDeparture, cleanupInputs, personalAssistants,\n' +
  '  grantChanges, appendChanges, cleanupId,\n';
const peopleNames = new Set([
  'categories', 'actor', 'Change', 'readHistory', 'savedDeparture', 'cleanupInputs',
  'personalAssistants', 'grantChanges', 'appendChanges', 'cleanupId',
]);

/** Transfer one departure read or its existing dynamic writer only after checking all three files. */
export function movedDeparture(key, before, after) {
  if (key !== people && key !== people + writer) return false;
  const old = key === people ? handler : handler + writer;
  if (before[old] !== 1 || after[key] !== 1 || Object.hasOwn(after, old)) return false;
  if (readAtBase(people) !== undefined || readAtBase(computers) !== undefined) return false;
  const previous = readAtBase(handler);
  if (previous === undefined || !existsSync(handler)) return false;
  if (!existsSync(people) || !existsSync(computers)) return false;
  const cleanup = {
    content: readFileSync(people, 'utf8'), names: peopleNames,
    wiring: ['export {\n' + shared + '};'],
  };
  const suspension = {
    content: readFileSync(computers, 'utf8'), names: new Set(['suspendPersonalComputers']),
    wiring: [
      "import { readHistory, appendChanges, cleanupId } from '@opencrane/people/departure';",
      'export { suspendPersonalComputers };',
    ],
  };
  const dispatcher = {
    content: readFileSync(handler, 'utf8'),
    wiring: [
      "import { suspendPersonalComputers } from '@opencrane/computers';",
      "import {\n" + shared + "} from '@opencrane/people/departure';",
    ],
  };
  return sameDeclarations(previous, [cleanup, suspension, dispatcher]);
}

/** Keep this transfer limited to the original three company choice reads. */
const oldOptIn = 'libs/models/src/company-opt-in.ts';
const mainOptIn = 'libs/models/main/src/company-opt-in.ts';
const optInFold = 'libs/models/main/src/company-opt-in-fold.ts';
const optInManifest = 'libs/models/main/package.json';
const optInCommand = 'libs/tools/accounts/src/company/company-opt-in.ts';
/** Keep each import path, alias and type binding explicit in the account split. */
const optInFoldImports = `import { sha256HexOfJson as digest } from '@opencrane/events/digest';
import { recordIdSchema } from '@opencrane/events/ids';
import { z } from 'zod';
import type { StoredEvent } from '@opencrane/event-store';
import { companyOptInSetDataSchema } from '@opencrane/events/connections';
import type { EventEnvelope } from '@opencrane/events/envelope';`;
const optInId = "import { recordIdSchema as id } from '@opencrane/events/ids';";
const optInLink = "import { type Choice, subjectFor, validIdentity } from '@opencrane/models/company-opt-in';";
const optInCommandImports = `import { serverEvent } from '@opencrane/event-store';
import { sha256HexOfJson as digest } from '@opencrane/events/digest';
${optInId}
import { type Binding, authorityFence } from '@opencrane/authz';
import type { EventStore, StoredEvent } from '@opencrane/event-store';
import { companyOptInSetDataSchema } from '@opencrane/events/connections';
import type { EventEnvelope } from '@opencrane/events/envelope';
import { envelope } from '@opencrane/event-store';
import { history } from '@opencrane/event-store';
import { activeMember, MemberAccessRefused } from '@opencrane/people';
import { toolPolicyFromRows } from '@opencrane/models';
${optInLink}`;
const optInExport = 'export { type Choice, subjectFor, validIdentity };';
const foldNames = new Set([
  'id', 'Choice', 'Installation', 'subjectFor', 'validIdentity', 'foldCompanyOptIn',
]);
const commandNames = new Set([
  'CompanyOptInConflict', 'CompanyOptInInputInvalid', 'inputFields', 'inputSchema',
  'sameReceipt', 'currentInstallation', 'changeCompanyOptIn', 'saveCompanyOptIn',
]);

/** Check each destination separately so a matching binding in the other file cannot hide a change. */
function _hasExactImports(content, expected)
{
  const source = ts.createSourceFile('choice.ts', content, ts.ScriptTarget.Latest, true);
  const statements = [];
  for (const statement of source.statements)
  {
    if (ts.isImportDeclaration(statement))
      statements.push(statement.getText(source));
  }
  return statements.join('\n') === expected;
}

export { _hasExactImports as hasExactImports, sameDeclarations };

/** Require two new files and the original Models entry point to have gone. */
function _hasCompanyChoicePaths()
{
  if (existsSync(oldOptIn) || existsSync(mainOptIn))
    return false;
  if (!existsSync(optInFold) || !existsSync(optInManifest))
    return false;
  if (readAtBase(optInFold) !== undefined)
    return false;
  const manifest = JSON.parse(readFileSync(optInManifest, 'utf8'));
  return manifest.exports?.['./company-opt-in'] === './src/company-opt-in-fold.ts';
}

/** Check the exact fold and command before consuming the removed owner's allowance. */
export function movedCompanyChoice(previous, old, file, content)
{
  if (file !== optInCommand || old.count !== 3)
    return false;
  if (previous !== oldOptIn && previous !== mainOptIn)
    return false;
  if (!_hasCompanyChoicePaths() || !_hasExactImports(content, optInCommandImports))
    return false;
  const state = readFileSync(optInFold, 'utf8');
  if (!_hasExactImports(state, optInFoldImports))
    return false;
  const fold = { content: state, names: foldNames, wiring: [optInExport] };
  const command = { content, names: commandNames, wiring: [optInId, optInLink] };
  return sameDeclarations(old.content, [fold, command]);
}

// These two HTTP handlers still exist. Pin each reader and its single caller in Server.
const catalogueManifest = 'libs/tools/catalogue/package.json';
const accessReader = 'libs/tools/catalogue/src/policy/access-reads.ts';
const factsReader = 'libs/tools/catalogue/src/facts.ts';
const accessSplit = {
  route: 'apps/server/src/integrations/access-reads.ts',
  entry: './access-reads',
  target: './src/policy/access-reads.ts',
  routeNames: new Set(['emptyQuery', 'readToolCandidates', 'readToolAccess']),
  readerNames: new Set([
    'id', 'parameters', 'registration', 'sources', 'toolGrantSchema', 'membershipStatus',
    'registered', 'progress', 'grantRow', 'loadToolAccess',
  ]),
  routeImports: `import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { readActiveMember } from '@opencrane/people';
import { readModelAccessCandidates } from '@opencrane/projections';
import { modelAccessCandidatesQuerySchema, modelAccessCandidatesResponseSchema }
  from '@opencrane/protocol';
import type { GroupOptions } from '@opencrane/people';`,
  link: `import { parameters, registered, progress, loadToolAccess }
  from '@opencrane/tools-catalogue/access-reads';`,
  readerImports: `import { recordIdSchema } from '@opencrane/events/ids';
import { z } from 'zod';
import { grantStream, memberAuthorisation } from '@opencrane/authz';
import { grantGivenDataSchema, grantRevokedDataSchema } from '@opencrane/events-grants';
import { readEventAt } from '@opencrane/event-store';
import { inventoryIndexState, readToolGrantReferences } from '@opencrane/projections';
import { modelAccessGrantSchema } from '@opencrane/protocol';
import type { GroupOptions } from '@opencrane/people';`,
  publish: 'export { parameters, registered, progress };',
};
const factsSplit = {
  route: 'apps/server/src/integrations/facts.ts',
  entry: './integration-facts',
  target: './src/facts.ts',
  routeNames: new Set(['emptyQuery', 'readIntegrationFacts']),
  readerNames: new Set([
    'parameters', 'registrationFields', 'publicationFields', 'Publication', 'registration',
    'connected', 'savedGrant', 'publication', 'loadFacts',
  ]),
  routeImports: `import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { readActiveMember } from '@opencrane/people';
import type { GroupOptions } from '@opencrane/people';`,
  link: "import { parameters, loadFacts } from '@opencrane/tools-catalogue/integration-facts';",
  readerImports: `import { recordIdSchema } from '@opencrane/events/ids';
import { z } from 'zod';
import { readToolPolicy } from '@opencrane/models';
import { isToolPolicyAvailable, isToolReviewCurrent, readPublication } from '@opencrane/projections';
import { integrationFactsSchema, type ToolPolicy } from '@opencrane/protocol';
import type { GroupOptions } from '@opencrane/people';
import { loadToolAccess } from './policy/access-reads.ts';`,
  publish: 'export { parameters, loadFacts };',
};
const catalogueSplits = new Map([[accessReader, accessSplit], [factsReader, factsSplit]]);

/** Move one recorded read to a fresh file. The route must lose its allowance and retain its checks. */
export function movedCatalogueRead(file, count, before, after)
{
  const split = catalogueSplits.get(file);
  if (!split || count !== 1 || before[split.route] !== 1 || Object.hasOwn(after, split.route))
    return false;
  if (!existsSync(split.route))
    return false;
  const original = readAtBase(split.route);
  if (original === undefined)
    return false;
  const handler = readFileSync(split.route, 'utf8');
  return sameCatalogueSplit(file, original, handler);
}

/** Only permission reads can follow the admin handler. The facts route stays in Server. */
export function sameToolReads(original, handler)
{
  return sameCatalogueSplit(accessReader, original, handler);
}

/** Check the registration read, handler and public link together against the original route. */
function sameCatalogueSplit(file, original, handler)
{
  const split = catalogueSplits.get(file);
  if (!existsSync(file) || !existsSync(catalogueManifest) || readAtBase(file) !== undefined)
    return false;
  const manifest = JSON.parse(readFileSync(catalogueManifest, 'utf8'));
  if (manifest.exports?.[split.entry] !== split.target)
    return false;

  const operations = readFileSync(file, 'utf8');
  if (!_hasExactImports(handler, split.routeImports + '\n' + split.link))
    return false;
  if (!_hasExactImports(operations, split.readerImports))
    return false;
  const route = { content: handler, names: split.routeNames, wiring: [split.link] };
  const reader = { content: operations, names: split.readerNames, wiring: [split.publish] };
  return sameDeclarations(original, [route, reader]);
}

const imageHandler = 'libs/tools/catalogue/src/hosted/hosted-image-check.ts';
const handlerTypes = 'libs/handlers/main/src/dispatcher/scan.ts';
const handlerIndex = 'libs/handlers/main/src/index.ts';
const scannerExport = "export type { Scan } from './dispatcher/scan.ts';";
const originalHandlers =
  "import { registerHandler, type Handler, type HandlerRuntime } from '@opencrane/handlers';";
const scannerImport =
  "import { registerHandler, type Handler, type HandlerRuntime, type Scan } from '@opencrane/handlers';";
const eventStoreType = "import type { EventStore } from '@opencrane/event-store';";
const imageImports = [
  "import { isDeepStrictEqual } from 'node:util';",
  "import { getEventDefinition } from '@opencrane/events/event-lookup';",
  "import { hostedImageCheckRequestedSchema } from '@opencrane/events';",
  "import type { EventEnvelope } from '@opencrane/events/envelope';",
  eventStoreType,
  scannerImport,
  "import { readHostedImageScanAttempt } from '../index.ts';",
  "import { readEvents, type EventSource, type Query } from '@opencrane/projections';",
  "import { z } from 'zod';",
].join('\n');

/** Check the earlier Scan type move before transferring the single hosted image read. */
export function movedImageCheck(previous, old, file, content)
{
  if (file !== imageHandler || old.count !== 1 || previous !== 'apps/ops/src/hosted-image-check.ts')
    return false;
  if (!existsSync(handlerTypes) || readAtBase(handlerTypes) !== undefined)
    return false;
  if (!_hasExactImports(content, imageImports) || !hasStatement(handlerIndex, scannerExport))
    return false;
  const type = readFileSync(handlerTypes, 'utf8');
  const source = ts.createSourceFile(handlerTypes, type, ts.ScriptTarget.Latest);
  if (source.statements.length !== 2 || !ts.isTypeAliasDeclaration(source.statements[1]))
    return false;
  if (!_hasExactImports(type, eventStoreType))
    return false;

  // Compare the original bindings after checking the extra type import and its exact destination.
  const scan = { content: type, names: new Set(['Scan']), wiring: [] };
  const originalBindings = content.replace(scannerImport, originalHandlers);
  const operation = { content: originalBindings, wiring: [] };
  return sameDeclarations(old.content, [scan, operation]);
}
