/** @file Exercise read transfers across separate commits in temporary Git repositories. */
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, beforeEach, expect, test } from 'vitest';

import { commitBase } from './test/support/git-repository.mjs';
import { accountDeadlineReads } from './whole-stream-history.mjs';

const checker = fileURLToPath(new URL('./check-whole-stream-reads.mjs', import.meta.url));
const original = 'apps/server/src/reader.ts';
const moved = 'libs/people/main/src/reader.ts';
const previous = `import { history as read, type Store } from './history.ts';

export function load(store: Store) {
  return read(store, 'member');
}
`;
const relocated = `import type { Store } from './store.ts';
import { history as read } from './reader-library.ts';

/** Find the member. */
export function load(store: Store) {
  return read(store, 'member');
}
`;
const reviewed = relocated.replace("import type { Store } from './store.ts';",
  "import type { Reader } from './reader.types.ts';").replace('store: Store', 'store: Reader');
let repository;
let base;

function write(file, text) {
  const target = join(repository, file);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, text);
}

function record(file, count = 1) {
  writeLedger({ [file]: count });
}

function writeLedger(known) {
  const rebuild = {
    'libs/projections/src/runner.ts': { count: 0, reason: 'Rebuild projections.' },
    'apps/ops/src/replay.ts': { count: 0, reason: 'Replay the event log.' },
    'libs/authz/src/rebuild.ts': { count: 0, reason: 'Rebuild access relations.' },
  };
  const ledger = { known, rebuild };
  write('scripts/whole-stream-reads.json', JSON.stringify(ledger));
}

function start() {
  repository = mkdtempSync(join(tmpdir(), 'whole-stream-history-'));
  execFileSync('git', ['init', '--quiet'], { cwd: repository });
  write(original, previous);
  record(original);
  base = commitBase(repository);
}

function finish() {
  rmSync(repository, { recursive: true, force: true });
}

function check() {
  const env = { ...process.env, BASE_SHA: base };
  return spawnSync(process.execPath, [checker], { cwd: repository, encoding: 'utf8', env });
}

function move(source = relocated) {
  rmSync(join(repository, original));
  write(moved, source);
  record(moved);
  commitBase(repository);
}

function extractType() {
  write(moved, reviewed);
  write('libs/people/main/src/reader.types.ts', "export type Reader = { id: string };\n");
  commitBase(repository);
}

function expectRefusal() {
  const result = check();
  expect(result.status).toBe(1);
  expect(result.stderr).toContain(moved + ': new baseline entry');
}

beforeEach(start);
afterEach(finish);

const deadlineEdit = '0ecd815602a1a15cdde0c2abb626da2d7e15aa93';
const accountFolder = 'libs/tools/accounts/src/';
const cleanup = { move: 'earlier', file: accountFolder + 'connection-cleanup.ts' };
const reconciliation = { move: 'earlier', file: accountFolder + 'connection-reconciliation.ts' };
const cleanupRead = 'history(store, subject, silo, performance.now() + 10_000)';
const stageRead = 'history(store, subject, stage.siloId, performance.now() + 10_000)';

function verifiesNamedDeadlines()
{
  const before = [stageRead, stageRead];
  const after = accountDeadlineReads(deadlineEdit, reconciliation, before);
  expect(after).toEqual([
    'history(store, subject, stage.siloId, deadline)',
    'history(store, subject, stage.siloId, performance.now() + maintenanceTimeoutMs)',
  ]);
  const single = accountDeadlineReads(deadlineEdit, cleanup, [cleanupRead]);
  expect(single).toEqual(['history(store, subject, silo, deadline)']);
  expect(accountDeadlineReads('later', reconciliation, after)).toEqual(after);
}

test('checks both ten-second deadlines after the reviewed account edit', verifiesNamedDeadlines);

