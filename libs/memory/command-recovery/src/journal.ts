/** @file Keep a private record of an interrupted Memory command until its outcome is known. */
import { closeSync, existsSync, fsyncSync, openSync, readFileSync,
  renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { z } from 'zod';
import { memoryRevisionIdentitySchema } from '@opencrane/events/memory';

/**
 * Keep the stored spellings when recovering a write after a restart.
 * Record an unconfirmed append before sending it so a lost reply cannot trigger a second write.
 */
export const JournalStage = {
  Prepared: 'prepared',
  AwaitingConfirmation: 'unknown',
  Failed: 'failed',
} as const;

export type JournalStage = typeof JournalStage[keyof typeof JournalStage];

const entrySchema = z.strictObject({
  identity: memoryRevisionIdentitySchema,
  principalKind: z.enum(['human', 'agent']).default('human'),
  operation: z.enum(['forget', 'correct']).optional(),
  requester: z.string(),
  commandId: z.string(),
  inputDigest: z.string(),
  appendUntil: z.number().optional(),
  expectedSequence: z.number().int().nonnegative().optional(),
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
    const appendUntil = entry.appendUntil ?? statSync(path).mtimeMs + 2000;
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
