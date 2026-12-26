/** @file Issue short-lived credentials and pass them to the test Computer over standard input. */

import { spawn, type SpawnOptionsWithStdioTuple } from 'node:child_process';
import { createPrivateKey, generateKeyPairSync, randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { tokenIssuer } from '@opencrane/auth/tokens';
import type { InstallationCredential } from './upload-computer.types.ts';

const credentialLifetimeSeconds = 600;
const issuerName = 'fixture';
const privateEncoding = 'pkcs8';
const publicEncoding = 'spki';
const keyFormat = 'pem';

/** Give each Computer test its own issuer and a private key for rejection checks. */
export async function computerIssuer(directory: string)
{
  const keyOptions = {
    namedCurve: 'P-256',
    privateKeyEncoding: { type: privateEncoding, format: keyFormat },
    publicKeyEncoding: { type: publicEncoding, format: keyFormat },
  } as const;
  const key = generateKeyPairSync('ec', keyOptions);
  const privateKeyPath = `${directory}/key`;
  const permissions = { mode: 0o600 };
  await writeFile(privateKeyPath, key.privateKey, permissions);
  const signingKey = createPrivateKey(key.privateKey);
  const exportOptions = { format: 'jwk' } as const;
  const privateVerifier = signingKey.export(exportOptions);

  /** Reissue for the same Computer generation with the requested identifier and expiry. */
  async function issue(tokenId = `token:${randomUUID()}`, lifetime = credentialLifetimeSeconds)
  {
    const options = { privateKeyPath, issuer: issuerName, computerTtlSeconds: lifetime };
    const issuer = await tokenIssuer(options);
    const identity = {
      silo: 'test',
      computerId: 'computer',
      assistantId: 'assistant',
      generation: 1,
      tokenId,
    };
    const credential = await issuer.computer(identity);
    return { ...credential, verifier: issuer.jwks.keys[0] };
  }

  return { issue, privateVerifier };
}

/** Let the installer exit code report rejection when it closes its input early. */
function ignoreClosedInput()
{
  // The test checks the child process outcome below.
}

/** Run the same credential installer as the image and fail on a refused token. */
export async function installCredential(
  container: string,
  token: InstallationCredential,
  uid: number,
)
{
  const args = [
    'exec', '-i', '--user', String(uid), container,
    '/usr/bin/env', '-u', 'NODE_OPTIONS', '/usr/local/bin/node', '--disable-sigusr1',
    '--experimental-strip-types', '/app/src/install-credential.ts',
  ];
  const options: SpawnOptionsWithStdioTuple<'pipe', 'ignore', 'ignore'> = {
    stdio: ['pipe', 'ignore', 'ignore'],
  };
  const child = spawn('docker', args, options);
  const exit = Promise.withResolvers<number | null>();
  child.once('error', exit.reject);
  child.once('exit', exit.resolve);
  child.stdin.on('error', ignoreClosedInput);
  child.stdin.end(JSON.stringify(token));
  const code = await exit.promise;
  if (code !== 0)
    throw new Error('Test credential refused');
}
