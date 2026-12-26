/** @file Check that a restart can read earlier journal entries and reject damaged ones. */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { it } from 'vitest';
import { ZodError } from 'zod';

import { commandJournal } from '../src/journal.ts';

/** Keep persisted values independent of the constants that the writer uses. */
const savedStages = ['prepared', 'unknown', 'failed'] as const;
const savedValues = {
  personal: 'person',
  member: 'human',
} as const;
const identity = {
  silo: 'test',
  scopeId: 'a'.repeat(64),
  scopeKind: savedValues.personal,
  ownerId: 'alex',
  memoryId: 'fact',
  revision: 1,
};
const entry = {
  identity, requester: 'alex', commandId: 'remember', inputDigest: 'digest', appendUntil: 500,
};

/** Old files can omit the kind of principal. An interrupted save must still be recoverable. */
function readsSavedStage(stage: typeof savedStages[number])
{
  const directory = mkdtempSync(join(tmpdir(), 'memory-recovery-'));
  try
  {
    const saved = { ...entry, stage };
    const file = join(directory, 'command-example.json');
    writeFileSync(file, JSON.stringify(saved));
    const journal = commandJournal(directory, 'example');
    const expected = { ...saved, principalKind: savedValues.member };
    assert.deepEqual(journal.read(), expected);
    journal.remove();
    assert.equal(journal.read(), null);
  }
  finally
  {
    rmSync(directory, { recursive: true, force: true });
  }
}

/** Never treat a damaged file as proof that it is safe to send a command again. */
function refusesDamagedFile()
{
  const directory = mkdtempSync(join(tmpdir(), 'memory-recovery-'));
  try
  {
    const file = join(directory, 'command-example.json');
    const journal = commandJournal(directory, 'example');
    writeFileSync(file, JSON.stringify({ ...entry, stage: 'sent' }));
    assert.throws(journal.read, ZodError);
    writeFileSync(file, '{');
    assert.throws(journal.read, SyntaxError);
  }
  finally
  {
    rmSync(directory, { recursive: true, force: true });
  }
}

it.each(savedStages)('reads a saved %s attempt', readsSavedStage);
it('refuses an invalid recovery stage or incomplete JSON', refusesDamagedFile);
