/** @file Specify the NATS identities, file paths and certificate requests used during setup. */
import { writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

import { nkeys } from '@nats-io/transport-node';

import {
  clientExtensions, issueCertificate, testLifetimeDays,
} from '@opencrane/secrets-certificates/issue';
import type { OpenSsl } from '@opencrane/secrets-certificates/issue.types';

const server = 'server';
// The final identity has a signed certificate but no NATS permissions. It tests refusals.
const identities = [server, 'command', 'projection', 'dispatcher', 'computer', 'gateway', 'unknown'];
const serverExtensions =
  'subjectAltName=IP:127.0.0.1,DNS:localhost\nextendedKeyUsage=serverAuth\n';

const userKey = /^U[A-Z2-7]{55}$/u;
const invalidKey = 'Expected a public NATS user key';

/** Require a user key with a valid NKey checksum. Never accept a seed or account key. */
export function requirePublicUser(value: string)
{
  if (!userKey.test(value))
    throw new Error(invalidKey);
  const user = nkeys.fromPublic(value);
  user.clear();
}

/** Create a fresh CA and short-lived credentials in the caller's private directory. */
export async function certificates(openssl: OpenSsl, directory: string, days = testLifetimeDays)
{
  const certificateDirectory = resolve(directory);
  await openssl('req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:P-256',
    '-nodes', '-keyout', join(certificateDirectory, 'ca.key'),
    '-out', join(certificateDirectory, 'ca.crt'),
    '-days', String(days), '-subj', '/CN=test-ca');
  for (const identity of identities)
  {
    const user = nkeys.createUser();
    await writeFile(join(certificateDirectory, `${identity}.seed`), user.getSeed(),
      { mode: 0o600 });
    await writeFile(join(certificateDirectory, `${identity}.pub`), user.getPublicKey());
    user.clear();
    const extensions = identity === server ? serverExtensions : clientExtensions;
    const options = { extensions, days };
    await issueCertificate(openssl, certificateDirectory, identity, `/CN=${identity}`, options);
  }
}
