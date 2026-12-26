import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { commitBase } from './test/support/git-repository.mjs';
import {
  assistantRoute, assistantReads, assistantHandler, turnDetails, operations,
  formerOptions, movedReads, movedHandler, incompleteSplits,
} from './test/support/assistant-readers.mjs';
import { removalTransfer, welcomeTransfer } from './test/support/command-handlers.mjs';
import {
  oldDelivery, modelsDelivery, toolsDelivery, configurationTypes, configurationImport,
  gatewayManifest, gatewayPackage, configuration, acknowledgement,
  documentedAcknowledgement, acknowledgementImport, changedDeliveryContracts,
} from './test/support/gateway-acknowledgement.mjs';
import { accessExample, grantExample } from './test/support/permission-handlers.mjs';

const checker = fileURLToPath(new URL('./check-whole-stream-reads.mjs', import.meta.url));
const sourceFile = 'apps/server/src/example.ts';
const rebuild = {
  'libs/projections/src/runner.ts': { count: 0, reason: 'Rebuild projections.' },
  'apps/ops/src/replay.ts': { count: 0, reason: 'Replay the event log.' },
  'libs/authz/src/rebuild.ts': { count: 0, reason: 'Rebuild access relations.' },
};
let repository;

function writeFile(file, content) {
  const target = join(repository, file);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, content);
}

function writeBaseline(known = {}, exceptions = rebuild) {
  writeFile('scripts/whole-stream-reads.json', JSON.stringify({ known, rebuild: exceptions }));
}

function createRepository() {
  repository = mkdtempSync(join(tmpdir(), 'whole-stream-reads-'));
  execFileSync('git', ['init', '--quiet'], { cwd: repository });
  writeBaseline();
}

function removeRepository() {
  rmSync(repository, { recursive: true, force: true });
}

function runCheck(base = '') {
  const env = { ...process.env, BASE_SHA: base };
  return spawnSync(process.execPath, [checker], { cwd: repository, encoding: 'utf8', env });
}

beforeEach(createRepository);
afterEach(removeRepository);

function refusesNewRead() {
  writeFile(sourceFile, "// Read a member.\nstore.readStream('member-x');\n");
  const result = runCheck();
  expect(result.status).toBe(1);
  expect(result.stderr).toContain(`${sourceFile}:2`);
}

test('refuses a whole-stream read in a new product file with its file and line', refusesNewRead);

const flaggedCalls = [
  "store.readStream('x')",
  "store.readStream(\n'x',\n1,\nend\n)",
  "store.readStream('x', undefined)",
  "store?.readStream?.('x', 1)",
  'readEvents(source, 1, end)',
  'history(store, stream)',
];

function countsFlaggedCall(call) {
  writeFile(sourceFile, `${call};\n`);
  writeBaseline({ [sourceFile]: 1 });
  const result = runCheck();
  expect(result.status, result.stderr).toBe(0);
  expect(result.stdout).toContain('known: 1');
  expect(result.stdout).toContain('rebuild: 0');
}

test.each(flaggedCalls)('counts the specified call: %s', countsFlaggedCall);

function ignoresOtherSyntax() {
  const content = [
    "store.readStream('x', 2); store.readStream('x', start);",
    "store.readStream(); readStream('x'); readEvents(source, 2);",
    "object.history(); object.readEvents(source, 1);",
    'function history() {}',
    'interface Store { readStream(name: string): void }',
    'class Store { readStream(name: string) {} }',
    "// history(); store.readStream('x');",
    'const text = "history();";',
  ];
  writeFile(sourceFile, content.join('\n'));
  writeFile('apps/server/src/example.test.ts', 'history();');
  writeFile('apps/web/src/example.spec.ts', 'history();');
  writeFile('apps/web/state/example.spec.ts', 'history();');
  writeFile('libs/example/test/example.ts', 'history();');
  const result = runCheck();
  expect(result.status, result.stderr).toBe(0);
}

test('ignores bounded reads, declarations, comments, strings, tests and other roots',
  ignoresOtherSyntax);

function checksAllRoots() {
  writeFile('apps/ops/src/example.ts', 'history();');
  writeFile('apps/web/src/example.ts', 'history();');
  writeFile('apps/web/state/example.ts', 'history();');
  writeFile('apps/computer/src/example.ts', 'history();');
  writeFile('apps/decisions/src/example.ts', 'history();');
  writeFile('libs/example/src/nested/example.ts', 'history();');
  const result = runCheck();
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('apps/ops/src/example.ts:1');
  expect(result.stderr).toContain('apps/web/src/example.ts:1');
  expect(result.stderr).toContain('apps/web/state/example.ts:1');
  expect(result.stderr).toContain('apps/computer/src/example.ts:1');
  expect(result.stderr).toContain('apps/decisions/src/example.ts:1');
  expect(result.stderr).toContain('libs/example/src/nested/example.ts:1');
}

test('scans every app and library source folder', checksAllRoots);

function refusesChangedCount(actual) {
  writeFile(sourceFile, 'history();\n'.repeat(actual));
  writeBaseline({ [sourceFile]: 1 });
  const result = runCheck();
  expect(result.status).toBe(1);
  expect(result.stderr).toContain(sourceFile);
  expect(result.stderr).toContain(`recorded 1, found ${actual}`);
}

test.each([0, 2])('refuses a stale baseline when the source contains %s reads', refusesChangedCount);

function refusesBaselineGrowth(initialCount) {
  writeFile(sourceFile, 'history();\n'.repeat(initialCount));
  if (initialCount > 0) writeBaseline({ [sourceFile]: initialCount });
  const base = commitBase(repository);
  writeFile(sourceFile, 'history();\nhistory();\n');
  writeBaseline({ [sourceFile]: 2 });
  const result = runCheck(base);
  expect(result.status).toBe(1);
  expect(result.stderr).toContain(sourceFile);
  if (initialCount === 0) expect(result.stderr).toContain('new baseline entry');
  else expect(result.stderr).toContain('rose from 1 to 2');
}

test.each([0, 1])('refuses baseline growth from %s against the base', refusesBaselineGrowth);

function allowsBaselineReduction() {
  writeFile(sourceFile, 'history();');
  writeBaseline({ [sourceFile]: 1 });
  const base = commitBase(repository);
  rmSync(join(repository, sourceFile));
  writeBaseline();
  const result = runCheck(base);
  expect(result.status, result.stderr).toBe(0);
}

test('allows removing a read and its record together', allowsBaselineReduction);

function countsRebuildReads() {
  writeFile('apps/ops/src/replay.ts', 'readEvents(source, 1, end);');
  const exceptions = structuredClone(rebuild);
  exceptions['apps/ops/src/replay.ts'].count = 1;
  writeBaseline({}, exceptions);
  const result = runCheck();
  expect(result.status, result.stderr).toBe(0);
  expect(result.stdout).toContain('known: 0; rebuild: 1');
}

test('counts rebuild reads separately', countsRebuildReads);

const invalidBaselines = [
  { known: { [sourceFile]: -1 }, rebuild },
  { known: { [sourceFile]: '1' }, rebuild },
  { known: { [sourceFile]: 0 }, rebuild },
  { known: {}, rebuild: {} },
  { known: {}, rebuild: { ...rebuild, [sourceFile]: { count: 1, reason: 'Extra' } } },
  { known: { 'apps/ops/src/replay.ts': 1 }, rebuild },
  { known: {}, rebuild: { ...rebuild, 'apps/ops/src/replay.ts': { count: 0, reason: '' } } },
];

function refusesInvalidBaseline(baseline) {
  writeFile('scripts/whole-stream-reads.json', JSON.stringify(baseline));
  const result = runCheck();
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('Invalid whole-stream baseline');
}

test.each(invalidBaselines)('refuses an invalid baseline: %j', refusesInvalidBaseline);

const destination = 'libs/conversations/src/example.ts';
const original = "history(store, 'conversation');\n";

/** Start with a real tracked source file so a count cannot travel without the code. */
function recordedFile() {
  writeFile(sourceFile, original);
  writeBaseline({ [sourceFile]: 1 });
  return commitBase(repository);
}

function allowsExactMove() {
  const base = recordedFile();
  rmSync(join(repository, sourceFile));
  writeFile(destination, original);
  writeBaseline({ [destination]: 1 });
  const result = runCheck(base);
  expect(result.status, result.stderr).toBe(0);
}

test('carries the existing count with an unchanged file at a new path', allowsExactMove);

function rejectsTransfer(replacement) {
  const base = recordedFile();
  rmSync(join(repository, sourceFile));
  writeFile(destination, replacement);
  writeBaseline({ [destination]: 1 });
  const result = runCheck(base);
  expect(result.status).toBe(1);
  expect(result.stderr).toContain(destination);
}

test.each([original + '// edited', 'store.readStream(stream);'])(
  'refuses to move the count to changed source %s', rejectsTransfer);

function rejectsCopy(retainOriginal) {
  const base = recordedFile();
  const second = 'apps/budget/src/second.ts';
  const other = retainOriginal ? sourceFile : second;
  if (!retainOriginal) rmSync(join(repository, sourceFile));
  writeFile(other, original);
  writeFile(destination, original);
  writeBaseline({ [other]: 1, [destination]: 1 });
  const result = runCheck(base);
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('new baseline entry');
}

test.each([true, false])('one allowance cannot justify two copies (keep old %s)', rejectsCopy);

