/** @file Keep the single departure read and writer tied to the operations moved out of Ops. */
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { commitBase } from './test/support/git-repository.mjs';

const reads = fileURLToPath(new URL('./check-whole-stream-reads.mjs', import.meta.url));
const writers = fileURLToPath(new URL('./check-event-writers.mjs', import.meta.url));
const handler = 'apps/ops/src/departure-cleanup.ts';
const people = 'libs/people/main/src/membership/departure/cleanup.ts';
const computers = 'libs/computers/lifecycle/src/departure.ts';
const exception = '#appendChanges unresolved change.type';
const writerCounts = 'scripts/event-writer-exceptions.json';
const readCounts = 'scripts/whole-stream-reads.json';
const rebuild = {
  'libs/projections/main/src/runner.ts': { count: 0, reason: 'Rebuild projections.' },
  'apps/ops/src/replay.ts': { count: 0, reason: 'Replay events.' },
  'libs/authz/main/src/rebuild.ts': { count: 0, reason: 'Apply access.' },
};
const cleanup = [
  "const categories = ['team'];",
  "const actor = 'worker';",
  'type Change = { type: string; resource: string; data: Record<string, unknown> };',
  "function readHistory(store) { return store.readStream('member', 1, deadline); }",
  'function savedDeparture() { return readHistory(store); }',
  'function cleanupInputs() { return categories; }',
  'function personalAssistants() { return []; }',
  'function grantChanges() { return []; }',
  'function appendChanges(change: Change) { return serverEvent({ type: change.type, data }); }',
  'function cleanupId() { return actor; }',
];
const suspend = [
  'function suspendPersonalComputers() {',
  "  return [{ type: 'computer.lost', data, resource }];",
  '}',
].join('\n');
const receipt = [
  'function requiresPermissionReceipt(data, membership) {',
  "  if (membership?.type !== 'team.member_added') return [];",
  "  if (data.type === 'team.member_removed') return field(data, 'memberId');",
  '}',
].join('\n');
const register = 'function departureCleanupHandler() { return savedDeparture(); }';
const shared = '  actor, type Change, readHistory, savedDeparture, cleanupInputs, personalAssistants,\n' +
  '  grantChanges, appendChanges, cleanupId,\n';
const handlerBody = [
  "import { field } from '@opencrane/computers-lifecycle';",
  "import { suspendPersonalComputers } from '@opencrane/computers-lifecycle/departure';",
  "import {\n" + shared + "} from '@opencrane/people/departure';",
  register, receipt,
].join('\n');
const operations = [
  '/** Check the recorded departure. */',
  ...cleanup,
  'export {\n' + shared + '};',
].join('\n');
const suspension = [
  "import { field, suspendComputer } from './lifecycle.ts';",
  "import { readHistory, appendChanges, cleanupId } from '@opencrane/people/departure';",
  suspend,
  'export { suspendPersonalComputers };',
].join('\n');
let repository;
let base;

function write(file, content) {
  const target = join(repository, file);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, content);
}

function prepare() {
  repository = mkdtempSync(join(tmpdir(), 'departure-check-'));
  execFileSync('git', ['init', '--quiet'], { cwd: repository });
  const docs = 'docs/architecture/';
  write(docs + 'area-map.json', readFileSync(docs + 'area-map.json'));
  write(docs + 'backend-moves.csv', readFileSync(docs + 'backend-moves.csv'));
  const original = [
    "import { field, suspendComputer } from './lifecycle.ts';",
    ...cleanup, register, suspend, receipt,
  ];
  write(handler, original.join('\n'));
  write(readCounts, JSON.stringify({ known: { [handler]: 1 }, rebuild }));
  const previous = { [handler + exception]: 1, [handler + '#suspendPersonalComputers computer.lost']: 1 };
  write(writerCounts, JSON.stringify(previous));
  base = commitBase(repository);
  write(handler, handlerBody);
  write(people, operations);
  write(computers, suspension);
  write(readCounts, JSON.stringify({ known: { [people]: 1 }, rebuild }));
  write(writerCounts, JSON.stringify({ [people + exception]: 1 }));
}

function clearRepository() {
  rmSync(repository, { recursive: true, force: true });
}

beforeEach(prepare);
afterEach(clearRepository);

function runCheck(script) {
  const env = { ...process.env, BASE_SHA: base };
  const args = ['--experimental-strip-types', script];
  return spawnSync(process.execPath, args, { cwd: repository, env, encoding: 'utf8' });
}

function acceptsDepartureMove(script) {
  const result = runCheck(script);
  expect(result.status, result.stderr).toBe(0);
}

test.each([reads, writers])('follows only the original departure read and writer %#',
  acceptsDepartureMove);

const payloadImport = "import type { EventPayload } from '@opencrane/events-definitions/types';";
const typedChange = 'type Change = { type: string; resource: string; data: EventPayload };';
const typedOperations = payloadImport + '\n' + operations.replace(cleanup[2], typedChange);

function acceptsPayloadType(script)
{
  write(people, typedOperations);
  acceptsDepartureMove(script);
}

test.each([reads, writers])('allows the exact checked payload type after the split %#',
  acceptsPayloadType);

function refusesChangedOperation(script, from, to)
{
  write(people, typedOperations);
  rejectsAlteredMove(script, people, from, to);
}

