/** @file Issue a short-lived Computer pass for an isolated image test. */
import { generateKeyPairSync } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { tokenIssuer } from '@opencrane/auth/tokens';

/** Match the private key format read by the installation's token issuer. */
const issuerKeyFormat = 'pkcs8';

/** Issue one pass and discard its temporary signing key before delivering the public verifier. */
export async function probeCredential()
{
  const directory = await mkdtemp(join(tmpdir(), 'computer-probe-'));
  try
  {
    const privateKeyPath = join(directory, 'issuer.pem');
    const keyOptions = { namedCurve: 'P-256' };
    const pair = generateKeyPairSync('ec', keyOptions);
    const encoding = { type: issuerKeyFormat, format: 'pem' } as const;
    const privateKey = pair.privateKey.export(encoding);
    const permissions = { mode: 0o600, flag: 'wx' };
    await writeFile(privateKeyPath, privateKey, permissions);
    const options = { privateKeyPath, issuer: 'fixture' };
    const issuer = await tokenIssuer(options);
    const verifier = issuer.jwks.keys[0];
    if (!verifier)
      throw new Error('The test issuer has no public key');
    const identity = {
      silo: 'test', computerId: 'probe-computer', assistantId: 'probe', generation: 1,
    };
    const credential = await issuer.computer(identity);
    return { ...credential, verifier };
  }
  finally
  {
    await rm(directory, { recursive: true, force: true });
  }
}
