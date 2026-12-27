/** @file Let the packaged readiness probe refuse a missing or invalid lease without printing keys. */

import { readStorageLease } from '@opencrane/files-storage/lease';
import { pathToFileURL } from 'node:url';

/**
 * Report whether the mounted lease is usable without disclosing the reason it was refused.
 * @param {string} path File where the issuer publishes the latest lease.
 * @returns {Promise<boolean>} Whether a client can read the current credentials.
 */
export async function objectLeaseReady(path) {
  try {
    await readStorageLease(path);
    return true;
  } catch {
    return false;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (!await objectLeaseReady('/run/storage/lease.json')) process.exitCode = 1;
}
