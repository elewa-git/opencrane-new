/** @file Open operator settings for the requested silo and check the private scanner endpoint. */
import { readFile, stat } from 'node:fs/promises';

import { sha256Hex as hash } from '@opencrane/events/digest';
import { configurationSchema } from '@opencrane/tools-images-contracts/settings';
import type { Configuration } from '@opencrane/tools-images-contracts/settings/types';

/** Keep private file names, addresses and settings out of job failures. */
export const refusal = 'Trusted image inputs unavailable';

const scannerProtocol = 'https:';
const scannerRoute = '/scan/image-part';

/** Reject invalid input without including private settings in the error. */
export function requireInput(condition: string | boolean | undefined): asserts condition
{
  if (!condition)
    throw new Error(refusal);
}

/** Load the operator settings and remember the file digest for later checks. */
export async function configuration(path: string, silo: string)
{
  const bytes = await readFile(path);
  let parsed: Configuration;
  try
  {
    const text = bytes.toString();
    parsed = configurationSchema.parse(JSON.parse(text));
  }
  catch
  {
    throw new Error(refusal);
  }
  requireInput(parsed.silo === silo);
  return { parsed, digest: hash(bytes) };
}

/** Check the scanner address and local credentials before preparing the image. */
export async function scannerReady(config: Configuration)
{
  const endpoint = new URL(config.scanner.url);
  requireInput(endpoint.protocol === scannerProtocol && !endpoint.username && !endpoint.password &&
    !endpoint.search && !endpoint.hash && endpoint.pathname === scannerRoute);
  const ca = await stat(config.scanner.caFile);
  const signingKey = await stat(config.scanner.privateKeyPath);
  requireInput(ca.isFile() && signingKey.isFile());
}