function detectsRenamedReaders() {
  writeFile('libs/models/src/event-history.ts',
    'export function load(store, subject) { return store.readStream(subject, 1); }');
  writeFile('libs/models/src/index.ts', "export { load as full } from './event-history.ts';");
  writeFile(sourceFile, [
    "import { full as records } from '../../../libs/models/src/index.ts';",
    "import * as model from '../../../libs/models/src/index.ts';",
    "import { history as renamed } from '@opencrane/models';",
    'const alias = records;',
    'records(store, subject);',
    'model.full(store, subject);',
    'renamed(store, subject);',
    'alias(store, subject);',
  ].join('\n'));
  writeBaseline({ 'libs/models/src/event-history.ts': 1 });
  const result = runCheck();
  expect(result.status).toBe(1);
  for (const line of [5, 6, 7, 8]) expect(result.stderr).toContain(`${sourceFile}:${line}`);
}

test('follows the shared reader through declaration, export, import and local aliases',
  detectsRenamedReaders);

const originalImport = "import { history, type Store } from './reader.ts';";
const splitImports = [
  "import { history } from '@opencrane/event-store';",
  "import type { Store } from './contract.ts';",
].join('\n');
const reader = "function rows(store: Store) { return history(store, 'conversation'); }";
const explanation = '/** Load the events before checking access. */';

function moveWithImports(content) {
  writeFile(sourceFile, `${originalImport}\n${reader}\n`);
  writeBaseline({ [sourceFile]: 1 });
  const base = commitBase(repository);
  rmSync(join(repository, sourceFile));
  writeFile(destination, content);
  writeBaseline({ [destination]: 1 });
  return runCheck(base);
}

function allowsImportAndDocChanges() {
  const result = moveWithImports(`${splitImports}\n${explanation}\n${reader}\n`);
  expect(result.status, result.stderr).toBe(0);
}

test('permits split imports, new paths and an added JSDoc summary on a move',
  allowsImportAndDocChanges);

function rejectsImplementationChange(content) {
  const result = moveWithImports(content);
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('new baseline entry');
}

const changedMoves = [
  `${splitImports}\n${reader}\nexport const additional = 1;\n`,
  `${splitImports}\n${reader.replace('return history', 'return await history')}\n`,
  `${splitImports}\n${reader.replace('conversation', 'member')}\n`,
  `${splitImports.replace('type { Store }', '{ Store }')}\n${reader}\n`,
  `${splitImports.replace('{ Store }', '{ Other as Store }')}\n${reader}\n`,
  `${splitImports}\n${explanation}\n${reader.replace('rows', 'genericRows')}\n`,
];

test.each(changedMoves)('refuses changes beyond import paths, splits and JSDoc: %s',
  rejectsImplementationChange);

const states = "export const states = ['member.joined', 'member.removed'];";
const statesImport = "import { states } from '@opencrane/authz';";

function moveAfterListExtraction(list, read = original) {
  writeFile(sourceFile, states + '\n\n' + original);
  writeBaseline({ [sourceFile]: 1 });
  const base = commitBase(repository);
  rmSync(join(repository, sourceFile));
  writeFile('libs/authz/src/list.ts', list);
  writeFile('libs/authz/src/index.ts', "export { states } from './list.ts';");
  writeFile(destination, statesImport + '\n' + read);
  writeBaseline({ [destination]: 1 });
  return runCheck(base);
}

function permitsSeparateListMove() {
  const result = moveAfterListExtraction(states);
  expect(result.status, result.stderr).toBe(0);
}
test('accepts the same exported string list through its new import', permitsSeparateListMove);

function refusesDifferentList(list) {
  const result = moveAfterListExtraction(list);
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('new baseline entry');
}
test.each([
  "export const states = ['member.joined'];",
  "export const wrongName = ['member.joined', 'member.removed'];",
  states + '\nstates.pop();',
])('refuses a changed or missing list declaration %s', refusesDifferentList);

function refusesChangedReadWithList() {
  const result = moveAfterListExtraction(states, "history(store, 'member');\n");
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('new baseline entry');
}
test('a verbatim list move cannot carry a changed read', refusesChangedReadWithList);

/** Check both package layouts even before each new workspace gets its manifest. */
function scansNestedSources() {
  const main = 'libs/conversations/main/src/turns/admission.ts';
  const personal = 'libs/agents/personal/onboarding/src/welcome.ts';
  const shared = 'libs/agents/shared/src/commands.ts';
  const delivery = 'libs/files/delivery/src/list.ts';
  const readers = [main, personal, shared, delivery];
  for (const file of readers) writeFile(file, original);
  writeFile('libs/files/delivery/test/src/fixture.ts', original);
  writeFile('libs/agents/shared/src/example.spec.ts', original);
  writeFile('libs/agents/personal/onboarding/src/example.test.ts', original);
  const result = runCheck();
  expect(result.status).toBe(1);
  for (const file of readers) expect(result.stderr).toContain(file);
  expect(result.stderr).not.toContain('fixture.ts');
  expect(result.stderr).not.toContain('example.');
}

test('counts main and nested library reads while excluding their tests', scansNestedSources);

/** Follow a renamed reader across both layouts and a package with its own public name. */
function detectsWorkspaceReaders() {
  const reader = 'libs/event-store/main/src/event-history.ts';
  writeFile(reader, 'export function load(store) { return store.readStream(subject); }');
  writeFile('libs/event-store/main/src/index.ts', "export { load } from './event-history.ts';");
  writeFile('libs/agents/shared/src/index.ts',
    "export { load as shared } from '@opencrane/event-store';");
  writeFile('libs/agents/personal/onboarding/src/index.ts',
    "export { shared as welcome } from '@opencrane/agents-shared';");
  writeFile('libs/agents/main/src/index.ts',
    "export { welcome as start } from '@opencrane/agents-personal-onboarding';");
  writeFile('libs/legacy/src/index.ts', "export { start } from '@opencrane/agents';");
  const manifest = {
    name: '@opencrane/admission',
    exports: { '.': './src/access.ts', './history': './src/public.ts' },
  };
  writeFile('libs/people/grants/package.json', JSON.stringify(manifest));
  writeFile('libs/people/grants/src/access.ts', "export { start as all } from '@opencrane/legacy';");
  writeFile('libs/people/grants/src/public.ts', "export { all as rows } from './access.ts';");
  writeFile(sourceFile, [
    "import * as personal from '@opencrane/agents-personal-onboarding';",
    "import { all as entries } from '@opencrane/admission';",
    "import { rows } from '@opencrane/admission/history';",
    'personal.welcome(store);',
    'entries(store);',
    'rows(store);',
  ].join('\n'));
  writeBaseline({ [reader]: 1 });
  const result = runCheck();
  expect(result.status).toBe(1);
  for (const line of [4, 5, 6]) expect(result.stderr).toContain(`${sourceFile}:${line}`);
}

test('resolves workspace names and aliases across legacy, main and subdomain packages',
  detectsWorkspaceReaders);

/** Move a recorded operation between two real product roots without increasing its count. */
function movesKnownIntoSubdomain() {
  const base = recordedFile();
  const nested = 'libs/agents/personal/onboarding/src/answers.ts';
  rmSync(join(repository, sourceFile));
  writeFile(nested, original);
  writeBaseline({ [nested]: 1 });
  const result = runCheck(base);
  expect(result.status, result.stderr).toBe(0);
  expect(result.stdout).toContain('known: 1; rebuild: 0');
}

test('keeps an existing known count at a nested package path', movesKnownIntoSubdomain);

const runner = 'libs/projections/src/runner.ts';
const access = 'libs/authz/src/rebuild.ts';
const mainRunner = 'libs/projections/main/src/runner.ts';
const mainAccess = 'libs/authz/main/src/rebuild.ts';

/** Set up the real two library roles without changing the operator replay role. */
function recordedRebuilds() {
  const entries = structuredClone(rebuild);
  for (const file of [runner, access]) {
    entries[file].count = 1;
    writeFile(file, original);
  }
  writeBaseline({}, entries);
  return entries;
}

/** A rebuild may change its package root once without changing its operation. */
function moveRebuild(entries, previous, next, source = original) {
  rmSync(join(repository, previous));
  writeFile(next, source);
  entries[next] = entries[previous];
  delete entries[previous];
}

function permitsRebuildMove(moveBoth) {
  const entries = recordedRebuilds();
  const base = commitBase(repository);
  moveRebuild(entries, runner, mainRunner);
  if (moveBoth) moveRebuild(entries, access, mainAccess);
  writeBaseline({}, entries);
  const result = runCheck(base);
  expect(result.status, result.stderr).toBe(0);
  expect(result.stdout).toContain('known: 0; rebuild: 2');
}

test.each([false, true])('accepts unchanged library rebuilds during rollout (both %s)',
  permitsRebuildMove);

function refusesInvalidRebuildMove(change) {
  const entries = recordedRebuilds();
  if (change === 'existing destination') writeFile(mainRunner, 'export const previous = true;');
  const base = commitBase(repository);
  moveRebuild(entries, runner, mainRunner);
  if (change === 'retained original') writeFile(runner, original);
  if (change === 'edited operation') writeFile(mainRunner, "history(store, 'other');\n");
  if (change === 'larger count') {
    writeFile(mainRunner, original + original);
    entries[mainRunner].count = 2;
  }
  writeBaseline({}, entries);
  const result = runCheck(base);
  expect(result.status).toBe(1);
  expect(result.stderr).toContain(mainRunner);
}