function preservesOtherReads()
{
  const before = [cleanupRead];
  const moving = { ...cleanup, move: deadlineEdit };
  const unowned = { file: cleanup.file };
  const other = { ...cleanup, file: 'libs/example/src/connection-cleanup.ts' };
  expect(accountDeadlineReads('another', cleanup, before)).toEqual(before);
  expect(accountDeadlineReads(deadlineEdit, moving, before)).toEqual(before);
  expect(accountDeadlineReads(deadlineEdit, unowned, before)).toEqual(before);
  expect(accountDeadlineReads(deadlineEdit, other, before)).toEqual(before);
  expect(accountDeadlineReads(deadlineEdit, reconciliation, [stageRead])).toEqual([stageRead]);
  const swapped = [stageRead, cleanupRead];
  expect(accountDeadlineReads(deadlineEdit, reconciliation, swapped)).toEqual(swapped);
}

test('keeps moves, other revisions, counts and silo arguments exact', preservesOtherReads);

function acceptsLaterChanges() {
  move();
  extractType();
  write(moved, reviewed.replace('Find the member.', 'Read the current membership.'));
  const result = check();
  expect(result.status, result.stderr).toBe(0);
}

test('checks the committed move before a later type extraction', acceptsLaterChanges);

const memberStates = "export const states = ['member.joined', 'member.removed'];";
const statesFile = 'libs/people/main/src/states.ts';
const stateImport = "import { states } from './states.ts';\n";

function moveAfterExtraction()
{
  write(original, previous + '\n' + memberStates + '\n');
  base = commitBase(repository);
  write(statesFile, memberStates);
  write(original, stateImport + previous);
  commitBase(repository);
  move(stateImport + relocated);
  write(moved, stateImport + reviewed);
  commitBase(repository);
}

function acceptsExtractedList()
{
  moveAfterExtraction();
  const result = check();
  expect(result.status, result.stderr).toBe(0);
}

test('checks a list extraction, reader move and later type change separately', acceptsExtractedList);

function blocksChangedStates()
{
  moveAfterExtraction();
  write(statesFile, memberStates.replace('member.removed', 'member.changed'));
  expectRefusal();
}

test('rejects an altered list after a reader move and later change', blocksChangedStates);

function blocksChangedStreamAfterExtraction()
{
  moveAfterExtraction();
  write(moved, stateImport + reviewed.replace("'member'", "'conversation'"));
  expectRefusal();
}

test('rejects an altered stream after a list extraction and reader move',
  blocksChangedStreamAfterExtraction);

function blocksCombinedChanges() {
  move(reviewed);
  expectRefusal();
}

test('rejects a move that also changes a type and its import binding', blocksCombinedChanges);

function blocksEarlierCopy() {
  write(moved, relocated);
  commitBase(repository);
  move(reviewed);
  expectRefusal();
}

test('rejects a copy followed by a separate deletion', blocksEarlierCopy);

function blocksDifferentCall() {
  move();
  extractType();
  write(moved, reviewed.replace("'member'", "'conversation'"));
  expectRefusal();
}

test('rejects a different stream in a later edit despite the same count', blocksDifferentCall);

function blocksTemporaryRead() {
  move();
  write(moved, relocated + "\nstore.readStream('other');\n");
  commitBase(repository);
  extractType();
  expectRefusal();
}

test('checks every version of the moved reader for extra reads', blocksTemporaryRead);

function blocksTemporaryIncrease() {
  move();
  record(moved, 2);
  commitBase(repository);
  record(moved);
  extractType();
  expectRefusal();
}

test('rejects a higher recorded limit even when it is restored later', blocksTemporaryIncrease);

function acceptsPullRequestMerge() {
  const options = { cwd: repository };
  const git = ['-c', 'user.name=Fixture', '-c', 'user.email=fixture'];
  execFileSync('git', ['switch', '--quiet', '-c', 'cleanup'], options);
  move();
  extractType();
  execFileSync('git', ['switch', '--quiet', '--detach', base], options);
  execFileSync('git', [...git, 'merge', '--quiet', '--no-ff', '--no-edit', 'cleanup'], options);
  const result = check();
  expect(result.status, result.stderr).toBe(0);
}

test('finds the move on the source branch of a pull request merge', acceptsPullRequestMerge);

function blocksCombinedBindingChange() {
  const changed = relocated.replace('history as read', 'replacement as read');
  move(changed);
  extractType();
  expectRefusal();
}

