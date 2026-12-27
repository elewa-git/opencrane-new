/** @file Keep a private record of an interrupted Memory command until its outcome is known. */
import { closeSync, existsSync, fsyncSync, openSync, readFileSync,
  renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { z } from 'zod';

import { memoryRevisionIdentitySchema } from '@opencrane/events-memory-records';
import { PrincipalKind } from '@opencrane/events-envelope';
import { MemoryChangeOperation } from '@opencrane/protocol-memory-receipts/values';

import { JournalStage } from './command-history.types.ts';

// A file that predates appendUntil used the original two-second write window.
const legacyAppendWindowMs = 2_000;

const writers = z.enum([PrincipalKind.Human, PrincipalKind.Agent]);
const operations = z.enum([MemoryChangeOperation.Forget, MemoryChangeOperation.Correct]);
const appendDeadline = z.number();
const position = z.number();
const integerPosition = position.int();
const streamPosition = integerPosition.nonnegative();

/** Keep early attempts readable when the caller did not yet save its kind or deadline. */
const entrySchema = z.strictObject({
  identity: memoryRevisionIdentitySchema,
  principalKind: writers.default(PrincipalKind.Human),
  operation: operations.optional(),
  requester: z.string(),
  commandId: z.string(),
  inputDigest: z.string(),
  appendUntil: appendDeadline.optional(),
  expectedSequence: streamPosition.optional(),
  stage: z.enum(JournalStage),
});

/** A saved attempt needs the same identity and digest on every retry. */
type JournalEntry = z.infer<typeof entrySchema>;

/** Wait for the journal file or its directory entry to reach storage. */
function sync(path: string)
{
  const descriptor = openSync(path, 'r');
  try {
    fsyncSync(descriptor);
  } finally {
    closeSync(descriptor);
  }
}

/** Keep one recovery record for a command whose outcome may still be uncertain. */
export function commandJournal(directory: string, reference: string)
{
  const path = `${directory}/command-${reference}.json`;
  /** Use the file time to recover the deadline for records written by older versions. */
  function read()
  {
    if (!existsSync(path))
      return null;
    const text = readFileSync(path, 'utf8');
    const entry = entrySchema.parse(JSON.parse(text));
    const appendUntil = entry.appendUntil ?? statSync(path).mtimeMs + legacyAppendWindowMs;
    return { ...entry, appendUntil };
  }

  /** Finish writing the private file before replacing the previous recovery record. */
  function save(entry: JournalEntry)
  {
    const pending = `${path}-pending`;
    writeFileSync(pending, JSON.stringify(entry), { mode: 0o600 });
    sync(pending);
    renameSync(pending, path);
    sync(directory);
  }

  /** Clear both names after resolving the command. */
  function remove()
  {
    rmSync(path, { force: true });
    rmSync(`${path}-pending`, { force: true });
    sync(directory);
  }

  return { read, save, remove };
}