test.each(['retained original', 'existing destination', 'edited operation', 'larger count'])(
  'refuses an invalid rebuild move with %s', refusesInvalidRebuildMove);

function refusesRebuildTransfer() {
  const entries = recordedRebuilds();
  const base = commitBase(repository);
  moveRebuild(entries, runner, mainRunner);
  writeFile(runner, original);
  writeBaseline({ [runner]: 1 }, entries);
  const result = runCheck(base);
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('Invalid whole-stream baseline');
}

test('never turns the former rebuild path into a second known allowance', refusesRebuildTransfer);

function refusesOtherRebuildPath() {
  const entries = recordedRebuilds();
  const base = commitBase(repository);
  moveRebuild(entries, access, 'libs/authz/groups/src/rebuild.ts');
  writeBaseline({}, entries);
  const result = runCheck(base);
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('Invalid whole-stream baseline');
}

test('never lends a rebuild allowance to another package', refusesOtherRebuildPath);

function refusesRebuildMoveBack() {
  const entries = recordedRebuilds();
  moveRebuild(entries, runner, mainRunner);
  writeBaseline({}, entries);
  const base = commitBase(repository);
  moveRebuild(entries, mainRunner, runner);
  writeBaseline({}, entries);
  const result = runCheck(base);
  expect(result.status).toBe(1);
  expect(result.stderr).toContain(runner);
}

test('prevents returning an allowance to its former path', refusesRebuildMoveBack);

const actor = 'libs/models/src/actor.ts';
const migration = 'libs/models/src/budget-migration.ts';
const movedActor = 'libs/models/main/src/actor.ts';
const movedMigration = 'libs/models/main/src/budget-migration.ts';
const eventStore = 'libs/event-store/main/src/';
function moveDelivery(destination) {
  const reads = original.repeat(2);
  writeFile(oldDelivery, [configuration, acknowledgement, reads].join('\n'));
  writeBaseline({ [oldDelivery]: 2 });
  const base = commitBase(repository);
  rmSync(join(repository, oldDelivery));
  const types = [configurationImport, configuration, documentedAcknowledgement];
  writeFile(configurationTypes, types.join('\n'));
  writeFile(gatewayManifest, JSON.stringify(gatewayPackage));
  writeFile(destination, [acknowledgementImport, configuration, reads].join('\n'));
  writeBaseline({ [destination]: 2 });
  return base;
}

function acceptsMovedDelivery(destination) {
  const result = runCheck(moveDelivery(destination));
  expect(result.status, result.stderr).toBe(0);
  expect(result.stdout).toContain('known: 2; rebuild: 0');
}
test.each([modelsDelivery, toolsDelivery])(
  'keeps both delivery reads when only the acknowledgement type moves to Events at %s',
  acceptsMovedDelivery);

function rejectsEditedDelivery(file, previous, next) {
  const base = moveDelivery(toolsDelivery);
  const source = readFileSync(join(repository, file), 'utf8');
  writeFile(file, source.replace(previous, next));
  const result = runCheck(base);
  expect(result.status).toBe(1);
  expect(result.stderr).toContain(toolsDelivery + ': new baseline entry');
}
test.each(changedDeliveryContracts)('refuses an altered delivery transfer in %s at %s', rejectsEditedDelivery);

const builderImports = [
  "import { randomUUID } from 'node:crypto';",
  "import { parseEventByType, type EventEnvelope } from '@opencrane/events';",
].join('\n');
const movedBuilderImports = [
  "import { randomUUID } from 'node:crypto';",
  "import { parseEventByType } from '@opencrane/events/parse';",
  "import type { EventEnvelope } from '@opencrane/events-envelope/types';",
].join('\n');
const builder = [
  '/** Build the event. */',
  'export function envelope(data): EventEnvelope {',
  '  return parseEventByType({ id: randomUUID(), data });',
  '}',
].join('\n');
const oldHistory = "import { history } from './event-history.ts';";
const newHistory = "import { history } from '@opencrane/event-store/event-history';";
const newEnvelope = "import { envelope } from '@opencrane/event-store/model-event';";
const oldActor = [
  oldHistory,
  "import { envelope, migrateBudgetDefault } from './budget-migration.ts';",
  "export { BudgetRefused } from './budget-refusal.ts';",
  "export { envelope, migrateBudgetDefault } from './budget-migration.ts';",
  "export { history } from './event-history.ts';",
].join('\n');
const newActor = [
  newHistory,
  "import { migrateBudgetDefault } from './budget-migration.ts';",
  newEnvelope,
  "export { BudgetRefused } from './budgets/budget-refusal.ts';",
  "export { migrateBudgetDefault } from './budget-migration.ts';",
].join('\n');
const migrate = [
  'export function migrateBudgetDefault(store) {',
  "  return envelope(history(store, 'budget'));",
  '}',
].join('\n');

const storePaths = {
  exports: {
    './event-history': './src/event-history.ts',
    './model-event': './src/model-event.ts',
  },
};

/** Give the moved imports real declarations so a same-named substitute cannot pass. */
function writeEventStore() {
  writeFile('libs/event-store/main/package.json', JSON.stringify(storePaths));
  writeFile(eventStore + 'event-history.ts', 'export function history() { return []; }');
  writeFile(eventStore + 'model-event.ts', movedBuilderImports + '\n\n' + builder + '\n');
}

/** Reproduce the two earlier declaration changes before moving the Models package. */
function moveModels(count = 9, nextActor = movedActor) {
  const reads = '\n\n' + original.repeat(count);
  writeFile(actor, oldActor + reads);
  writeFile(migration, [builderImports, oldHistory, '', builder, '', migrate].join('\n'));
  writeBaseline({ [actor]: count, [migration]: 1 });
  const base = commitBase(repository);
  rmSync(join(repository, actor));
  rmSync(join(repository, migration));
  writeEventStore();
  writeFile(nextActor, newActor + reads);
  writeFile(movedMigration, [newEnvelope, newHistory, '', migrate].join('\n'));
  writeBaseline({ [nextActor]: count, [movedMigration]: 1 });
  return base;
}

function acceptsModelsMove() {
  const result = runCheck(moveModels());
  expect(result.status, result.stderr).toBe(0);
  expect(result.stdout).toContain('known: 10; rebuild: 0');
}
test('verifies both original Models readers after the Event Store extraction', acceptsModelsMove);

/** Separate the helper before moving the reader. A later edit must not conceal a bad move. */
function recordedBuilder(change)
{
  const first = 'libs/event-store/src/model-event.ts';
  const moved = eventStore + 'model-event.ts';
  const base = moveModels();
  const earlier = [builderImports, '', builder, ''].join('\n');
  const firstEnvelope = "import { envelope } from '@opencrane/event-store';";
  const remainder = [firstEnvelope, oldHistory, '', migrate].join('\n');
  const current = readFileSync(join(repository, moved), 'utf8');
  const reader = readFileSync(join(repository, movedMigration), 'utf8');
  rmSync(join(repository, moved));
  rmSync(join(repository, movedMigration));
  writeFile(first, change === 'extraction' ? earlier.replace('randomUUID()', '1') : earlier);
  writeFile(migration, change === 'reader' ? remainder.replace("'budget'", "'member'") : remainder);
  writeBaseline({ [movedActor]: 9, [migration]: 1 });
  commitBase(repository);
  rmSync(join(repository, first));
  rmSync(join(repository, migration));
  writeFile(moved, change === 'move' ? earlier.replace('randomUUID()', '1') : earlier);
  writeFile(movedMigration, reader);
  writeBaseline({ [movedActor]: 9, [movedMigration]: 1 });
  commitBase(repository);
  writeFile(moved, current.replace('Build the event.', 'Check the writer before saving.'));
  if (change === 'copy')
    writeFile(first, earlier);
  if (change === 'latest read')
    writeFile(movedMigration, reader.replace("'budget'", "'member'"));
  return runCheck(base);
}

function permitsLaterBuilderEdit()
{
  const result = recordedBuilder();
  expect(result.status, result.stderr).toBe(0);
  expect(result.stdout).toContain('known: 10; rebuild: 0');
}

function refusesChangedExtraction(change)
{
  const result = recordedBuilder(change);
  expect(result.status).toBe(1);
  expect(result.stderr).toContain(movedMigration + ': new baseline entry');
}

test('uses the committed builder extraction before a separate edit', permitsLaterBuilderEdit);
const badTransfers = ['extraction', 'reader', 'move', 'copy', 'latest read'];
test.each(badTransfers)('refuses a builder transfer with a changed %s', refusesChangedExtraction);

const budgetActor = 'libs/models/main/src/budgets/actor.ts';

function groupActor() {
  const base = moveModels(9, budgetActor);
  const content = readFileSync(join(repository, budgetActor), 'utf8');
  const refusal = content.replaceAll('./budgets/budget-refusal.ts', './budget-refusal.ts');
  const grouped = refusal.replaceAll('./budget-migration.ts', '../budget-migration.ts');
  writeFile(budgetActor, grouped);
  return base;
}

function acceptsActorGrouping() {
  const base = groupActor();
  const result = runCheck(base);
  expect(result.status, result.stderr).toBe(0);
  expect(result.stdout).toContain('known: 10; rebuild: 0');
}
test('keeps the original nine reads with the actor in budgets', acceptsActorGrouping);