test('rejects a changed imported name in the move even after a later edit',
  blocksCombinedBindingChange);

function blocksRepeatedTransfer() {
  move();
  extractType();
  const second = 'libs/people/main/src/copy.ts';
  write(second, reviewed);
  writeLedger({ [moved]: 1, [second]: 1 });
  const result = check();
  expect(result.status).toBe(1);
  expect(result.stderr).toContain(second + ': new baseline entry');
}

test('refuses to lend the original allowance to another destination', blocksRepeatedTransfer);

const finalPath = 'libs/people/main/src/membership/reader.ts';

function moveAgain(text = relocated) {
  rmSync(join(repository, moved));
  write(finalPath, text);
  record(finalPath);
  commitBase(repository);
}

function expectSecondMoveRefusal() {
  const result = check();
  expect(result.status).toBe(1);
  expect(result.stderr).toContain(finalPath + ': new baseline entry');
}

function acceptsTwoMoves() {
  move();
  const nested = relocated.replace('./reader-library.ts', '../reader-library.ts');
  moveAgain(nested);
  write(finalPath, reviewed.replace('./reader-library.ts', '../reader-library.ts'));
  commitBase(repository);
  const result = check();
  expect(result.status, result.stderr).toBe(0);
}

test('traces two separate moves before a type extraction', acceptsTwoMoves);

function acceptsIntermediateExtraction() {
  move();
  extractType();
  moveAgain(reviewed.replace('./reader.types.ts', '../reader.types.ts'));
  const result = check();
  expect(result.status, result.stderr).toBe(0);
}

test('checks an independent type extraction between two moves', acceptsIntermediateExtraction);

function refusesSecondBindingChange() {
  move();
  moveAgain(relocated.replace('history as read', 'replacement as read'));
  write(finalPath, reviewed);
  expectSecondMoveRefusal();
}

test('does not allow a changed binding in the second move', refusesSecondBindingChange);

function refusesIntermediateRead() {
  move();
  write(moved, relocated.replace("'member'", "'conversation'"));
  commitBase(repository);
  extractType();
  moveAgain(reviewed);
  expectSecondMoveRefusal();
}

test('does not hide a temporary different stream at an intermediate path',
  refusesIntermediateRead);

function refusesIntermediateLimit() {
  move();
  record(moved, 2);
  commitBase(repository);
  record(moved);
  extractType();
  moveAgain(reviewed);
  expectSecondMoveRefusal();
}

test('checks the intermediate allowance even when restored before the next move',
  refusesIntermediateLimit);

function refusesMissingLedgerChange() {
  rmSync(join(repository, original));
  write(moved, relocated);
  commitBase(repository);
  record(moved);
  extractType();
  moveAgain(reviewed);
  expectSecondMoveRefusal();
}

test('requires the allowance to follow the first move in the same commit',
  refusesMissingLedgerChange);

function refusesResurrectedPath() {
  move();
  extractType();
  moveAgain(reviewed);
  write(moved, 'export const changed = true;');
  commitBase(repository);
  expectSecondMoveRefusal();
}

test('rejects a reused intermediate path after a second move', refusesResurrectedPath);

/** Preserve the stream in each commit that prepares a reader for relocation. */
function blocksTemporaryReadBeforeMove()
{
  write(original, previous.replace("'member'", "'conversation'"));
  commitBase(repository);
  write(original, previous);
  commitBase(repository);
  move();
  extractType();
  expectRefusal();
}

test('rejects a changed stream restored just before a move', blocksTemporaryReadBeforeMove);

const firstActor = 'libs/models/src/actor.ts';
const mainActor = 'libs/models/main/src/actor.ts';
const budgetActor = 'libs/models/main/src/budgets/actor.ts';
const firstImageCheck = 'apps/ops/src/hosted-image-check.ts';
const hostedImageCheck = 'libs/tools/catalogue/src/hosted/hosted-image-check.ts';

