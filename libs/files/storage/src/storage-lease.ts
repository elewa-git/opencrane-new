/** @file Check the current MinIO lease before a client uses it or a probe reports it ready. */

import { readFile } from 'node:fs/promises';
import { z } from 'zod';

/** Refuse a file that grants access beyond one 15-minute MinIO session. */
const maximumLifetimeMs = 900_000;
const credentialText = z.string();
const requiredCredential = credentialText.min(1);

const storageLease = z.object({
  accessKey: requiredCredential,
  secretKey: requiredCredential,
  sessionToken: requiredCredential,
  expiresAt: z.int(),
});

/** Read the latest lease on every request so callers can use renewed credentials immediately. */
export async function readStorageLease(path: string)
{
  const content = await readFile(path, 'utf8');
  const lease = storageLease.parse(JSON.parse(content));
  const now = Date.now();
  if (lease.expiresAt <= now || lease.expiresAt > now + maximumLifetimeMs) {
    throw new Error('Storage lease expired or overlong');
  }
  return lease;
}
