/** @file Keep byte and JSON digests compatible with saved event and installation identities. */
import { createHash } from 'node:crypto';

import type { JsonDigestInput } from './digest.types.ts';

/** Hash UTF-8 text or exactly the supplied bytes and return a lowercase hexadecimal string. */
export function sha256Hex(value: string | Uint8Array): string {
  const hash = createHash('sha256');
  hash.update(value);
  return hash.digest('hex');
}

/** Preserve JSON.stringify order and failures because these hashes identify saved values. */
export function sha256HexOfJson(value: JsonDigestInput): string {
  return sha256Hex(JSON.stringify(value));
}

/** Keep the digest format shared by the collector and deployment reader. */
export function hash(value: string): string {
  const hasher = createHash('sha256');
  hasher.update(value);
  return `sha256:${hasher.digest('hex')}`;
}