const budgetMigration = 'libs/models/main/src/budgets/budget-migration.ts';

/** Keep the original reader and the actor's public export together. */
function groupMigration() {
  const base = groupActor();
  const source = readFileSync(join(repository, movedMigration), 'utf8');
  rmSync(join(repository, movedMigration));
  writeFile(budgetMigration, source);
  const content = readFileSync(join(repository, budgetActor), 'utf8');
  writeFile(budgetActor, content.replaceAll('../budget-migration.ts', './budget-migration.ts'));
  writeBaseline({ [budgetActor]: 9, [budgetMigration]: 1 });
  return base;
}

function acceptsBudgetGrouping() {
  const result = runCheck(groupMigration());
  expect(result.status, result.stderr).toBe(0);
  expect(result.stdout).toContain('known: 10; rebuild: 0');
}
test('keeps the single default payer read beside the nine actor reads', acceptsBudgetGrouping);

const payerMigration = 'libs/budgets/ceilings/src/budget-migration.ts';
const payerModule = '@opencrane/budgets-ceilings/migration';

/** Move the only payer reader to its declared package and remove the actor's forwarding export. */
function movePayerReader()
{
  const base = groupMigration();
  const reader = readFileSync(join(repository, budgetMigration), 'utf8');
  rmSync(join(repository, budgetMigration));
  writeFile(payerMigration, reader);
  const manifest = {
    name: '@opencrane/budgets-ceilings',
    exports: { './migration': './src/budget-migration.ts' },
  };
  writeFile('libs/budgets/ceilings/package.json', JSON.stringify(manifest));
  const actor = readFileSync(join(repository, budgetActor), 'utf8');
  const forwarding = "\nexport { migrateBudgetDefault } from './budget-migration.ts';";
  const direct = actor.replace(forwarding, '');
  writeFile(budgetActor, direct.replace('./budget-migration.ts', payerModule));
  writeBaseline({ [budgetActor]: 9, [payerMigration]: 1 });
  return base;
}

/** Accept the direct dependency only if all original reads still belong to the same callers. */
function acceptsDirectPayer()
{
  const result = runCheck(movePayerReader());
  expect(result.status, result.stderr).toBe(0);
  expect(result.stdout).toContain('known: 10; rebuild: 0');
}
test('recognises a single direct default payer import in the budget actor', acceptsDirectPayer);

/** Reject a second reader or an import that points at a different destination. */
function rejectsFalsePayerMove(issue)
{
  const base = movePayerReader();
  const actor = readFileSync(join(repository, budgetActor), 'utf8');
  const reader = readFileSync(join(repository, payerMigration), 'utf8');
  if (issue === 'duplicate')
    writeFile(budgetMigration, reader);
  if (issue === 'changed read')
    writeFile(payerMigration, reader.replace("'budget'", "'member'"));
  if (issue === 'private import')
    writeFile(budgetActor, actor.replace(payerModule, './budget-migration.ts'));
  if (issue === 'wrong export')
  {
    const manifest = {
      name: '@opencrane/budgets-ceilings',
      exports: { './migration': './src/other.ts' },
    };
    writeFile('libs/budgets/ceilings/package.json', JSON.stringify(manifest));
    writeFile('libs/budgets/ceilings/src/other.ts', 'export function migrateBudgetDefault() {}');
  }
  const result = runCheck(base);
  expect(result.status).toBe(1);
  const path = issue === 'changed read' ? payerMigration : budgetActor;
  expect(result.stderr).toContain(path + ': new baseline entry');
}
const invalidPayerMoves = ['duplicate', 'changed read', 'private import', 'wrong export'];
test.each(invalidPayerMoves)('refuses a false default payer move with %s', rejectsFalsePayerMove);

function rejectsSecondDefaultReader() {
  const base = groupMigration();
  writeFile(movedMigration, readFileSync(join(repository, budgetMigration), 'utf8'));
  const result = runCheck(base);
  expect(result.status).toBe(1);
  expect(result.stderr).toContain(budgetMigration + ': new baseline entry');
}
test('refuses to move the default payer allowance when both files remain', rejectsSecondDefaultReader);

function rejectsChangedBudgetGrouping(file, previous, next) {
  const base = groupMigration();
  const source = readFileSync(join(repository, file), 'utf8');
  writeFile(file, source.replace(previous, next));
  const result = runCheck(base);
  expect(result.status).toBe(1);
  expect(result.stderr).toContain(file + ': new baseline entry');
}
test.each([
  [budgetMigration, "'budget'", "'member'"],
  [budgetMigration, newEnvelope, "import { envelope } from './other.ts';"],
  [budgetActor, "export { migrateBudgetDefault } from './budget-migration.ts'",
    "export { migrateBudgetDefault } from '../budget-migration.ts'"],
])('refuses a changed default payer move in %s at %s', rejectsChangedBudgetGrouping);

function rejectsChangedBudgetActor(from, to) {
  const base = groupActor();
  const content = readFileSync(join(repository, budgetActor), 'utf8');
  writeFile(budgetActor, content.replace(from, to));
  const result = runCheck(base);
  expect(result.status).toBe(1);
  expect(result.stderr).toContain(budgetActor + ': new baseline entry');
}
test.each([
  ["'conversation'", "'member'"],
  ["export { migrateBudgetDefault } from '../budget-migration.ts'",
    "export { migrateBudgetDefault } from './other.ts'"],
  [newHistory, "import { history } from './other.ts';"],
])('refuses a changed budget actor after replacing %s', rejectsChangedBudgetActor);

const modelsChanges = [
  [movedActor, "'conversation'", "'member'"],
  [movedActor, 'import { migrateBudgetDefault }', 'import type { migrateBudgetDefault }'],
  [movedActor, 'export { BudgetRefused }', 'export { Other }'],
  [movedActor, newHistory, "import { history } from './other.ts';"],
  [movedMigration, "'budget'", "'other'"],
  [movedMigration, newEnvelope, "import { envelope } from './other.ts';"],
  [eventStore + 'model-event.ts', 'Build the event.', 'Changed.'],
  [eventStore + 'model-event.ts', 'id: randomUUID()', 'id: 1'],
  [eventStore + 'model-event.ts', 'node:crypto', './other.ts'],
  [eventStore + 'model-event.ts', 'events/parse', 'events/other'],
  [eventStore + 'model-event.ts', 'events-envelope/types', 'events/other'],
  [eventStore + 'model-event.ts', 'events-envelope/types', 'events/envelope'],
  [eventStore + 'model-event.ts', 'import type { EventEnvelope', 'import { EventEnvelope'],
  ['libs/event-store/main/package.json', './src/event-history.ts', './src/wrong.ts'],
];

function rejectsEditedModelsMove(file, previous, next) {
  const base = moveModels();
  const source = readFileSync(join(repository, file), 'utf8');
  writeFile(file, source.replace(previous, next));
  const result = runCheck(base);
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('new baseline entry');
}
test.each(modelsChanges)('refuses a Models transfer after editing %s at %s', rejectsEditedModelsMove);

function rejectsOtherActorTransfer(count, target) {
  const result = runCheck(moveModels(count, target));
  expect(result.status).toBe(1);
  expect(result.stderr).toContain(target + ': new baseline entry');
}
test.each([[8, movedActor], [9, 'libs/models/main/src/other.ts']])(
  'does not extend the Models transfer to count %s at %s', rejectsOtherActorTransfer);

/** Compare a route with the same two reads moved to a single library. */
function checkAssistantSplit(next, handler = movedHandler, destination = assistantReads,
  retained = false) {
  const originalImports = "import { history } from '@opencrane/models';";
  const body = [originalImports, formerOptions, turnDetails, assistantHandler, ...operations].join('\n');
  writeFile(assistantRoute, body);
  writeBaseline({ [assistantRoute]: 2 });
  const base = commitBase(repository);
  writeFile(assistantRoute, handler);
  writeFile(destination, next);
  const counts = { [destination]: 2 };
  if (retained) counts[assistantRoute] = 1;
  writeBaseline(counts);
  return runCheck(base);
}

function allowsAssistantReaders() {
  const documented = movedReads.replace('function change', '/** Check the receipt. */\nfunction change');
  const result = checkAssistantSplit(documented);
  expect(result.status, result.stderr).toBe(0);
  expect(result.stdout).toContain('known: 2; rebuild: 0');
}

test('follows both assistant reads while HTTP stays in Server', allowsAssistantReaders);

function refusesAlteredAssistantReaders(next, handler, destination, retained) {
  const result = checkAssistantSplit(next, handler, destination, retained);
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('new baseline entry');
}

test.each(incompleteSplits)('refuses an altered assistant split %#', refusesAlteredAssistantReaders);

