/** @file Exercise read transfers across separate commits in temporary Git repositories. */
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, beforeEach, expect, test } from 'vitest';

import { commitBase } from './test/support/git-repository.mjs';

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

function acceptsLaterChanges() {
  move();
  extractType();
  write(moved, reviewed.replace('Find the member.', 'Read the current membership.'));
  const result = check();
  expect(result.status, result.stderr).toBe(0);
}

test('checks the committed move before a later type extraction', acceptsLaterChanges);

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
