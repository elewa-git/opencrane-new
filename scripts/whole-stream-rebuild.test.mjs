/** @file Keep rebuild allowances tied to an unchanged move and identical reads in every commit. */
import { rmSync } from 'node:fs';
import { join } from 'node:path';

import { afterEach, beforeEach, expect, test } from 'vitest';
import { commitBase } from './test/support/git-repository.mjs';
import {
  createRepository, rebuild, removeRepository, repository, runCheck, writeBaseline, writeFile,
} from './test/support/stream-repository.mjs';

beforeEach(createRepository);
afterEach(removeRepository);

const previous = 'libs/projections/src/runner.ts';
const file = 'libs/projections/main/src/runner.ts';
const read = 'readEvents(source, 1, head);\n';
const original = read + "throw new Error('missing event');\n";
const named = "const message = 'missing event';\n" + read + 'throw new Error(message);\n';

/** Move one reader and record the exact point when its allowance changed hands. */
function moveReader(source = original, lateLedger = false)
{
  const entries = structuredClone(rebuild);
  entries[previous].count = 1;
  writeFile(previous, original);
  writeBaseline({}, entries);
  const base = commitBase(repository);

  rmSync(join(repository, previous));
  writeFile(file, source);
  if (lateLedger)
    commitBase(repository);
  entries[file] = entries[previous];
  delete entries[previous];
  writeBaseline({}, entries);
  commitBase(repository);
  return base;
}

/** A separate naming change must leave the exact same replay call at each revision. */
function permitsLaterEdit()
{
  const base = moveReader();
  writeFile(file, named);
  commitBase(repository);
  const result = runCheck(base);
  expect(result.status, result.stderr).toBe(0);
  expect(result.stdout).toContain('known: 0; rebuild: 1');
}

test('accepts a named message committed after an unchanged rebuild move', permitsLaterEdit);

/** Restore the original file to ensure the comparison uses every version on the branch. */
function rejectsInvalidHistory(change)
{
  const source = change === 'edit during move' ? named : original;
  const base = moveReader(source, change === 'late ledger');
  if (change === 'other source')
    writeFile(file, original.replace('source', 'otherSource'));
  if (change === 'extra read')
    writeFile(file, read + original);
  if (change === 'restored old path')
    writeFile(previous, original);
  if (change === 'other source' || change === 'extra read' || change === 'restored old path')
    commitBase(repository);
  if (change === 'restored old path')
    rmSync(join(repository, previous));
  writeFile(file, original);
  if (change !== 'late ledger')
    commitBase(repository);
  const result = runCheck(base);
  expect(result.status).toBe(1);
  expect(result.stderr).toContain(file);
}

test.each(['edit during move', 'other source', 'extra read', 'late ledger', 'restored old path'])(
  'refuses an invalid rebuild history after the original file returns (%s)', rejectsInvalidHistory,
);

/** Compare the current edit against the last commit as well as the recorded move. */
function rejectsChangedWorkingCopy()
{
  const base = moveReader();
  writeFile(file, named.replace('source', 'differentSource'));
  const result = runCheck(base);
  expect(result.status).toBe(1);
  expect(result.stderr).toContain(file);
}

test('refuses changed read arguments in the working copy', rejectsChangedWorkingCopy);