/** Exercise the account split from both recorded Models layouts. */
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
const optInCommandImports = `import { serverEvent } from '@opencrane/event-store/server-event';
import { sha256HexOfJson as digest } from '@opencrane/events-digest';
import { recordIdSchema as id } from '@opencrane/events-fields/ids';
import type { Binding } from '@opencrane/authz/client';
import { authorityFence } from '@opencrane/authz/checks/authority';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { companyOptInSetDataSchema } from '@opencrane/events-connections/profiles';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { envelope } from '@opencrane/event-store/model-event';
import { history } from '@opencrane/event-store/event-history';
import { activeMember, MemberAccessRefused } from '@opencrane/people/member-authority';
import { toolPolicyFromRows } from '@opencrane/models/tool-policy';
import { type Choice, subjectFor, validIdentity } from '@opencrane/models/company-opt-in';`;
const previousImports = `import { serverEvent } from '@opencrane/event-store';
import { sha256HexOfJson as digest } from '@opencrane/events/digest';
import { recordIdSchema } from '@opencrane/events';
import { z } from 'zod';
import type { Binding } from '@opencrane/authz';
import type { EventStore, StoredEvent } from '@opencrane/event-store';
import { companyOptInSetDataSchema, type EventEnvelope } from '@opencrane/events';
import { envelope, history } from './actor.ts';
import { authorityFence } from './authority.ts';
import { activeMember, MemberAccessRefused } from './member-authority.ts';
import { toolPolicyFromRows } from './tool-policy.ts';`;
const optInState = `const id = recordIdSchema;
type Choice = string;
type Installation = string;
function subjectFor(value) { return value; }
function validIdentity(value) { return value === id; }
export function foldCompanyOptIn(rows) { return rows.length; }`;
const optInWrite = `export class CompanyOptInConflict extends Error {}
export class CompanyOptInInputInvalid extends Error {}
const inputFields = companyOptInSetDataSchema;
const inputSchema = inputFields;
function sameReceipt(row) { return validIdentity(row); }
function currentInstallation(rows) { return toolPolicyFromRows(rows); }
export function changeCompanyOptIn(store) { return saveCompanyOptIn(store); }
async function saveCompanyOptIn(store) {
  await history(store, 'choice');
  await history(store, 'server');
  await authorityFence(store);
  return history(store, 'receipt');
}`;
const optInExport = 'export { type Choice, subjectFor, validIdentity };';
const nextFold = [optInFoldImports, optInState, optInExport].join('\n');
const nextCommand = [optInCommandImports, optInWrite].join('\n');
const foldEntry = './src/company-opt-in-fold.ts';

/** Commit the original owner and introduce both destinations before checking the new count. */
function _checkOptInSplit(options)
{
  const owner = options.owner ?? oldOptIn;
  const path = options.path ?? optInCommand;
  const previous = options.previous ?? previousImports;
  const original = [previous, optInState, optInWrite].join('\n');
  writeFile(owner, original);
  if (options.existingFold)
    writeFile(optInFold, nextFold);
  writeBaseline({ [owner]: options.oldCount ?? 3 });
  const base = commitBase(repository);
  if (!options.keep)
    rmSync(join(repository, owner));
  const manifest = { exports: { './company-opt-in': options.target ?? foldEntry } };
  writeFile(optInManifest, JSON.stringify(manifest));
  writeFile(optInFold, options.fold ?? nextFold);
  writeFile(path, options.command ?? nextCommand);
  writeBaseline({ [path]: options.count ?? 3 });
  return runCheck(base);
}

/** Require the same three history reads after moving the command. */
function _allowsOptInSplit(owner)
{
  const command = nextCommand.replace('async function', '/** Save the choice. */\nasync function');
  const result = _checkOptInSplit({ owner, command });
  expect(result.status, result.stderr).toBe(0);
  expect(result.stdout).toContain('known: 3; rebuild: 0');
}

test.each([oldOptIn, mainOptIn])('accepts three company choice reads from %s', _allowsOptInSplit);

const optInErrors = [
  ['owner', { owner: 'libs/models/src/unrelated.ts' }],
  ['copied owner', { keep: true }],
  ['destination', { path: 'libs/tools/accounts/src/company/other.ts' }],
  ['original count', { oldCount: 2 }],
  ['new count', { count: 4 }],
  ['existing fold', { existingFold: true }],
  ['entry point', { target: './src/index.ts' }],
  ['original alias', { previous: previousImports.replace('as digest', 'as other') }],
  ['record identifier source', {
    command: nextCommand.replace('@opencrane/events-fields/ids', '@opencrane/events'),
  }],
  ['record identifier alias', {
    command: nextCommand.replace('recordIdSchema as id', 'recordIdSchema as other'),
  }],
  ['indirect identifier export', {
    fold: nextFold.replace(optInExport, 'export { id, type Choice, subjectFor, validIdentity };'),
  }],
  ['history import', { command: nextCommand.replace('{ history }', '{ read as history }') }],
  ['retired authorisation check', {
    command: nextCommand.replace('authz/checks/authority', 'authz'),
  }],
  ['retired membership check', {
    command: nextCommand.replace('people/member-authority', 'people'),
  }],
  ['retired client type', { command: nextCommand.replace('authz/client', 'authz') }],
  ['access check', { command: nextCommand.replace('await authorityFence(store);', '') }],
  ['read argument', { command: nextCommand.replace("'receipt'", "'other'") }],
  ['type binding', { fold: nextFold.replace('import type { EventEnvelope', 'import { EventEnvelope') }],
  ['fold connection schema', {
    fold: nextFold.replace('events-connections/profiles', 'events/connections'),
  }],
  ['command connection schema', {
    command: nextCommand.replace('events-connections/profiles', 'events/connections'),
  }],
  ['indirect profile schema', {
    command: nextCommand.replace('events-connections/profiles', 'events'),
  }],
  ['unrelated connection schema', {
    fold: nextFold.replace('events-connections/profiles', 'events-connections/secret-reference'),
  }],
  ['envelope source', { fold: nextFold.replace('events-envelope/types', 'events/other') }],
  ['command envelope', { command: nextCommand.replace('events-envelope/types', 'events/other') }],
  ['export', { fold: nextFold.replace(optInExport, '') }],
  ['fold body', { fold: nextFold.replace('rows.length', '0') }],
  ['extra declaration', { fold: nextFold + '\nconst extra = 1;' }],
  ['order', { fold: nextFold.replace('type Choice = string;\ntype Installation = string;',
    'type Installation = string;\ntype Choice = string;') }],
];

/** Refuse a transfer even when the altered implementation still has three reads. */
function _rejectsOptInDrift(_reason, options)
{
  const result = _checkOptInSplit(options);
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('new baseline entry');
}

test.each(optInErrors)('refuses company choice drift in %s', _rejectsOptInDrift);

const factsExample = {
  route: 'apps/server/src/integrations/facts.ts',
  reader: 'libs/tools/catalogue/src/facts.ts',
  entry: './integration-facts',
  previous: `import { recordIdSchema } from '@opencrane/events';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { readActiveMember, readToolPolicy } from '@opencrane/models';
import { isToolPolicyAvailable, isToolReviewCurrent, readPublication } from '@opencrane/projections';
import { integrationFactsSchema, type ToolPolicy } from '@opencrane/protocol';
import type { GroupOptions } from '../members/group-routes.ts';
import { loadToolAccess } from './access-reads.ts';`,
  routeImports: `import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { readActiveMember } from '@opencrane/people/member-authority';
import type { GroupOptions } from '@opencrane/people/group-options';
import { parameters, loadFacts } from '@opencrane/tools-catalogue/integration-facts';`,
  readerImports: `import { recordIdSchema } from '@opencrane/events-fields/ids';
import { z } from 'zod';
import { readToolPolicy } from '@opencrane/models/tool-policy';
import { isToolPolicyAvailable, isToolReviewCurrent } from '@opencrane/projections/tool-policy';
import { readPublication } from '@opencrane/projections/publication-status';
import { integrationFactsSchema, type ToolPolicy } from '@opencrane/protocol/integrations';
import type { GroupOptions } from '@opencrane/people/group-options';
import { loadToolAccess } from './policy/access-reads.ts';`,
  readerExport: 'export { parameters, loadFacts };',
  operations: `const parameters = z.strictObject({ serverId: recordIdSchema });
const registrationFields = parameters.strip();
const publicationFields = integrationFactsSchema;
type Publication = ToolPolicy;
function registration(store) { return store.readStream('tools', 1, deadline); }
function connected() { return false; }
function savedGrant() { return 1; }
function publication() { return 2; }
function loadFacts(store) { return registration(store); }`,
  handlers: `const emptyQuery = z.strictObject({});
export function readIntegrationFacts(store) { readActiveMember(); return loadFacts(store); }`,
};

/** Commit a route with one read, then test only its recorded transfer to Catalogue. */
function _checkCatalogueSplit(example, change)
{
  const { route, reader, previous, operations, handlers } = example;
  const original = [change.previous ?? previous, operations, handlers];
  writeFile(route, original.join('\n'));
  if (change.existing)
    writeFile(reader, 'export {};');
  writeBaseline({ [route]: change.originalCount ?? 1 });
  const base = commitBase(repository);
  const entry = reader.replace('libs/tools/catalogue/', './');
  const manifest = { exports: { [example.entry]: change.entry ?? entry } };
  writeFile('libs/tools/catalogue/package.json', JSON.stringify(manifest));
  const server = [change.routeImports ?? example.routeImports, change.handlers ?? handlers];
  const content = [change.readerImports ?? example.readerImports, change.operations ?? operations,
    change.readerExport ?? example.readerExport];
  const target = change.target ?? reader;
  const known = { [target]: change.count ?? 1 };
  if (change.retain)
  {
    server.push("store.readStream('tools', 1, deadline);");
    known[route] = 1;
  }
  writeFile(route, server.join('\n'));
  writeFile(target, content.join('\n'));
  writeBaseline(known);
  return runCheck(base);
}

