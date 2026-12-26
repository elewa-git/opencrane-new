/** @file Prove the two earlier Routines edits are separate from the recorded reader moves. */
import { rmSync } from 'node:fs';
import { join } from 'node:path';

import { afterEach, beforeEach, expect, test } from 'vitest';

import { commitBase } from './test/support/git-repository.mjs';
import {
  createRepository, removeRepository, repository, runCheck, writeBaseline, writeFile,
} from './test/support/stream-repository.mjs';

const server = 'apps/server/src/';
const originalRelease = 'type Release = z.infer<typeof companyCredentialReleaseSchema>;';
const importedRelease = 'import type { CompanyCredentialRelease as Release } ' +
  "from '@opencrane/events-tools-credentials/types';";
const readSubject = 'history(store, subject, silo, deadline);';
const success = {
  origin: server + 'routine-success.ts',
  target: server + 'routines/recovery/routine-success.ts',
  count: 1,
  before: originalRelease + '\n\n' + readSubject,
  prepared: importedRelease + '\n\n' + readSubject,
};

const preflightReads = [
  'history(store, teamSubject, silo, deadline);',
  readSubject,
  'history(store, selectionSubject, silo, deadline);',
  'history(store, serverSubject, silo, deadline);',
];
const originalDigest = `function destinationDigest(rows: StoredEvent[]) {
  function isRegistration(row: StoredEvent) {
    return row.event.type === 'mcp.server_registered';
  }
  const data = rows.findLast(isRegistration)?.event.data;
  if (data.kind !== 'remote' || typeof data.locator !== 'string') refuse();
  return new URL(data.locator).origin;
}`;
const reviewedDigest = `function destinationDigest(rows: StoredEvent[])
{
  function isRegistration(row: StoredEvent)
  {
    return row.event.type === 'mcp.server_registered';
  }
  const data = rows.findLast(isRegistration)?.event.data;
  if (data['kind'] !== 'remote' || typeof data['locator'] !== 'string')
    refuse();
  return new URL(data['locator']).origin;
}`;
const preflight = {
  origin: server + 'routine-company-preflight.ts',
  target: server + 'routines/restrictions/routine-company-preflight.ts',
  count: 4,
  before: [originalDigest, ...preflightReads].join('\n'),
  prepared: [reviewedDigest, ...preflightReads].join('\n'),
};

beforeEach(createRepository);
afterEach(removeRepository);

/** Include an actual import in both versions and keep every read in its original order. */
function record(file, content, count)
{
  const reader = "import { history } from '@opencrane/event-store/event-history';\n";
  writeFile(file, reader + content + '\n');
  writeBaseline({ [file]: count });
  return commitBase(repository);
}

/** Verify the committed preparation and the following file move as distinct operations. */
function transfer(reader, change = {})
{
  const { origin, target, before, prepared, count } = reader;
  const base = record(origin, before, count);
  if (change.reuse)
  {
    rmSync(join(repository, origin));
    commitBase(repository);
    writeFile(origin, 'export const unrelated = true;\n');
    commitBase(repository);
  }
  if (change.transient)
    record(origin, change.transient, count);
  if (change.reduced)
    writeReduction(origin, count);
  const revision = change.content ?? prepared;
  if (!change.combined)
    record(origin, revision, count);
  rmSync(join(repository, origin));
  record(change.target ?? target, revision, count);
  return runCheck(base);
}

/** A later move cannot restore a read allowance that was already removed. */
function writeReduction(origin, count)
{
  writeBaseline({ [origin]: count - 1 });
  commitBase(repository);
}

/** Require the diagnostic for a new reader rather than accepting unrelated failures. */
function refused(result, target)
{
  expect(result.status, result.stderr).toBe(1);
  expect(result.stderr).toContain(target + ': new baseline entry');
}

/** Accept the earlier index notation and the import of the existing type on their own paths. */
function acceptsPreparation(reader)
{
  const result = transfer(reader);
  expect(result.status, result.stderr).toBe(0);
}
test.each([success, preflight])('accepts the reviewed edits before moving $origin', acceptsPreparation);

/** Replacing the type with the same name from another package is a different edit. */
function refusesOtherType()
{
  const content = success.prepared.replace('events-tools-credentials/types', 'other/types');
  const change = { content: '// ' + importedRelease + '\n' + content };
  refused(transfer(success, change), success.target);
}
test('rejects a lookalike credential import even when a comment contains the right one',
  refusesOtherType);

/** A changed check near the indexed fields must not be mistaken for the reviewed edit. */
function refusesOtherField()
{
  const content = preflight.prepared.replace("['kind']", "['protocol']");
  const change = { content };
  refused(transfer(preflight, change), preflight.target);
}
test('rejects changing the checked field before transferring the reader', refusesOtherField);

/** The same count cannot justify a different destination, even for the same module. */
function refusesOtherPath(reader)
{
  const change = { target: server + 'routines/another.ts' };
  refused(transfer(reader, change), change.target);
}
test.each([success, preflight])('rejects an unrelated destination for $origin', refusesOtherPath);

/** The recorded move must copy its immediate parent without changing code. */
function refusesCombinedMove(reader)
{
  const change = { combined: true };
  refused(transfer(reader, change), reader.target);
}
test.each([success, preflight])('separates preparation from relocation of $origin',
  refusesCombinedMove);

/** Every version between the base and the move must read the same subject. */
function refusesTemporaryCall(reader)
{
  const change = { transient: reader.before.replace(readSubject, 'history(store, different);') };
  refused(transfer(reader, change), reader.target);
}
test.each([success, preflight])('rejects an earlier change of subject in $origin',
  refusesTemporaryCall);

/** Restoring the reviewed source cannot erase a temporary extra read. */
function refusesExtraRead(reader)
{
  const change = { transient: reader.before + '\n' + readSubject };
  refused(transfer(reader, change), reader.target);
}
test.each([success, preflight])('rejects temporary extra reads in $origin', refusesExtraRead);

/** Follow every ledger revision even when neither reader changed in the same commit. */
function refusesRaisedAllowance(reader)
{
  const change = { reduced: true };
  refused(transfer(reader, change), reader.target);
}
test.each([success, preflight])('rejects reinstating the old allowance of $origin',
  refusesRaisedAllowance);

/** An earlier unrelated module must not be able to lend its history to either reader. */
function refusesReusedOrigin(reader)
{
  const change = { reuse: true };
  refused(transfer(reader, change), reader.target);
}
test.each([success, preflight])('rejects reuse of the original path of $origin',
  refusesReusedOrigin);
