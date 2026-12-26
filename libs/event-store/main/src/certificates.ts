/** @file Specify the NATS identities, file paths and certificate requests used during setup. */
import { writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

import { nkeys } from '@nats-io/transport-node';

type OpenSsl = (...args: string[]) => Promise<void>;

/** Keep a peer's alternative names and lifetime with its signing request. */
interface CertificateSettings
{
  /** Give a peer only the roles and alternative names its connection needs. */
  extensions?: string | undefined;
  /** Use a short lifetime unless the installer explicitly requests more days. */
  days?: number | undefined;
}

const testLifetimeDays = 1;
const server = 'server';
// The final identity has a signed certificate but no NATS permissions. It tests refusals.
const identities = [server, 'command', 'projection', 'dispatcher', 'computer', 'gateway', 'unknown'];
const clientExtensions = 'extendedKeyUsage=clientAuth\n';
const serverExtensions =
  'subjectAltName=IP:127.0.0.1,DNS:localhost\nextendedKeyUsage=serverAuth\n';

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

/** Sign one certificate using the existing authority in the caller's private directory. */
export async function issueCertificate(
  openssl: OpenSsl,
  directory: string,
  name: string,
  subject: string,
  options: CertificateSettings = {},
)
{
  const { extensions = clientExtensions, days = testLifetimeDays } = options;
  const certificateDirectory = resolve(directory);
  await openssl('req', '-new', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:P-256',
    '-nodes', '-keyout', join(certificateDirectory, `${name}.key`),
    '-out', join(certificateDirectory, `${name}.csr`), '-subj', subject);
  await writeFile(join(certificateDirectory, `${name}.ext`), extensions);
  await openssl('x509', '-req', '-in', join(certificateDirectory, `${name}.csr`),
    '-CA', join(certificateDirectory, 'ca.crt'),
    '-CAkey', join(certificateDirectory, 'ca.key'),
    '-CAcreateserial', '-out', join(certificateDirectory, `${name}.crt`),
    '-days', String(days), '-extfile', join(certificateDirectory, `${name}.ext`));
}