/** Keep one first-event read and the original admin decision, including added documentation. */
function _allowsCatalogueSplit(example)
{
  const operations = '/** Check the saved registration. */\n' + example.operations;
  const result = _checkCatalogueSplit(example, { operations });
  expect(result.status, result.stderr).toBe(0);
  expect(result.stdout).toContain('known: 1; rebuild: 0');
}

test.each([accessExample, factsExample])('accepts only the matching catalogue reader $entry',
  _allowsCatalogueSplit);

const catalogueChanges = [
  ['access deadline', accessExample, {
    operations: accessExample.operations.replace('1, deadline', '1, end'),
  }],
  ['facts stream', factsExample, {
    operations: factsExample.operations.replace("'tools'", "'other'"),
  }],
  ['retained access read', accessExample, { retain: true }],
  ['retained facts read', factsExample, { retain: true }],
  ['old count', accessExample, { originalCount: 2 }],
  ['new count', factsExample, {
    count: 2, operations: factsExample.operations + "\nstore.readStream('extra', 1);",
  }],
  ['existing target', factsExample, { existing: true }],
  ['exchanged targets', accessExample, { target: factsExample.reader }],
  ['entry point', factsExample, { entry: './src/index.ts' }],
  ['changed permission', accessExample, {
    handlers: accessExample.handlers.replace('readActiveMember();', ''),
  }],
  ['extra caller', factsExample, {
    handlers: factsExample.handlers + '\nconst extra = 1;',
  }],
  ['original alias', factsExample, {
    previous: factsExample.previous.replace('readToolPolicy', 'other as readToolPolicy'),
  }],
  ['old Protocol path', factsExample, {
    readerImports: factsExample.readerImports.replace('protocol/integrations', 'protocol'),
  }],
  ['retired publication reader', factsExample, {
    readerImports: factsExample.readerImports.replace('projections/publication-status', 'projections'),
  }],
  ['retired access query', accessExample, {
    routeImports: accessExample.routeImports.replace('protocol-models-access', 'protocol'),
  }],
  ['redirected grant schema', accessExample, {
    readerImports: accessExample.readerImports.replace('protocol-models-access', 'protocol-other'),
  }],
  ['retired grant import', accessExample, {
    readerImports: accessExample.readerImports.replace('@opencrane/events-grants', '@opencrane/events'),
  }],
  ['different group type', accessExample, {
    readerImports: accessExample.readerImports.replace('type { GroupOptions }', '{ GroupOptions }'),
  }],
  ['different source', factsExample, {
    routeImports: factsExample.routeImports.replace('@opencrane/people', '@opencrane/tools'),
  }],
  ['extra export', accessExample, {
    readerExport: 'export { parameters, registered, progress, grantRow };',
  }],
  ['reordered fields', factsExample, {
    operations: factsExample.operations.replace(
      'const publicationFields = integrationFactsSchema;\ntype Publication = ToolPolicy;',
      'type Publication = ToolPolicy;\nconst publicationFields = integrationFactsSchema;'),
  }],
];

/** A matching total does not justify changing which operation reads the stream. */
function _rejectsCatalogueChange(_reason, example, change)
{
  const result = _checkCatalogueSplit(example, change);
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('new baseline entry');
}

test.each(catalogueChanges)('rejects catalogue reader drift in %s', _rejectsCatalogueChange);

const previousImageCheck = 'apps/ops/src/hosted-image-check.ts';
const imageCheck = 'libs/tools/catalogue/src/hosted/hosted-image-check.ts';
const scanType = 'libs/handlers/main/src/dispatcher/scan.ts';
const scanIndex = 'libs/handlers/main/src/index.ts';
const scanExport = "export type { Scan } from './dispatcher/scan.ts';";
const storeType = "import type { EventStore } from '@opencrane/event-store';";
const scanDeclaration = 'export type Scan = (store: EventStore, attempt: number) => Promise<void>;';
const oldHandlerImport =
  "import { registerHandler, type Handler, type HandlerRuntime } from '@opencrane/handlers';";
const originalImageEvents = [
  'import { getEventDefinition, hostedImageCheckRequestedSchema,',
  "  type EventEnvelope } from '@opencrane/events';",
].join('\n');
const imageImports = [
  "import { isDeepStrictEqual } from 'node:util';",
  originalImageEvents,
  storeType,
  oldHandlerImport,
  "import { readHostedImageScanAttempt } from '@opencrane/models';",
  "import { readEvents, type EventSource, type Query } from '@opencrane/projections';",
  "import { z } from 'zod';",
].join('\n');
const currentHandlerImport = oldHandlerImport.replace('HandlerRuntime', 'HandlerRuntime, type Scan');
const newImageImports = imageImports.replace(oldHandlerImport, currentHandlerImport);
const newImageEvents = [
  "import { getEventDefinition } from '@opencrane/events/event-lookup';",
  "import { hostedImageCheckRequestedSchema } from '@opencrane/events-tools-images';",
  "import type { EventEnvelope } from '@opencrane/events-envelope/types';",
].join('\n');
const directImageImports = newImageImports.replace(originalImageEvents, newImageEvents);
const catalogueImageImports = directImageImports.replace('@opencrane/models', '../index.ts');
const imageHistory = 'store.readStream(trigger.subject, 1, deadline);';
const imageOperations = [
  'function savedTrigger(store, trigger, deadline) { ' + imageHistory + ' }',
  'export function check(trigger) { return savedTrigger(store, trigger, deadline); }',
].join('\n');

/** Reproduce the type extraction followed by the change of owner for the single read. */
function _moveImageCheck(change)
{
  const operations = change.original ?? imageOperations;
  const previous = [imageImports, scanDeclaration, operations].join('\n');
  const count = change.count ?? 1;
  writeFile(previousImageCheck, previous);
  writeBaseline({ [previousImageCheck]: count });
  if (change.existing)
    writeFile(imageCheck, 'export const existing = true;');
  const base = commitBase(repository);
  if (!change.retain)
    rmSync(join(repository, previousImageCheck));
  const type = [change.store ?? storeType, change.scan ?? scanDeclaration].join('\n');
  writeFile(scanType, type);
  writeFile(scanIndex, change.export ?? scanExport);
  const imports = change.imports ?? catalogueImageImports;
  const body = [imports, change.body ?? operations].join('\n');
  const destination = change.destination ?? imageCheck;
  writeFile(destination, body);
  const known = { [destination]: count };
  if (change.retain)
    known[previousImageCheck] = count;
  writeBaseline(known);
  return runCheck(base);
}

/** Keep the original access decision and the exact Scan type after both moves. */
function _allowsImageCheck()
{
  const body = '/** Match the saved request. */\n' + imageOperations;
  const result = _moveImageCheck({ body });
  expect(result.status, result.stderr).toBe(0);
  expect(result.stdout).toContain('known: 1');
}
test('moves the hosted image check with its original scanner type', _allowsImageCheck);

const originalOrder = imageOperations.split('\n');
const reverseOrder = originalOrder.toReversed();
const reverseImageOperations = reverseOrder.join('\n');
const changedImageChecks = [
  ['another subject', { body: imageOperations.replace('trigger.subject', 'other') }],
  ['a different deadline', { body: imageOperations.replace('1, deadline', '1, later') }],
  ['a different order', { body: reverseImageOperations }],
  ['a changed caller', { body: imageOperations.replace('return savedTrigger', 'return different') }],
  ['an extra operation', { body: imageOperations + '\nrelease();' }],
  ['a retained source', { retain: true }],
  ['an existing target', { existing: true }],
  ['another destination', { destination: imageCheck.replace('check.ts', 'copy.ts') }],
  ['a second read', { original: imageOperations + '\n' + imageHistory, count: 2 }],
  ['a changed scanner type', { scan: scanDeclaration.replace('number', 'string') }],
  ['a shadow scanner type', { body: scanDeclaration + '\n' + imageOperations }],
  ['an extra declaration in the type file', { scan: scanDeclaration + '\nrelease();' }],
  ['a different store import', { store: storeType.replace('event-store', 'other') }],
  ['a different scanner export', { export: scanExport.replace('scan.ts', 'other.ts') }],
  ['an export hidden in a comment', { export: '// ' + scanExport }],
  ['a renamed type', { imports: catalogueImageImports.replace('type Scan', 'type Scan as Other') }],
  ['a runtime scanner import', { imports: catalogueImageImports.replace('type Scan', 'Scan') }],
  ['another handler package', { imports: catalogueImageImports.replace('handlers', 'other') }],
  ['another lookup', { imports: catalogueImageImports.replace('events/event-lookup', 'events') }],
  ['the former registry module', {
    imports: catalogueImageImports.replace('events-tools-images', 'events/hosted-image'),
  }],
  ['the old image import', {
    imports: catalogueImageImports.replace('events-tools-images', 'events'),
  }],
  ['another envelope', { imports: catalogueImageImports.replace('events-envelope/types', 'events') }],
  ['a different reader', { imports: catalogueImageImports.replace('index.ts', 'other.ts') }],
];

/** Refuse partial or edited moves even when the total stays the same. */
function _refusesImageCheck(_reason, change)
{
  const result = _moveImageCheck(change);
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('new baseline entry in known');
}
test.each(changedImageChecks)('rejects the hosted image check with %s', _refusesImageCheck);

