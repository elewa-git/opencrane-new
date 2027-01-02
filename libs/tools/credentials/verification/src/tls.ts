/** @file Load the private key check identity mounted for this service alone. */

import { readFile } from 'node:fs/promises';

import type { KeyCheckTls } from './check.types.ts';

/** Fail before opening the socket when any of the three role files is missing. */
export async function keyCheckTls(environment: NodeJS.ProcessEnv): Promise<KeyCheckTls>
{
  const authority = environment['GATEWAY_KEY_CHECK_CA_FILE'];
  const certificate = environment['GATEWAY_KEY_CHECK_CERT_FILE'];
  const privateKey = environment['GATEWAY_KEY_CHECK_KEY_FILE'];
  if (!authority || !certificate || !privateKey)
    throw new Error('Incomplete personal key check identity');

  const ca = await readFile(authority);
  const cert = await readFile(certificate);
  const key = await readFile(privateKey);
  return { ca, cert, key, minVersion: 'TLSv1.3' };
}
