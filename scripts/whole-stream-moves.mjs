/** @file Check that a structural move preserves each recorded read and its access checks. */
import { existsSync, readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import ts from 'typescript';
import { importBindings, sameImplementation } from './ci/module-moves.mjs';
import { readAtBase, readAtRevision } from './ci/baseline.mjs';
import { transferredAcknowledgement } from './gateway-acknowledgement-move.mjs';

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
const configurationTypes = 'libs/events/tools/gateway/src/gateway-configuration.types.ts';
const gatewayManifest = 'libs/events/tools/gateway/package.json';

/** Read all parts of a move from the same revision, including the original type exports. */
function contentAtMove(file, revision)
{
  if (revision)
    return readAtRevision(file, revision);
  if (existsSync(file))
    return readFileSync(file, 'utf8');
}

/** Check the actual declaration so a comment or string cannot stand in for a type or export. */
function hasStatement(file, expected, revision) {
  const content = contentAtMove(file, revision);
  if (!content)
    return false;
  const source = ts.createSourceFile(file, content, ts.ScriptTarget.Latest);
  for (const statement of source.statements) {
    if (statement.getText(source) === expected) return true;
  }
  return false;
}

const acknowledgementImport =
  "import type { GatewayAcknowledgement } from '@opencrane/events-tools-gateway/types';";

/** Require delivery to read the acknowledgement from the package that checks saved routes. */
function importsGatewayAcknowledgement(file)
{
  if (!existsSync(gatewayManifest))
    return false;
  const manifest = JSON.parse(readFileSync(gatewayManifest, 'utf8'));
  if (manifest.name !== '@opencrane/events-tools-gateway' ||
      manifest.exports?.['.'] !== './src/gateway-configuration.ts' ||
      manifest.exports?.['./types'] !== './src/gateway-configuration.types.ts')
    return false;
  return hasStatement(file, acknowledgementImport);
}

/** Follow the separately reviewed type extraction from the original delivery module. */
function sameGatewayDelivery(before, file, after)
{
  if (!importsGatewayAcknowledgement(file))
    return false;
  if (!existsSync(configurationTypes))
    return false;
  const source = ts.createSourceFile(firstDelivery, before, ts.ScriptTarget.Latest);
  const contents = readFileSync(configurationTypes, 'utf8');
  const target = ts.createSourceFile(configurationTypes, contents, ts.ScriptTarget.Latest);
  const schemaImport =
    "import type { gatewayConfigurationSchema } from './gateway-configuration.ts';";
  if (target.statements.length !== 3 || target.statements[0].getText(target) !== schemaImport)
    return false;
  const acknowledgement = transferredAcknowledgement(source, target);
  if (!acknowledgement)
    return false;
  const expected = acknowledgementImport + '\n' + before.slice(0, acknowledgement.getFullStart()) +
    before.slice(acknowledgement.end);
  return sameImplementation(expected, after);
}

const formerMemoryContract = 'apps/server/src/memory/access.types.ts';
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
function sameMemoryAccess(before, after, revision)
{
  const source = ts.createSourceFile('access.ts', before, ts.ScriptTarget.Latest);
  const statements = source.statements;
  for (let index = 3; index < statements.length - 1; index++) {
    const options = statements[index];
    const scope = statements[index + 1];
    if (!ts.isTypeAliasDeclaration(options) || options.name.text !== 'MemoryOptions')
      continue;
    if (!ts.isTypeAliasDeclaration(scope) || scope.name.text !== 'Scope')
      return false;
    if (!sameMemoryOptions(options.getText(source), scope.getText(source), revision))
      return false;
    const start = statements[index - 3].getStart(source);
    const imports = before.slice(start, options.getStart(source)).trimEnd();
    const alias = 'GroupOptions as ModelAccessOptions';
    const grouped = previousAccessImports.replace('ModelAccessOptions', alias);
    if (imports !== previousAccessImports && !sameImplementation(grouped, imports))
      return false;
    const expected = before.slice(0, start) + accessImports + '\n' + before.slice(scope.end);
    return sameImplementation(expected, after);
  }
  return false;
}

/** Require the separately extracted type file to move once, alongside the reader. */
function movedMemoryContract(text, revision)
{
  const parent = revision + '^';
  if (contentAtMove(formerMemoryContract, parent) !== text)
    return false;
  if (contentAtMove(memoryContract, parent) !== undefined)
    return false;
  return contentAtMove(formerMemoryContract, revision) === undefined;
}

/** Only the reviewed participation fields replace the Server chat settings. */
function sameMemoryOptions(options, scope, revision)
{
  const text = contentAtMove(memoryContract, revision);
  if (!text)
    return false;
  if (revision && !movedMemoryContract(text, revision))
    return false;
  const source = ts.createSourceFile(memoryContract, text, ts.ScriptTarget.Latest);
  if (source.parseDiagnostics.length)
    return false;
  const group = options.replaceAll('ModelAccessOptions', 'GroupOptions');
  const chat = group.replace("import('../chat/access.ts').ChatOptions", 'ParticipationOptions');
  const moved = chat.replace("import('../chat/options.ts').ChatOptions", 'ParticipationOptions');
  const expected = moved.replace("import('jose').JSONWebKeySet", 'JSONWebKeySet');
  const contract = [
    "import type { MemoryIdentity } from '@opencrane/events/memory';",
    "import type { GroupOptions, ParticipationOptions } from '@opencrane/people/group-options';",
    "import type { Db } from '@opencrane/projections/db';",
    "import type { JSONWebKeySet } from 'jose';",
    expected,
    scope,
  ];
  const actual = [];
  for (const statement of source.statements)
    actual.push(statement.getText(source));
  if (isDeepStrictEqual(actual, contract))
    return true;
  if (!revision)
    return false;
  // The original transfer predates direct package exports. New transfers require them.
  const initialContract = [
    "import type { ParticipationOptions } from '@opencrane/conversations';",
    "import type { MemoryIdentity } from '@opencrane/events';",
    "import type { GroupOptions } from '@opencrane/people';",
    "import type { Db } from '@opencrane/projections';",
    "import type { JSONWebKeySet } from 'jose';",
    expected,
    scope,
  ];
  return isDeepStrictEqual(actual, initialContract);
}

/** Compare the reviewed module transfer before checking each later read in its history. */
export function sameMovedModule(previous, before, file, after, revision)
{
  if (previous === 'apps/server/src/memory/access.ts' && file === 'libs/memory/main/src/access.ts') {
    // A later repair can restore the original text. Always trace a committed reader.
    if (!revision && contentAtMove(file, 'HEAD') !== undefined)
      return false;
    return sameImplementation(before, after) || sameMemoryAccess(before, after, revision);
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

/** Resolve the list today and check the reader as it was written at the time of the move. */
export function sameAfterListMove(before, program, file, movedReader) {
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
      if (sameImplementation(reconstructed, movedReader ?? current.text)) return true;
    }
  }
  return false;
}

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

const payloadImport = "import type { EventPayload } from '@opencrane/events-definitions/types';";
const oldChange = 'type Change = { type: string; resource: string; data: Record<string, unknown> };';
const savedChange = 'type Change = { type: string; resource: string; data: EventPayload };';

/** Match the one reviewed type substitution without changing either operation under comparison. */
function departureDeclarations(previous, cleanup)
{
  if (!hasStatement(people, savedChange))
    return previous;
  cleanup.wiring.push(payloadImport);
  return previous.replace(oldChange, savedChange);
}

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
      "import { suspendPersonalComputers } from '@opencrane/computers-lifecycle/departure';",
      "import {\n" + shared + "} from '@opencrane/people/departure';",
    ],
  };
  const original = departureDeclarations(previous, cleanup);
  return sameDeclarations(original, [cleanup, suspension, dispatcher]);
}