function actorMoves(changeDuringMove = false)
{
  rmSync(join(repository, original));
  const reads = "history(store, 'budget');\n".repeat(9);
  const initial = [
    "import { history } from './event-history.ts';",
    "import { envelope, migrateBudgetDefault } from './budget-migration.ts';",
    "export { BudgetRefused } from './budget-refusal.ts';",
    "export { envelope, migrateBudgetDefault } from './budget-migration.ts';",
    "export { history } from './event-history.ts';",
    reads,
  ].join('\n');
  write(firstActor, initial);
  record(firstActor, 9);
  base = commitBase(repository);

  const prepared = [
    "import { history, envelope } from '@opencrane/event-store';",
    "import { migrateBudgetDefault } from './budget-migration.ts';",
    "export { BudgetRefused } from './budgets/budget-refusal.ts';",
    "export { migrateBudgetDefault } from './budget-migration.ts';",
    reads,
  ].join('\n');
  write(firstActor, prepared);
  const storePaths = {
    exports: {
      './event-history': './src/event-history.ts',
      './model-event': './src/model-event.ts',
    },
  };
  write('libs/event-store/main/package.json', JSON.stringify(storePaths));
  write('libs/event-store/main/src/event-history.ts', 'export function history() { return []; }');
  write('libs/event-store/main/src/model-event.ts', 'export function envelope() { return {}; }');
  commitBase(repository);
  rmSync(join(repository, firstActor));
  write(mainActor, prepared);
  record(mainActor, 9);
  commitBase(repository);

  const refusal = prepared.replace('./budgets/budget-refusal.ts', './budget-refusal.ts');
  const grouped = refusal.replaceAll('./budget-migration.ts', '../budget-migration.ts');
  rmSync(join(repository, mainActor));
  const operation = 'export const charge = 1;\n';
  write(budgetActor, changeDuringMove ? grouped + operation : grouped);
  record(budgetActor, 9);
  commitBase(repository);
  const direct = [
    "import { history } from '@opencrane/event-store/event-history';",
    "import { envelope } from '@opencrane/event-store/model-event';",
  ].join('\n');
  const current = grouped.replace("import { history, envelope } from '@opencrane/event-store';",
    direct);
  write(budgetActor, current + operation);
}

function imageMove(changeDuringMove = false, defect)
{
  rmSync(join(repository, original));
  const scan = 'export type Scan = (store: EventStore) => Promise<void>;';
  const store = "import type { EventStore } from '@opencrane/event-store';";
  const handlers = "import { registerHandler, type Handler, type HandlerRuntime } from '@opencrane/handlers';";
  const imports = [
    "import { isDeepStrictEqual } from 'node:util';",
    'import { getEventDefinition, hostedImageCheckRequestedSchema,',
    "  type EventEnvelope } from '@opencrane/events';",
    store,
    handlers,
    "import { readHostedImageScanAttempt } from '@opencrane/models';",
    "import { readEvents, type EventSource, type Query } from '@opencrane/projections';",
    "import { z } from 'zod';",
  ].join('\n');
  const operation = "function scanImage() { return store.readStream('image', 1); }";
  write(firstImageCheck, [imports, scan, operation].join('\n'));
  record(firstImageCheck);
  base = commitBase(repository);

  write('libs/handlers/main/src/dispatcher/scan.ts', store + '\n' + scan);
  write('libs/handlers/main/src/index.ts', "export type { Scan } from './dispatcher/scan.ts';");
  const shared = imports.replace('HandlerRuntime }', 'HandlerRuntime, type Scan }');
  write(firstImageCheck, shared + '\n' + operation);
  commitBase(repository);
  const local = shared.replace('@opencrane/models', '../index.ts');
  const content = local + '\n' + operation;
  const changed = content + '\nexport const maximum = 2;';
  rmSync(join(repository, firstImageCheck));
  write(hostedImageCheck, changeDuringMove ? changed : content);
  const scanFile = 'libs/handlers/main/src/dispatcher/scan.ts';
  const barrel = 'libs/handlers/main/src/index.ts';
  const declaration = store + '\n' + scan;
  const forwarding = "export type { Scan } from './dispatcher/scan.ts';";
  if (defect === 'wrong type')
    write(scanFile, declaration.replace('Promise<void>', 'Promise<number>'));
  if (defect === 'hidden export')
    write(barrel, '// ' + forwarding);
  record(hostedImageCheck);
  commitBase(repository);
  write(hostedImageCheck, changed);
  if (defect) {
    write(scanFile, declaration);
    write(barrel, forwarding);
  }
}