const {
  grantRoute, grantReader, originalGrantImports, grantHandlerImports, grantOperationImports,
  grantExport, grantHandlers, grantOperations,
} = grantExample;

/** Keep two history calls in the routes and transfer only the two target reads. */
function _splitGrant(change)
{
  const original = [originalGrantImports, grantHandlers, grantOperations];
  writeFile(grantRoute, original.join('\n'));
  if (change.existing)
    writeFile(grantReader, 'export {};');
  writeBaseline({ [grantRoute]: change.before ?? 4 });
  const base = commitBase(repository);
  const entry = change.entry ?? './src/policy/access-changes.ts';
  const manifest = { exports: { './access-changes': entry } };
  writeFile('libs/tools/catalogue/package.json', JSON.stringify(manifest));
  const handler = [change.link ?? grantHandlerImports, change.handlers ?? grantHandlers];
  const operations = [change.imports ?? grantOperationImports,
    change.body ?? grantOperations, change.publish ?? grantExport];
  const path = change.destination ?? grantReader;
  writeFile(grantRoute, handler.join('\n'));
  writeFile(path, operations.join('\n'));
  writeBaseline({ [grantRoute]: change.retained ?? 2, [path]: change.moved ?? 2 });
  return runCheck(base);
}

/** Documenting the target checks must preserve the route's access checks. */
function _acceptsGrantSplit()
{
  const result = _splitGrant({ body: '/** Use the checked grant. */\n' + grantOperations });
  expect(result.status, result.stderr).toBe(0);
  expect(result.stdout).toContain('known: 4; rebuild: 0');
}
test('permits the two tool grant target reads alongside two original reads', _acceptsGrantSplit);

const movedCheck = 'await history(options.store, serverSubject, options.silo, deadline);';
const grantType = 'type AccessCommand = z.infer<typeof modelAccessCommandSchema>;';
const grantWithoutType = grantOperations.replace(grantType, '');
const renamedReader = "import { history } from 'other';";
const grantChanges = [
  ['changed write history', { handlers: grantHandlers.replace('subject', 'other') }],
  ['changed status history', { handlers: grantHandlers.replace('originalSubject', 'other') }],
  ['changed server history', { body: grantOperations.replace('serverSubject', 'other') }],
  ['changed target history', { body: grantOperations.replace('targetSubject', 'other') }],
  ['changed target deadline', { body: grantOperations.replace('1, deadline))', '1, later))') }],
  ['changed receipt read', { body: grantOperations.replace('expectedSequence + 1', '2') }],
  ['lost admin check', { handlers: grantHandlers.replace("'admin'", "'member'") }],
  ['lost confirmation', { handlers: grantHandlers.replace('await confirm();', '') }],
  ['changed team stop', { body: grantOperations.replace('break;', 'continue;') }],
  ['changed silo check', { body: grantOperations.replace('!== options.silo', '=== options.silo') }],
  ['copied server read', { handlers: grantHandlers + '\n' + movedCheck, retained: 3 }],
  ['moved one read only', { handlers: grantHandlers + '\n' + movedCheck, retained: 3,
    body: grantOperations.replace(movedCheck, ''), moved: 1 }],
  ['changed prior count', { before: 5 }],
  ['kept prior count', { retained: 4 }],
  ['increased new count', { moved: 3 }],
  ['existing target', { existing: true }],
  ['new directory', { destination: grantReader.replace('policy/', 'other/') }],
  ['wrong entry', { entry: './src/other.ts' }],
  ['extra export', { publish: grantExport + '\nexport { activeTarget };' }],
  ['retired permission command', {
    link: grantHandlerImports.replace('protocol-models-access', 'protocol'),
  }],
  ['redirected permission command', {
    imports: grantOperationImports.replace('protocol-models-access', 'protocol-other'),
  }],
  ['wrong importer', { link: grantHandlerImports.replace('tools-catalogue', 'other') }],
  ['different error', { imports: grantOperationImports.replace('TargetConflict', 'alias') }],
  ['renamed alias', { imports: grantOperationImports.replace('ModelAccessOptions', 'Other') }],
  ['changed order', { body: grantWithoutType + '\n' + grantType }],
  ['different reader', { imports: grantOperationImports.replace(
    "import { history } from '@opencrane/event-store/event-history';", renamedReader) }],
];

/** Require the two original reads on each side, including their access checks and deadlines. */
function _refusesGrantSplit(_reason, change)
{
  const result = _splitGrant(change);
  expect(result.status).toBe(1);
  expect(result.stderr).toContain('new baseline entry in known');
}
test.each(grantChanges)('rejects a tool grant split with %s', _refusesGrantSplit);

const formerMemory = 'apps/server/src/memory/access.ts';
const memoryLibrary = 'libs/memory/main/src/access.ts';
const memoryTypes = 'libs/memory/main/src/access.types.ts';
const oldScopeTypes = `import { assistantCreatedDataSchema, assistantSettingsChangedDataSchema,
  type MemoryIdentity } from '@opencrane/events';
import { memoryScopeId, type Db } from '@opencrane/projections';
import type { ModelAccessOptions } from '../models/access-routes.ts';

export type MemoryOptions = ModelAccessOptions & {
  keyDirectory?: string;
  scopeDb?: ModelAccessOptions['db'];
  dispatchGeneration?: string;
  db: ModelAccessOptions['db'] & Partial<Pick<Db, 'lock'>>;
  chat?: import('../chat/access.ts').ChatOptions;
  identity?: { jwks: import('jose').JSONWebKeySet; issuer: string };
};
export type Scope = Pick<MemoryIdentity, 'scopeId' | 'scopeKind' | 'ownerId'>;`;
const newScopeTypes = `import { assistantCreatedDataSchema, assistantSettingsChangedDataSchema } from '@opencrane/events';
import { memoryScopeId } from '@opencrane/projections';
import type { MemoryOptions, Scope } from './access.types.ts';

export type { MemoryOptions, Scope } from './access.types.ts';
`;
const originalChecks = `
function check(store, assistant, grants) {
  history(store, assistant);
  history(store, grants);
}`;

/** Keep two existing reads attached to a single Memory module after extracting options. */
function moveMemoryAccess(change = {}) {
  const before = (change.previous ?? oldScopeTypes) + originalChecks;
  writeFile(formerMemory, before);
  writeBaseline({ [formerMemory]: 2 });
  const base = commitBase(repository);
  if (!change.copy) rmSync(join(repository, formerMemory));
  const target = change.path ?? memoryLibrary;
  const types = change.types ?? newScopeTypes;
  writeFile(target, types + (change.checks ?? originalChecks));
  if (!change.missing) writeFile(memoryTypes, change.options ?? memoryOptions);
  writeBaseline({ [target]: 2 });
  return runCheck(base);
}

const memoryOptions = `import type { MemoryIdentity } from '@opencrane/events/memory';
import type { GroupOptions, ParticipationOptions } from '@opencrane/people/group-options';
import type { Db } from '@opencrane/projections/db';
import type { JSONWebKeySet } from 'jose';

/** Check the source conversation with the same saved membership used by chat. */
export type MemoryOptions = GroupOptions & {
  keyDirectory?: string;
  scopeDb?: GroupOptions['db'];
  dispatchGeneration?: string;
  db: GroupOptions['db'] & Partial<Pick<Db, 'lock'>>;
  chat?: ParticipationOptions;
  identity?: { jwks: JSONWebKeySet; issuer: string };
};

/** A scope identifies whose facts are being read or changed. */
export type Scope = Pick<MemoryIdentity, 'scopeId' | 'scopeKind' | 'ownerId'>;`;

/** Verify that the old chat import disappears along with the Server reader. */
function acceptsMemoryMove() {
  const result = moveMemoryAccess();
  expect(result.status, result.stderr).toBe(0);
}

test('accepts the Memory access move after extracting its participation type', acceptsMemoryMove);

/** The grouped layout already uses People and a dedicated chat options file. */
function acceptsGroupedAccess() {
  const people = oldScopeTypes.replace("ModelAccessOptions } from '../models/access-routes.ts'",
    "GroupOptions as ModelAccessOptions } from '@opencrane/people'");
  const previous = people.replace('../chat/access.ts', '../chat/options.ts');
  const result = moveMemoryAccess({ previous });
  expect(result.status, result.stderr).toBe(0);
}

test('accepts the Memory access move from the grouped layout', acceptsGroupedAccess);

/** Keep the type extraction, file move and later grant checks in different commits. */
function memoryReadHistory(change = {})
{
  writeFile(formerMemory, oldScopeTypes + originalChecks);
  writeBaseline({ [formerMemory]: 2 });
  const base = commitBase(repository);
  writeFile(formerMemory, newScopeTypes + originalChecks);
  writeFile('apps/server/src/memory/access.types.ts', memoryOptions);
  commitBase(repository);

  rmSync(join(repository, formerMemory));
  rmSync(join(repository, 'apps/server/src/memory/access.types.ts'));
  const moved = newScopeTypes + originalChecks;
  writeFile(memoryLibrary, moved + (change.duringMove ?? ''));
  writeFile(memoryTypes, memoryOptions);
  writeBaseline({ [memoryLibrary]: 2 });
  commitBase(repository);

  const later = change.later ?? originalChecks;
  writeFile(memoryLibrary, newScopeTypes + later + '\nconst recipient = true;');
  commitBase(repository);
  return runCheck(base);
}

