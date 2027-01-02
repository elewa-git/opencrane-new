/** @file Keep byte and JSON digests compatible with saved event and installation identities. */
import { createHash } from 'node:crypto';

import type { JsonDigestInput } from './digest.types.ts';

/** Keep receipt prefixes and the algorithm used for the bytes in agreement. */
const digestAlgorithm = 'sha256';

/** Hash UTF-8 text or exactly the supplied bytes and return a lowercase hexadecimal string. */
export function sha256Hex(value: string | Uint8Array): string
{
  const hasher = createHash(digestAlgorithm);
  hasher.update(value);
  return hasher.digest('hex');
}

/** Preserve JSON.stringify order and failures because these hashes identify saved values. */
export function sha256HexOfJson(value: JsonDigestInput): string
{
  const encoded = JSON.stringify(value);
  return sha256Hex(encoded);
}

/** Keep the digest format shared by the collector and deployment reader. */
export function hash(value: string): string
{
  const digest = sha256Hex(value);
  return `${digestAlgorithm}:${digest}`;
}
