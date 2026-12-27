/** @file Check the validity and permitted use of one service certificate. */
import assert from 'node:assert/strict';
import { createPrivateKey, X509Certificate } from 'node:crypto';
import { constants, type Stats } from 'node:fs';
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
export const stagedPemMode = 0o600;

/** Compare only user, group and other permission bits on installer files and directories. */
export const permissionMask = 0o777;

/** Keep each certificate and key within the installation file limit. */
const maxPemBytes = 16 * 1024;

const keyEncoding = 'pkcs8';
const privateKeyFormat = { format: 'pem', type: keyEncoding } as const;

/** Reject appended bytes or a second key before matching the key with a role certificate. */
export function singlePrivateKey(bytes: Buffer, refusal: string)
{
  const key = createPrivateKey(bytes);
  assert(key.export(privateKeyFormat) === bytes.toString(), refusal);
  return key;
}

/** Check the opened descriptor before reading, then close it even on refusal. */
async function readPem(path: string, permitted: (details: Stats) => boolean, refusal: string)
{
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try
  {
    const details = await file.stat();
    assert(details.isFile() && details.nlink === 1 && details.size <= maxPemBytes, refusal);
    assert(permitted(details), refusal);
    return await file.readFile();
  }
  finally
  {
    await file.close();
  }
}

/** Installer files must belong to the caller and cannot be readable by the service group. */
function stagedFile(details: Stats)
{
  return details.uid === process.getuid!() && (details.mode & permissionMask) === stagedPemMode;
}

/** Read one file from the installer's private staging area without following symlinks. */
export function readStagedPem(path: string, refusal: string)
{
  return readPem(path, stagedFile, refusal);
}