/** Keep this transfer limited to the original three company choice reads. */
const oldOptIn = 'libs/models/src/company-opt-in.ts';
const mainOptIn = 'libs/models/main/src/company-opt-in.ts';
const optInFold = 'libs/models/main/src/company-opt-in-fold.ts';
const optInManifest = 'libs/models/main/package.json';
const optInCommand = 'libs/tools/accounts/src/company/company-opt-in.ts';
/** Keep each import path, alias and type binding explicit in the account split. */
const optInFoldImports = `import { sha256HexOfJson as digest } from '@opencrane/events-digest';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { z } from 'zod';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { companyOptInSetDataSchema } from '@opencrane/events-connections/profiles';
import type { EventEnvelope } from '@opencrane/events-envelope/types';`;
const optInId = "import { recordIdSchema as id } from '@opencrane/events-fields/ids';";
const optInLink = "import { type Choice, subjectFor, validIdentity } from '@opencrane/models/company-opt-in';";
const optInCommandImports = `import { serverEvent } from '@opencrane/event-store/server-event';
import { sha256HexOfJson as digest } from '@opencrane/events-digest';
${optInId}
import type { Binding } from '@opencrane/authz/client';
import { authorityFence } from '@opencrane/authz/checks/authority';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { companyOptInSetDataSchema } from '@opencrane/events-connections/profiles';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { envelope } from '@opencrane/event-store/model-event';
import { history } from '@opencrane/event-store/event-history';
import { activeMember, MemberAccessRefused } from '@opencrane/people/member-authority';
import { toolPolicyFromRows } from '@opencrane/tools-review/choices';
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
import { readActiveMember } from '@opencrane/people/member-authority';
import { readModelAccessCandidates } from '@opencrane/projections/model-access';
import { modelAccessCandidatesQuerySchema, modelAccessCandidatesResponseSchema }
  from '@opencrane/protocol-models-access';
import type { GroupOptions } from '@opencrane/people/group-options';`,
  link: `import { parameters, registered, progress, loadToolAccess }
  from '@opencrane/tools-catalogue/access-reads';`,
  readerImports: `import { recordIdSchema } from '@opencrane/events-fields/ids';
import { z } from 'zod';
import { grantStream, memberAuthorisation } from '@opencrane/authz/members';
import { grantGivenDataSchema, grantRevokedDataSchema } from '@opencrane/events-grants';
import { readEventAt } from '@opencrane/event-store/read-event-at';
import { inventoryIndexState } from '@opencrane/projections/inventory-inputs';
import { readToolGrantReferences } from '@opencrane/projections/model-access';
import { modelAccessGrantSchema } from '@opencrane/protocol-models-access';
import type { GroupOptions } from '@opencrane/people/group-options';`,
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
import { readActiveMember } from '@opencrane/people/member-authority';
import type { GroupOptions } from '@opencrane/people/group-options';`,
  link: "import { parameters, loadFacts } from '@opencrane/tools-catalogue/integration-facts';",
  readerImports: `import { recordIdSchema } from '@opencrane/events-fields/ids';