/** A later change to a field check leaves the two original read expressions intact. */
function acceptsReviewedMemoryHistory()
{
  const result = memoryReadHistory();
  expect(result.status, result.stderr).toBe(0);
}

test('follows Memory type extraction before a move and a later edit', acceptsReviewedMemoryHistory);

/** Moving executable code and editing it in the same commit remains forbidden. */
function blocksEditedMemoryMove()
{
  const result = memoryReadHistory({ duringMove: '\nstart();' });
  expect(result.status).toBe(1);
}

test('rejects Memory logic changes during the move', blocksEditedMemoryMove);

/** A later change in which stream is read cannot reuse the allowance. */
function blocksMemoryStreamChange()
{
  const later = originalChecks.replace('store, grants', 'store, assistant');
  const result = memoryReadHistory({ later });
  expect(result.status).toBe(1);
}

test('rejects changed Memory reads after the move', blocksMemoryStreamChange);

const priorParticipationImport =
  "import type { ParticipationOptions } from '@opencrane/conversations';\n";
const priorMemoryOptions = priorParticipationImport +
  memoryOptions.replace('GroupOptions, ParticipationOptions', 'GroupOptions');

const rejectedMemoryMoves = [
  ['the former split between Conversations and People', { options: priorMemoryOptions }],
  ['participation from another package', {
    options: memoryOptions.replace('@opencrane/people/group-options', '@opencrane/conversations'),
  }],
  ['runtime participation import', {
    options: memoryOptions.replace('import type { GroupOptions,', 'import { GroupOptions,'),
  }],
  ['changed type import', { options: memoryOptions.replace('@opencrane/people', 'unrelated') }],
  ['old People import', { options: memoryOptions.replace('people/group-options', 'people') }],
  ['old database import', { options: memoryOptions.replace('projections/db', 'projections') }],
  ['old Memory barrel', { options: memoryOptions.replace('events/memory', 'events') }],
  ['another Memory module', { options: memoryOptions.replace('events/memory', 'events/other') }],
  ['runtime Memory import', { options: memoryOptions.replace('import type', 'import') }],
  ['executable type module', { options: memoryOptions + '\nstart();' }],
  ['invalid type module', { options: memoryOptions + '\n}' }],
  ['missing types', { missing: true }],
  ['changed options', { options: memoryOptions.replace('chat?:', 'draft?:') }],
  ['copy', { copy: true }],
  ['different module', { path: 'libs/memory/main/src/other.ts' }],
  ['changed read', { checks: originalChecks.replace('store, grants', 'store, assistant') }],
  ['additional work', { checks: originalChecks + '\nstart();' }],
  ['value import', { types: newScopeTypes.replace('import type', 'import') }],
];

/** Keep the guard strict when a read, import or file differs from the reviewed transfer. */
function refusesMemoryMove(_reason, change) {
  const result = moveMemoryAccess(change);
  expect(result.status).toBe(1);
}

test.each(rejectedMemoryMoves)('rejects a Memory access move with %s', refusesMemoryMove);

/** Track each read in Git so a moved command cannot account for another reader. */
function transferCommand(contract, edit = {})
{
  const zod = "import { z } from 'zod';";
  const reads = original.repeat(contract.count);
  const source = [zod, contract.previousImport, contract.schema, reads];
  writeFile(contract.previous, source.join('\n'));
  writeBaseline({ [contract.previous]: contract.count });
  const base = commitBase(repository);
  if (!edit.keepPrevious)
    rmSync(join(repository, contract.previous));
  const target = edit.target ?? contract.reader;
  const next = [zod, edit.commandImport ?? contract.commandImport, edit.reads ?? reads];
  writeFile(target, next.join('\n'));
  const moved = [edit.ids ?? contract.ids, zod, edit.schema ?? contract.schema,
    edit.publish ?? contract.publish];
  if (edit.append)
    moved.push(edit.append);
  const path = contract === welcomeTransfer ? './commands' : '.';
  const manifest = {
    name: edit.packageName ?? contract.packageName,
    exports: { [path]: edit.entry ?? './src/' + contract.file },
  };
  writeFile(join(dirname(contract.folder), 'package.json'), JSON.stringify(manifest));
  writeFile(join(contract.folder, contract.file), moved.join('\n'));
  if (edit.barrel)
    writeFile(join(contract.folder, 'index.ts'), edit.barrel);
  writeBaseline({ [target]: contract.count });
  return runCheck(base);
}

/** Only the two reviewed handlers may import their unchanged command schemas. */
function acceptsCommandTransfer(contract)
{
  const result = transferCommand(contract);
  expect(result.status, result.stderr).toBe(0);
}

test.each([welcomeTransfer, removalTransfer])('shares the command schema for $reader',
  acceptsCommandTransfer);

/** Keep the reviewed declarations identical when the public checks gain descriptions. */
function acceptsWelcomeDescriptions()
{
  const schema = welcomeTransfer.schema.replaceAll('\nconst ', '\n/** Check a field. */\nconst ');
  const result = transferCommand(welcomeTransfer, { schema });
  expect(result.status, result.stderr).toBe(0);
}

test('shares the command schema with descriptions on Welcome declarations',
  acceptsWelcomeDescriptions);

const changedCommands = [
  ['the former onboarding barrel', {
    commandImport: welcomeTransfer.commandImport.replace('agents-welcome/commands', 'agents-onboarding'),
  }],
  ['the old nested barrel in place of direct commands', {
    entry: './src/index.ts', barrel: welcomeTransfer.barrel,
  }],
  ['an ordinary block comment', {
    schema: welcomeTransfer.schema.replace('const start', '/* Start. */\nconst start'),
  }],
  ['a line comment', {
    schema: welcomeTransfer.schema.replace('const start', '// Start.\nconst start'),
  }],
  ['a second description', {
    schema: welcomeTransfer.schema.replace('const start', '/** One. */\n/** Two. */\nconst start'),
  }],
  ['a call after a description', {
    schema: welcomeTransfer.schema.replace('const start', '/** Start. */\nsend();\nconst start'),
  }],
  ['a change inside a declaration', {
    schema: welcomeTransfer.schema.replace('z.union', '/** Changed. */ z.union'),
  }],
  ['an unrelated manifest', { packageName: '@opencrane/protocol-agents-onboarding' }],
  ['the old member refusal export', {
    commandImport: welcomeTransfer.commandImport.replace('people/member-refusal', 'people'),
  }],
  ['changed read', { reads: "history(store, 'other');\n" }],
  ['another path', { target: destination }],
  ['original reader left in place', { keepPrevious: true }],
  ['a different validator', { schema: welcomeTransfer.schema.replace('union', 'intersection') }],
  ['a declaration inside a comment', { schema: '/*' + welcomeTransfer.schema + '*/' }],
  ['a different ID', { ids: welcomeTransfer.ids.replace('chatIdSchema', 'recordIdSchema') }],
  ['the former conversation barrel', {
    ids: "import { chatIdSchema as idSchema } from '@opencrane/events';",
  }],
  ['an unrelated conversation module', {
    ids:
      "import { chatIdSchema as idSchema } from '@opencrane/events-conversations-membership/groups';",
  }],
  ['a type-only export', { publish: welcomeTransfer.publish.replace('export', 'export type') }],
  ['a missing export', { publish: '' }],
  ['a redirected package', { entry: './src/other.ts' }],
  ['invalid syntax', { append: 'const = ;' }],
  ['a side effect', { append: 'send();' }],
  ['a different package', {
    commandImport: welcomeTransfer.commandImport.replace('protocol-agents-welcome', 'other'),
  }],
];

/** Keep the read expression and both ends of the import chain intact. */
function refusesCommandTransfer(_case, edit)
{
  const result = transferCommand(welcomeTransfer, edit);
  expect(result.status, result.stdout).toBe(1);
}

test.each(changedCommands)('refuses a command schema transfer with %s', refusesCommandTransfer);

const changedRemovalCommands = [
  ['the old Protocol import', {
    commandImport: removalTransfer.commandImport.replace('protocol-people-removal', 'protocol'),
  }],
  ['a barrel in place of the removal command', {
    entry: './src/index.ts', barrel: removalTransfer.barrel,
  }],
  ['the old package name', { packageName: '@opencrane/protocol' }],
  ['a redirected package entry', { entry: './src/other.ts' }],
  ['a type-only export', { publish: removalTransfer.publish.replace('export', 'export type') }],
  ['a missing export', { publish: '' }],
  ['an extra statement', { append: 'send();' }],
  ['a redirected ID check', { ids: removalTransfer.ids.replace('events-fields/ids', 'other') }],
  ['the former ID path', { ids: removalTransfer.ids.replace('events-fields', 'events') }],
  ['a replaced read', { reads: original.repeat(3) + "history(store, 'other');\n" }],
  ['the original reader left in place', { keepPrevious: true }],
  ['a changed validator', { schema: removalTransfer.schema.replace('.strict()', '') }],
  ['a different package', {
    commandImport: removalTransfer.commandImport.replace('protocol', 'other'),
  }],
  ['invalid syntax beside the removal command', { append: 'const = ;' }],
];

/** Match all four member reads even when the total stays the same. */
function refusesRemovalTransfer(_case, edit)
{
  const result = transferCommand(removalTransfer, edit);
  expect(result.status, result.stdout).toBe(1);
}

test.each(changedRemovalCommands)('refuses a removal command schema transfer with %s',
  refusesRemovalTransfer);