test.each([
  [reads, '1, deadline', '1, Infinity'],
  [writers, 'type: change.type, data', 'type: change.type, data: other'],
  [reads, 'events-definitions/types', 'events-definitions/wrong'],
  [writers, 'import type', 'import'],
  [reads, 'resource: string', 'resource?: string'],
])('still checks the departure operations and the precise type import %#', refusesChangedOperation);

function rejectsAlteredMove(script, file, before, after) {
  const current = readFileSync(join(repository, file), 'utf8');
  expect(current).toContain(before);
  write(file, current.replace(before, after));
  const result = runCheck(script);
  expect(result.status, result.stdout).toBe(1);
  expect(result.stderr).toContain(people);
}

const changes = [
  [reads, people, '1, deadline', '1, Infinity'],
  [writers, people, 'type: change.type, data', 'type: change.type, data: other'],
  [reads, handler, 'return savedDeparture()', 'return true'],
  [writers, computers, 'resource }', 'resource: other }'],
  [reads, handler, 'people/departure', 'people/other'],
  [reads, handler, 'computers-lifecycle/departure', 'computers'],
  [writers, handler, 'computers-lifecycle/departure', 'computers-lifecycle/other'],
  [writers, computers, 'readHistory, appendChanges', 'readHistory, other as appendChanges'],
  [reads, computers, 'field, suspendComputer', 'field, field, suspendComputer'],
  [writers, people, 'type Change,', 'Change,'],
  [reads, handler, register, register + '\n' + cleanup[4]],
  [writers, computers, suspend, ''],
];

test.each(changes)('rejects a change during the departure move %#', rejectsAlteredMove);

function rejectsRetainedRead() {
  write(handler, handlerBody + '\n' + cleanup[3]);
  write(readCounts, JSON.stringify({ known: { [people]: 1, [handler]: 1 }, rebuild }));
  const result = runCheck(reads);
  expect(result.status).toBe(1);
  expect(result.stderr).toContain(people);
}

test('cannot count the same read in Ops and People', rejectsRetainedRead);

function rejectsDifferentWriter() {
  write(people, operations.replace('function appendChanges', 'function replacement'));
  const site = people + '#replacement unresolved change.type';
  write(writerCounts, JSON.stringify({ [site]: 1 }));
  const result = runCheck(writers);
  expect(result.status).toBe(1);
  expect(result.stderr).toContain(site + ' rose from 0 to 1');
}

test('cannot lend the departure writer allowance to a renamed operation', rejectsDifferentWriter);

const oldCondition = "if (membership?.type !== 'team.member_added') return [];";
const namedCondition = 'if (membership?.type !== TeamMembershipEvent.Added) {\n    return [];\n  }';
const namedCheck = handlerBody.replace(oldCondition, namedCondition);
const namedHandler = [
  "import { TeamMembershipEvent } from '@opencrane/events-people-membership';",
  namedCheck.replace("'team.member_removed'", 'TeamMembershipEvent.Removed'),
].join('\n');

function permitsLaterNames(script)
{
  commitBase(repository);
  write(handler, namedHandler);
  commitBase(repository);
  acceptsDepartureMove(script);
}

test.each([reads, writers])('checks the original split before later team names %#', permitsLaterNames);

function refusesCombinedMove(script)
{
  write(handler, namedHandler);
  commitBase(repository);
  const result = runCheck(script);
  expect(result.status).toBe(1);
  expect(result.stderr).toContain(people);
}

test.each([reads, writers])('rejects a team rewrite in the move itself %#', refusesCombinedMove);

function refusesTemporaryEdit(script, from, to)
{
  commitBase(repository);
  write(people, operations.replace(from, to));
  commitBase(repository);
  write(people, operations);
  commitBase(repository);
  const result = runCheck(script);
  expect(result.status).toBe(1);
  expect(result.stderr).toContain(people);
}

test.each([
  [reads, '1, deadline', '1, Infinity'],
  [writers, 'type: change.type, data', 'type: change.type, data: other'],
])('rejects a temporary operation change even after repair %#', refusesTemporaryEdit);

function refusesAlteredNames(script, from, to)
{
  commitBase(repository);
  write(handler, namedHandler);
  rejectsAlteredMove(script, handler, from, to);
}

test.each([
  [reads, 'TeamMembershipEvent.Added', 'TeamMembershipEvent.Removed'],
  [writers, 'TeamMembershipEvent.Removed', 'TeamMembershipEvent.Added'],
  [reads, 'events-people-membership', 'another-library'],
  [writers, 'savedDeparture()', 'true'],
])('still checks team meaning, imports and delegation after the split %#', refusesAlteredNames);

function refusesSpareAllowance(script, ledger, altered)
{
  commitBase(repository);
  const saved = readFileSync(join(repository, ledger), 'utf8');
  write(ledger, JSON.stringify(altered));
  commitBase(repository);
  write(ledger, saved);
  commitBase(repository);
  const result = runCheck(script);
  expect(result.status).toBe(1);
  expect(result.stderr).toContain(people);
}

test.each([
  [reads, readCounts, { known: { [people]: 1, [handler]: 1 }, rebuild }],
  [writers, writerCounts, { [people + exception]: 2 }],
])('rejects a spare allowance even if only the ledger changed %#', refusesSpareAllowance);