function permitsLaterActorChanges()
{
  actorMoves();
  const result = check();
  expect(result.status, result.stderr).toBe(0);
}

function refusesCombinedActorChanges()
{
  actorMoves(true);
  const result = check();
  expect(result.stderr).toContain(budgetActor + ': new baseline entry');
}

function permitsLaterImageChanges()
{
  imageMove();
  const result = check();
  expect(result.status, result.stderr).toBe(0);
}

function refusesCombinedImageChanges()
{
  imageMove(true);
  const result = check();
  expect(result.stderr).toContain(hostedImageCheck + ': new baseline entry');
}

test('accepts budget edits only after both actor moves', permitsLaterActorChanges);
test('refuses a budget edit in the actor move', refusesCombinedActorChanges);
test('accepts hosted image edits after moving the scan type and reader', permitsLaterImageChanges);
test('refuses a hosted image edit during the reader move', refusesCombinedImageChanges);

const publicInstaller = 'apps/server/src/integrations/install-worker.ts';
const gatewayInstaller = 'apps/agent-gateway/src/discovery/install-worker.ts';
const installationRead = 'history(store, `mcp-${serverId}`, silo)';

/** Exercise both checks of the same registration before discovery and before sending. */
function installationSource(caller, secondRead = installationRead)
{
  return [
    "import { history } from '@opencrane/event-store';",
    'async function ' + caller + '(store, silo, serverId) {',
    '  await ' + installationRead + ';',
    '  await ' + secondRead + ';',
    '}',
  ].join('\n');
}

/** Prepare a named handler before the move, keeping both reads on the same stream. */
function transferInstallation(prepared, destination)
{
  rmSync(join(repository, original));
  write(publicInstaller, installationSource('installWorker'));
  record(publicInstaller, 2);
  base = commitBase(repository);
  write(publicInstaller, prepared);
  commitBase(repository);
  rmSync(join(repository, publicInstaller));
  write(gatewayInstaller, destination);
  record(gatewayInstaller, 2);
  commitBase(repository);
}

const namedInstaller = installationSource('requestTools');

function permitsInstallationMove()
{
  transferInstallation(namedInstaller, namedInstaller);
  const result = check();
  expect(result.status, result.stderr).toBe(0);
}

function refusesRedirectedRegistration()
{
  const foreignRead = installationRead.replace('serverId', 'otherId');
  const changed = installationSource('requestTools', foreignRead);
  transferInstallation(changed, changed);
  const result = check();
  expect(result.status).toBe(1);
  expect(result.stderr).toContain(gatewayInstaller + ': new baseline entry');
}

function refusesInstallationEdit()
{
  const altered = installationSource('changedDuringMove');
  transferInstallation(namedInstaller, altered);
  const result = check();
  expect(result.status).toBe(1);
  expect(result.stderr).toContain(gatewayInstaller + ': new baseline entry');
}

test('accepts the separate transfer of both registration reads to Agent Gateway', permitsInstallationMove);
test('rejects a different registration stream before the move', refusesRedirectedRegistration);
test('rejects changes to installation logic during the move', refusesInstallationEdit);

const previousInputs = 'apps/ops/src/hosted-image-inputs.ts';
const dispatcherInputs = 'apps/ops/src/dispatcher/hosted-image-inputs.ts';
const platformOwner = '@opencrane/events-tools-registration/platform';
const originalPlatform = "platform: z.enum(['linux/amd64', 'linux/arm64'])";
const registeredPlatform = 'platform: hostedImagePlatformSchema';
const inputSource = [
  "import { z } from 'zod';",
  'const attempt = z.object({ ' + originalPlatform + ' });',
  'function read(store, stream) {',
  '  return store.readStream(stream, 1, performance.now() + 10_000);',
  '}',
].join('\n');