import { z } from 'zod';
import { readToolPolicy } from '@opencrane/tools-review/choices';
import { isToolPolicyAvailable, isToolReviewCurrent } from '@opencrane/projections/tool-policy';
import { readPublication } from '@opencrane/projections/publication-status';
import { integrationFactsSchema, type ToolPolicy } from '@opencrane/protocol/integrations';
import type { GroupOptions } from '@opencrane/people/group-options';
import { loadToolAccess } from './policy/access-reads.ts';`,
  publish: 'export { parameters, loadFacts };',
};
const catalogueSplits = new Map([[accessReader, accessSplit], [factsReader, factsSplit]]);

const settingsImport =
  "import { settingsAvailability } from '@opencrane/protocol-tools-register/availability';";
const settingsImports = factsSplit.readerImports.replace('import { integrationFactsSchema',
  settingsImport + '\nimport { integrationFactsSchema');
const policyCheck = '  const current = isToolReviewCurrent(policy) && isToolPolicyAvailable(acknowledged);';
const availabilityCall = '  const availability = settingsAvailability(current, policy.sequence);';
const inlineAvailability = `    availability: { status: 'unavailable', reason: 'requester_assistant_required',
      policy: current ? 'current' : 'unavailable', sequence: policy.sequence,`;

/** Apply the later reply change to the original source, leaving the registration read intact. */
function expectedSettingsReply(original)
{
  if (!original.includes(policyCheck) || !original.includes(inlineAvailability))
    return;
  const checked = original.replace(policyCheck, policyCheck + '\n' + availabilityCall);
  return checked.replace(inlineAvailability, '    availability: { ...availability,');
}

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
  const route = { content: handler, names: split.routeNames, wiring: [split.link] };
  const reader = { content: operations, names: split.readerNames, wiring: [split.publish] };
  if (_hasExactImports(operations, split.readerImports))
    return sameDeclarations(original, [route, reader]);
  if (file !== factsReader || !_hasExactImports(operations, settingsImports))
    return false;
  const expected = expectedSettingsReply(original);
  if (!expected)
    return false;
  reader.wiring.push(settingsImport);
  return sameDeclarations(expected, [route, reader]);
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
const imageEventImports = [
  "import { getEventDefinition } from '@opencrane/events/event-lookup';",
  "import { hostedImageCheckRequestedSchema } from '@opencrane/events-tools-images';",
  "import type { EventEnvelope } from '@opencrane/events-envelope/types';",
].join('\n');
const imageImports = [
  "import { isDeepStrictEqual } from 'node:util';",
  imageEventImports,
  eventStoreType,
  scannerImport,
  "import { readHostedImageScanAttempt } from '../index.ts';",
  "import { readEvents, type EventSource, type Query } from '@opencrane/projections';",
  "import { z } from 'zod';",
].join('\n');

// The catalogue reader moved before the three Events imports were separated.
const firstImageEvents = [
  'import { getEventDefinition, hostedImageCheckRequestedSchema,',
  "  type EventEnvelope } from '@opencrane/events';",
].join('\n');
const firstImageImports = imageImports.replace(imageEventImports, firstImageEvents);

/** Check the earlier Scan type move before transferring the single hosted image read. */
export function movedImageCheck(previous, old, file, content, revision)
{
  if (file !== imageHandler || old.count !== 1 || previous !== 'apps/ops/src/hosted-image-check.ts')
    return false;
  if (readAtBase(handlerTypes) !== undefined)
    return false;
  const expected = revision ? firstImageImports : imageImports;
  if (!_hasExactImports(content, expected) || !hasStatement(handlerIndex, scannerExport, revision))
    return false;
  const type = contentAtMove(handlerTypes, revision);
  if (!type)
    return false;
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
