/** @file Check the personal Memory key directory before admitting work and again before use. */
import { lstatSync } from 'node:fs';
import { lstat } from 'node:fs/promises';
import { checkMemberKeyFiles } from '@opencrane/projections-conversations-key-custody/custody';
import { memoryKeys } from '@opencrane/projections-memory-key-custody';
import { LoadedMemoryRefused } from './loaded-memory-refused.ts';

// Check the same private directory and owner-only files that the package prepares.
// Never create a key or change its permissions while admitting a turn.
/** Bind personal work to the owner-only key directory checked at admission. */
export async function personalMemoryReadiness(directory = process.env['MEMORY_KEY_DIRECTORY']?.trim()) {
  if (!directory) {
    throw new LoadedMemoryRefused();
  }
  const keyDirectory = directory;
  const expected = await lstat(keyDirectory);
  /** Refuse a replaced directory or files that no longer meet the access checks. */
  function confirm() {
    const current = lstatSync(keyDirectory);
    if (!current.isDirectory() || current.uid !== process.getuid?.()
      || current.dev !== expected.dev || current.ino !== expected.ino) {
      throw new LoadedMemoryRefused();
    }
    memoryKeys(keyDirectory);
    checkMemberKeyFiles(keyDirectory);
  }
  confirm();
  return { directoryId: `${expected.dev}:${expected.ino}`, confirm };
}