/** Prepare exactly the registration platform import from the earlier cleanup. */
function prepareInputs(owner = platformOwner)
{
  const statement = "import { hostedImagePlatformSchema } from '" + owner + "';";
  const contents = inputSource.replace(originalPlatform, registeredPlatform);
  return statement + '\n' + contents;
}

/** Commit the setup and the file transfer separately, then allow a later edit. */
function transferInputs(prepared, destination)
{
  rmSync(join(repository, original));
  write(previousInputs, inputSource);
  record(previousInputs);
  base = commitBase(repository);
  if (prepared !== inputSource) {
    write(previousInputs, prepared);
    commitBase(repository);
  }
  rmSync(join(repository, previousInputs));
  write(dispatcherInputs, destination);
  record(dispatcherInputs);
  commitBase(repository);
  write(dispatcherInputs, destination.replace('function read(', 'function readInput('));
}

function acceptsSharedPlatform()
{
  const prepared = prepareInputs();
  transferInputs(prepared, prepared);
  const result = check();
  expect(result.status, result.stderr).toBe(0);
}

function refusesAlternatePlatform()
{
  const prepared = prepareInputs('./unreviewed.ts');
  transferInputs(prepared, prepared);
  const result = check();
  expect(result.stderr).toContain(dispatcherInputs + ': new baseline entry');
}

function refusesPlatformDuringMove()
{
  transferInputs(inputSource, prepareInputs());
  const result = check();
  expect(result.stderr).toContain(dispatcherInputs + ': new baseline entry');
}

function refusesOtherPreparation()
{
  const prepared = prepareInputs();
  const changed = prepared.replace('z.object(', 'z.strictObject(');
  transferInputs(changed, changed);
  const result = check();
  expect(result.stderr).toContain(dispatcherInputs + ': new baseline entry');
}

function refusesLaterDeadlineChange()
{
  const prepared = prepareInputs();
  transferInputs(prepared, prepared);
  write(dispatcherInputs, prepared.replace('10_000', '20_000'));
  const result = check();
  expect(result.stderr).toContain(dispatcherInputs + ': new baseline entry');
}

test('checks the registered platform before moving hosted image inputs', acceptsSharedPlatform);
test('rejects a hosted image platform imported from a different owner', refusesAlternatePlatform);
test('rejects changing the hosted image platform during a move', refusesPlatformDuringMove);
test('rejects extra hosted image validation changes before a move', refusesOtherPreparation);
test('rejects a later hosted image read deadline change', refusesLaterDeadlineChange);


/** Keep the first approved image transfer visible after the handler moves to Hosted. */
function relocateImageCheck()
{
  imageMove();
  commitBase(repository);
  const next = 'libs/tools/hosted/registration/src/hosted-image-check.ts';
  const previous = join(repository, hostedImageCheck);
  const source = readFileSync(previous, 'utf8');
  rmSync(previous);
  write(next, source);
  record(next);
  commitBase(repository);
  const result = check();
  expect(result.status, result.stderr).toBe(0);
}

test('follows the original Catalogue image check into Hosted registration', relocateImageCheck);

function moveScannerContractLater()
{
  imageMove();
  const newType = 'libs/tools/catalogue/src/hosted/scan.types.ts';
  const exported = 'export type Scan = (attempt: number) => Promise<void>;';
  write(newType, exported);
  rmSync(join(repository, 'libs/handlers/main/src/dispatcher/scan.ts'));
  write('libs/handlers/main/src/index.ts', 'export {};');
  const result = check();
  expect(result.status, result.stderr).toBe(0);
}

function refuseRestoredScannerType()
{
  imageMove(false, 'wrong type');
  const result = check();
  expect(result.stderr).toContain(hostedImageCheck + ': new baseline entry');
}

function refuseRestoredScannerExport()
{
  imageMove(false, 'hidden export');
  const result = check();
  expect(result.stderr).toContain(hostedImageCheck + ': new baseline entry');
}

test('checks the original scanner type before a later contract move', moveScannerContractLater);
test('a restored scanner type cannot conceal an edit in the transfer', refuseRestoredScannerType);
test('a restored scanner export cannot conceal a missing export', refuseRestoredScannerExport);
