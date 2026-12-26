/** @file Prepare a single peer certificate using the installation's private authority. */

import { writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

import type { CertificateSettings, OpenSsl } from './issue.types.ts';

/** Use a one-day certificate when a local fixture omits an explicit lifetime. */
export const testLifetimeDays = 1;

/** Limit a peer to client authentication unless the installer supplies different extensions. */
export const clientExtensions = 'extendedKeyUsage=clientAuth\n';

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
