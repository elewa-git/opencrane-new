/** @file Check that a restart can read earlier journal entries and reject damaged ones. */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { ZodError } from 'zod';
import { commandJournal } from '../src/journal.ts';

// Keep persisted values independent of the constants that the writer uses.
const identity = {
  silo: 'test',
  scopeId: 'a'.repeat(64),
  scopeKind: 'person',
  ownerId: 'alex',
  memoryId: 'fact',
  revision: 1,
};
const entry = {
  identity, requester: 'alex', commandId: 'remember', inputDigest: 'digest', appendUntil: 500,
};

/** Old files can omit the kind of principal. An interrupted save must still be recoverable. */
function readsSavedStage(stage: string)
{
  const directory = mkdtempSync(join(tmpdir(), 'memory-recovery-'));
  try
  {
    const saved = { ...entry, stage };
    const file = join(directory, 'command-example.json');
    writeFileSync(file, JSON.stringify(saved));
    const journal = commandJournal(directory, 'example');
    expect(journal.read()).toEqual({ ...saved, principalKind: 'human' });
    journal.remove();
    expect(journal.read()).toBeNull();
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
    expect(journal.read).toThrow(ZodError);
    writeFileSync(file, '{');
    expect(journal.read).toThrow(SyntaxError);
  }
  finally
  {
    rmSync(directory, { recursive: true, force: true });
  }
}

it.each(['prepared', 'unknown', 'failed'])('reads a saved %s attempt', readsSavedStage);
it('refuses an invalid recovery stage or incomplete JSON', refusesDamagedFile);
