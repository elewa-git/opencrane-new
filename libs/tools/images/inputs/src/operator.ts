/** @file Open operator settings for the requested silo and check the private scanner endpoint. */
import { readFile, stat } from 'node:fs/promises';

import { sha256Hex as hash } from '@opencrane/events/digest';
import { configurationSchema } from '@opencrane/tools-images-contracts/settings';
import type { Configuration } from '@opencrane/tools-images-contracts/settings/types';

/** Keep private file names, addresses and settings out of job failures. */
const refusal = 'Trusted image inputs unavailable';

/** Reject invalid input without including private settings in the error. */
function requireInput(condition: string | boolean | undefined): asserts condition {
  if (!condition) throw new Error(refusal);
}

/** Load the operator settings and remember the file digest for later checks. */
async function configuration(path: string, silo: string) {
  const bytes = await readFile(path);
  let parsed: Configuration;
  try {
    const raw: unknown = JSON.parse(bytes.toString());
    parsed = configurationSchema.parse(raw);
  } catch {
    throw new Error(refusal);
  }
  requireInput(parsed.silo === silo);
  return { parsed, digest: hash(bytes) };
}

/** Check the scanner address and local credentials before preparing the image. */
async function scannerReady(config: Configuration) {
  const endpoint = new URL(config.scanner.url);
  requireInput(endpoint.protocol === 'https:' && !endpoint.username && !endpoint.password &&
    !endpoint.search && !endpoint.hash && endpoint.pathname === '/scan/image-part');
  const ca = await stat(config.scanner.caFile);
  const signingKey = await stat(config.scanner.privateKeyPath);
  requireInput(ca.isFile() && signingKey.isFile());
}

export { refusal, requireInput, configuration, scannerReady };
