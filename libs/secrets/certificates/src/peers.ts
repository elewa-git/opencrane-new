/** @file Check the validity and permitted use of one service certificate. */
import assert from 'node:assert/strict';
import { X509Certificate } from 'node:crypto';
import { constants } from 'node:fs';
import { open } from 'node:fs/promises';

/** Require a certificate issued only to the caller of a private service. */
export const clientAuthentication = '1.3.6.1.5.5.7.3.2';

/** Require a certificate issued only to the listener of a private service. */
export const serverAuthentication = '1.3.6.1.5.5.7.3.1';

/** Refuse expired credentials and additional trust roots or leaves in either PEM file. */
export function certificate(bytes: Buffer, subject: string, refusal: string)
{
  const result = new X509Certificate(bytes);
  const now = Date.now();
  if (result.subject !== subject || result.toString() !== bytes.toString() ||
      now < result.validFromDate.getTime() || now >= result.validToDate.getTime())
    throw new Error(refusal);
  return result;
}

/** Require a non-issuer certificate restricted to exactly the intended TLS use. */
export function correctPeer(leaf: X509Certificate, role: string, expectedUsage: string)
{
  return !leaf.ca && leaf.subject === role &&
    leaf.keyUsage?.length === 1 && leaf.keyUsage[0] === expectedUsage;
}

/** Create staged role files with read and write access only for the installer. */
export const privateMode = 0o600;

/** Compare only user, group and other permission bits on installer files and directories. */
export const permissions = 0o777;

/** Keep each certificate and key within the installation file limit. */
const maxPemBytes = 16 * 1024;

/** Refuse invalid installer credentials without disclosing file names or private data. */
export const refused = 'Invalid private key check credentials';

/** Refuse a symlink, shared key or oversized substitute before reading any credential bytes. */
export async function privateFile(path: string)
{
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try
  {
    const details = await file.stat();
    assert(details.isFile() && details.nlink === 1 && details.uid === process.getuid!(), refused);
    assert((details.mode & permissions) === privateMode && details.size <= maxPemBytes, refused);
    return await file.readFile();
  }
  finally
  {
    await file.close();
  }
}
