/** @file Issue local Server credentials for tests that connect to a Computer. */

import { generateKeyPairSync } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';

import { tokenIssuer } from '@opencrane/auth/tokens';

import { SigningFormat } from '../../../conversations/examples.ts';

const userKeyMode = 0o600;

/** Give each bridge a temporary signing key for the test connection. */
export async function issueTokens(directory: string)
{
  const keyOptions = { namedCurve: 'P-256',
    privateKeyEncoding: { type: SigningFormat.Private, format: 'pem' },
    publicKeyEncoding: { type: SigningFormat.Public, format: 'pem' } } as const;
  const key = generateKeyPairSync('ec', keyOptions);
  const privateKeyPath = `${directory}/key.pem`;
  await writeFile(privateKeyPath, key.privateKey, { mode: userKeyMode });
  const issuerOptions = { privateKeyPath, issuer: 'https://bridge.test/' };
  return tokenIssuer(issuerOptions);
}

/** Load the test issuer and remove its temporary key before the suite starts. */
export async function temporaryIssuer()
{
  const directory = await mkdtemp(`${tmpdir()}/bridge-tools-`);
  try
  {
    return await issueTokens(directory);
  }
  finally
  {
    await rm(directory, { recursive: true, force: true });
  }
}
