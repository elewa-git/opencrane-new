/** @file Verify a reviewed Server reader through its first move, restoration and final move. */
import { execFileSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, beforeEach, expect, test } from 'vitest';

import { commitBase } from './test/support/git-repository.mjs';
import {
  createRepository, removeRepository, repository, writeBaseline, writeFile,
} from './test/support/stream-repository.mjs';

const example = new URL('./test/support/chat-history.mjs', import.meta.url);
const verifier = fileURLToPath(example);
const source = 'apps/server/src/chat/approvals.ts';
const target = 'apps/server/src/chat/approvals/approvals.ts';
const original = "import { history } from './store.ts';\nhistory(store, subject, deadline);\n";
const checked = original + 'confirmCaller();\n';
const relocated = checked.replace('./store.ts', '../store.ts');
const changed = checked.replace('subject', 'differentSubject');

beforeEach(createRepository);
afterEach(removeRepository);

/** Compare the actual temporary Git history, including uncommitted changes to the new file. */
function check(base, reviewed, previous = source, file = target)
{
  const args = [verifier, base, reviewed, previous, file];
  const options = { cwd: repository, encoding: 'utf8' };
  return execFileSync(process.execPath, args, options);
}

/** Start with one reader and keep a separate copy of its original text for comparison. */
function start(previous = source)
{
  writeFile('original.txt', original);
  writeFile(previous, original);
  writeBaseline({ [previous]: 1 });
  return commitBase(repository);
}

/** Move ownership and its ledger entry together unless the test specifies an invalid entry. */
function transfer(from, to, content, ledger = { [to]: 1 })
{
  rmSync(join(repository, from));
  writeFile(to, content);
  writeBaseline(ledger);
  return commitBase(repository);
}

/** Recreate the earlier move, the separate implementation review and the restoration. */
function prepare()
{
  const base = start();
  transfer(source, target, original);
  writeFile(target, checked);
  commitBase(repository);
  const reviewed = transfer(target, source, checked);
  return { base, reviewed };
}

/** A separate code review can follow a verified transfer without lending the allowance again. */
function acceptsRestored()
{
  const { base, reviewed } = prepare();
  transfer(source, target, relocated);
  writeFile(target, relocated + 'recordReply();\n');
  commitBase(repository);
  const result = check(base, reviewed);
  expect(result).toBe('accepted');
}

/** Reports has one reviewed implementation and no earlier transfer to unwind. */
function acceptsReports()
{
  const previous = 'apps/server/src/chat/reports.ts';
  const file = 'apps/server/src/chat/reports/reports.ts';
  const base = start(previous);
  writeFile(previous, checked);
  const reviewed = commitBase(repository);
  transfer(previous, file, relocated);
  const result = check(base, reviewed, previous, file);
  expect(result).toBe('accepted');
}

test('traces the checked reader through both earlier transfers', acceptsRestored);
test('checks the reviewed report reader without inventing earlier transfers', acceptsReports);

/** Record both locations for one commit even if the duplicate is removed immediately. */
function duplicateAllowance()
{
  writeBaseline({ [source]: 1, [target]: 1 });
  commitBase(repository);
  writeBaseline({ [source]: 1 });
  commitBase(repository);
}

/** A reduction permanently removes the former allowance. */
function reduceAllowance()
{
  writeBaseline({});
  commitBase(repository);
  writeBaseline({ [source]: 1 });
  commitBase(repository);
}

/** A different module cannot occupy the destination while the old reader is active. */
function reuseDestination()
{
  writeFile(target, 'export const unrelated = true;\n');
  commitBase(repository);
  rmSync(join(repository, target));
  commitBase(repository);
}

/** A later exact move cannot validate an unrelated implementation at the destination. */
function overwriteDestination()
{
  writeFile(target, 'export const unrelated = true;\n');
  commitBase(repository);
}

/** The implementation prepared for review cannot change before the recorded move. */
function editPreparation()
{
  writeFile(source, checked + 'removePermission();\n');
  commitBase(repository);
  return relocated + 'removePermission();\n';
}

