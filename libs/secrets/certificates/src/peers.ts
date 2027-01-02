/** @file Check the validity and permitted use of one service certificate. */
import assert from 'node:assert/strict';
import { createPrivateKey, X509Certificate } from 'node:crypto';
import { constants, type Stats } from 'node:fs';
import { open, readdir, readlink, realpath } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join } from 'node:path';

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

const mountedPemMode = 0o440;
const rootUser = 0;
const activeMount = '..data';
const authorityFile = 'ca.crt';
const certificateFile = 'tls.crt';
const keyFile = 'tls.key';
const peerFile = 'peer.crt';
const roleFiles = [authorityFile, certificateFile, keyFile, peerFile];

/** Accept a read-only Secret owned by the host or the current user and readable by this group. */
function mountedFile(details: Stats)
{
  const owner = details.uid === rootUser || details.uid === process.getuid!();
  const groups = process.getgroups!();
  return owner && groups.includes(details.gid) && (details.mode & permissionMask) === mountedPemMode;
}

/** Check that one Secret projects only this role's files from one directory inside the mount. */
async function roleDirectory(root: string, refusal: string)
{
  assert(isAbsolute(root) && await realpath(root) === root, refusal);
  const revision = await realpath(join(root, activeMount));
  assert(dirname(revision) === root, refusal);
  const expected = new Set([...roleFiles, activeMount, basename(revision)]);
  const entries = await readdir(root);
  assert(entries.length === expected.size, refusal);
  for (const name of entries)
    assert(expected.has(name), refusal);
  const files = await readdir(revision);
  assert(files.length === roleFiles.length, refusal);
  for (const name of roleFiles)
  {
    assert(files.includes(name), refusal);
    const link = await readlink(join(root, name));
    assert(link === join(activeMount, name), refusal);
  }
  return revision;
}

/** Read a single immutable role with its peer's public certificate. Never accept a second key. */
export async function mountedPeerFiles(root: string, refusal: string)
{
  const revision = await roleDirectory(root, refusal);
  const ca = await readPem(join(revision, authorityFile), mountedFile, refusal);
  const cert = await readPem(join(revision, certificateFile), mountedFile, refusal);
  const key = await readPem(join(revision, keyFile), mountedFile, refusal);
  const peer = await readPem(join(revision, peerFile), mountedFile, refusal);
  assert(await realpath(join(root, activeMount)) === revision, refusal);
  singlePrivateKey(key, refusal);
  return { ca, cert, key, peer };
}
