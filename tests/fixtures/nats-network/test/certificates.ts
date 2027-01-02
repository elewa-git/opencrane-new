/** @file Issue disposable NATS credentials without depending on the installation app. */
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

import { issueCertificate as signCertificate } from '@opencrane/secrets-certificates/issue';

import { certificates as issueCredentials } from '@opencrane/event-store-nats-identity/certificates';

const execute = promisify(execFile);

/** Await the local command so a fixture cannot copy a partly written credential. */
async function openssl(...args: string[]): Promise<void>
{
  await execute('openssl', args);
}

/** Give an isolated test its own authority and user identities. */
export function certificates(directory: string, days?: number)
{
  return issueCredentials(openssl, directory, days);
}

/** Give a test peer a certificate with the supplied identity and allowed uses. */
export function issueCertificate(
  directory: string, name: string, subject: string, extensions?: string, days?: number,
)
{
  const options = { extensions, days };
  return signCertificate(openssl, directory, name, subject, options);
}

let sharedCredentials: Promise<Map<string, Buffer>> | undefined;

/** Read one fresh set into memory and remove the original files before sharing it. */
async function generateSharedCredentials()
{
  const directory = await mkdtemp(join(tmpdir(), 'nats-certificates-'));
  try {
    await certificates(directory);
    const credentials = new Map<string, Buffer>();
    const names = await readdir(directory);
    for (const name of names) {
      const contents = await readFile(join(directory, name));
      credentials.set(name, contents);
    }
    return credentials;
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

/** Copy reusable credentials into files that only this fixture can change or remove. */
export async function sharedCertificates(directory: string)
{
  // Share the pending generation too, so concurrent fixtures only run OpenSSL once.
  sharedCredentials ??= generateSharedCredentials();
  const credentials = await sharedCredentials;
  for (const [name, contents] of credentials) {
    await writeFile(join(directory, name), contents, { mode: 0o600 });
  }
}