/** Reject even one commit that temporarily adds a second read. */
function extraRead()
{
  writeFile(source, checked + 'history(store, subject, deadline);\n');
  commitBase(repository);
  writeFile(source, checked);
  commitBase(repository);
}

const invalidPreparation = [
  ['duplicate ledger ownership', duplicateAllowance],
  ['an allowance removed and restored', reduceAllowance],
  ['an unrelated module reusing the destination', reuseDestination],
  ['overwriting an existing module', overwriteDestination],
  ['an unreviewed implementation edit', editPreparation],
  ['a temporary second read', extraRead],
];

/** Check the whole comparison range even when the final two files appear correct. */
function refusesInvalidPreparation(_name, change)
{
  const { base, reviewed } = prepare();
  const moved = change() ?? relocated;
  transfer(source, target, moved);
  const result = check(base, reviewed);
  expect(result).toBe('refused');
}

test.each(invalidPreparation)('refuses %s before the final move', refusesInvalidPreparation);

/** The existing raw read must remain unchanged through the earlier restoration too. */
function refusesHistoricalRedirect()
{
  const base = start();
  transfer(source, target, original);
  writeFile(target, changed);
  commitBase(repository);
  const reviewed = transfer(target, source, changed);
  const moved = changed.replace('./store.ts', '../store.ts');
  transfer(source, target, moved);
  const result = check(base, reviewed);
  expect(result).toBe('refused');
}

/** A changed check in the final transfer needs its own implementation review. */
function refusesEditedMove()
{
  const { base, reviewed } = prepare();
  transfer(source, target, relocated + 'removePermission();\n');
  const result = check(base, reviewed);
  expect(result).toBe('refused');
}

/** The same path cannot lend its count to another reader after the transfer. */
function refusesSecondTransfer()
{
  const { base, reviewed } = prepare();
  transfer(source, target, relocated);
  transfer(target, source, checked);
  transfer(source, target, relocated);
  const result = check(base, reviewed);
  expect(result).toBe('refused');
}

/** A later committed read cannot disappear behind a restored working copy. */
function refusesAdditionalRead()
{
  const { base, reviewed } = prepare();
  transfer(source, target, relocated);
  writeFile(target, relocated + 'history(store, other, deadline);\n');
  commitBase(repository);
  writeFile(target, relocated);
  const result = check(base, reviewed);
  expect(result).toBe('refused');
}

test('refuses a redirected read during the first move', refusesHistoricalRedirect);
test('refuses a code change while moving the reviewed reader', refusesEditedMove);
test('refuses another transfer even when the count returns', refusesSecondTransfer);
test('refuses a second read hidden by the working copy', refusesAdditionalRead);

/** Disallow an edit hidden in the earlier transfer back to Server. */
function refusesEditedRestoration()
{
  const base = start();
  transfer(source, target, original);
  const reviewed = transfer(target, source, checked);
  transfer(source, target, relocated);
  const result = check(base, reviewed);
  expect(result).toBe('refused');
}

/** Do not lend this proof to a sibling module, even for identical reader text. */
function refusesUnlistedReader()
{
  const { base, reviewed } = prepare();
  const other = 'apps/server/src/chat/other/approvals.ts';
  transfer(source, other, relocated);
  const result = check(base, reviewed, source, other);
  expect(result).toBe('refused');
}

/** Include the current file in the check even when the move itself is committed. */
function refusesWorkingTreeChange()
{
  const { base, reviewed } = prepare();
  transfer(source, target, relocated);
  const modified = relocated.replace('deadline', 'Infinity');
  writeFile(target, modified);
  const result = check(base, reviewed);
  expect(result).toBe('refused');
}

/** Require the final source to disappear from the working tree. */
function refusesRestoredSource()
{
  const { base, reviewed } = prepare();
  transfer(source, target, relocated);
  writeFile(source, checked);
  const result = check(base, reviewed);
  expect(result).toBe('refused');
}

test('rejects an edit in the transfer back to Server', refusesEditedRestoration);
test('rejects another folder for the recorded chat reader', refusesUnlistedReader);
test('checks the read deadline in the working tree too', refusesWorkingTreeChange);
test('rejects a copy left in the working tree', refusesRestoredSource);
