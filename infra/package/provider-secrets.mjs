/** @file Prepare private provider and member key directories before a packaged service starts. */

import { chmod, chown, lstat, mkdir, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { checkMemberKeyFiles } from '@opencrane/projections-conversations-key-custody/custody';

/** Restore owner-only access after a volume remount. Refuse links and unexpected file types. */
async function makePrivate(path, directory, refusal) {
  const details = await lstat(path);
  if (details.isSymbolicLink() || details.isDirectory() !== directory ||
      (!directory && (!details.isFile() || details.nlink !== 1))) {
    throw new Error(refusal);
  }
  if (process.getuid() === 0) {
    await chown(path, 1000, 1000);
  }
  await chmod(path, directory ? 0o700 : 0o600);
}

/** Create a private keys directory without taking ownership of the volume root. */
async function prepareKeys(root, refusal) {
  const directory = join(root, 'keys');
  const directoryOptions = { recursive: true, mode: 0o700 };
  await mkdir(directory, directoryOptions);
  // Keep the volume root group-managed so a remount preserves the private child.
  await makePrivate(directory, true, refusal);
  return directory;
}

/** Verify every member key before starting a process that relies on the mounted volume. */
async function prepareMemberKeys(root) {
  const refusal = 'Key custody must use a private directory and owner-only files';
  const directory = await prepareKeys(root, refusal);
  const owner = process.getuid() === 0 ? 1000 : process.getuid();
  checkMemberKeyFiles(directory, owner);
}

const root = process.argv[2];
if (root === '--directory-only') {
  const roots = process.argv.slice(3);
  if (roots.length === 0) {
    throw new Error('Key custody root is required');
  }
  for (const keyRoot of roots) {
    await prepareMemberKeys(keyRoot);
  }
} else {
  if (!root) {
    throw new Error('Provider custody root is required');
  }
  const refusal = 'Provider custody must contain only private directories and files';
  const directory = await prepareKeys(root, refusal);
  const entries = await readdir(directory);
  for (const entry of entries) {
    const path = join(directory, entry);
    await makePrivate(path, false, refusal);
  }
}
