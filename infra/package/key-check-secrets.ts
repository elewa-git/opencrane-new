/** @file Prepare independent TLS identities for key submission and approval before Helm starts. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { lstat, mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

import { z } from 'zod';

import { readBoundedText } from '../dev-stack/bounded-input.ts';
import {
  ensureApprovalCredentials, ensureKeyCheckCredentials,
  verifyApprovalCredentials, verifyKeyCheckCredentials,
} from '../dev-stack/key-check-certificates.ts';
import { immutableSecret } from './immutable-secret.ts';
import type { KeyCheckRelease } from './key-check-secrets.types.ts';

const issuer = 'ca.crt';
const certificate = 'tls.crt';
const privateKey = 'tls.key';
const encoding = 'base64';
const refused = 'Invalid private key check Secret';
const hourMs = 60 * 60 * 1000;
const renewalWindowMs = 30 * 24 * hourMs;
const revisionLength = 24;
const revisionPattern = /^[a-f0-9]{24}$/u;
const fingerprintPattern = /^[a-f0-9]{64}$/u;
const directoryMode = 0o700;
const permissions = 0o777;
const missing = 'ENOENT';
const stored = z.object({
  immutable: z.literal(true),
  metadata: z.object({ name: z.string() }),
  data: z.strictObject({
    [issuer]: z.base64(),
    [certificate]: z.base64(),
    [privateKey]: z.base64(),
  }),
});

type Material = Parameters<typeof verifyKeyCheckCredentials>[0];
type ReadSecret = (name: string) => Promise<string>;
type CreateSecret = (secret: ReturnType<typeof immutableSecret>) => Promise<void>;

/** Separate the two authorities, staging files and Secret names throughout an upgrade. */
interface RolePair
{
  clientName: string;
  endpointName: string;
  directory: string;
  requireReceipt: boolean;
  issue: (path: string) => Promise<{ client: Material; endpoint: Material }>;
  verify: (client: Material, endpoint: Material) => number;
}

/** Keep the original two candidate submission identities and staging directory. */
async function issueSubmission(path: string)
{
  const pair = await ensureKeyCheckCredentials(path);
  return { client: pair.server, endpoint: pair.gateway };
}

const submission: RolePair = {
  clientName: 'gateway-key-check-server',
  endpointName: 'gateway-key-check-agent-gateway',
  directory: 'package-key-check',
  requireReceipt: false,
  issue: issueSubmission,
  verify: verifyKeyCheckCredentials,
};

/** Require exactly the three mounted files. Refuse a mutable or mislabelled copy. */
async function readRole(read: ReadSecret, name: string)
{
  const text = await read(name);
  if (!text)
    return;
  const result = stored.safeParse(JSON.parse(text));
  assert(result.success && result.data.metadata.name === name, refused);
  const files = result.data.data;
  const ca = Buffer.from(files[issuer], encoding);
  const cert = Buffer.from(files[certificate], encoding);
  const key = Buffer.from(files[privateKey], encoding);
  return { ca, cert, key };
}

/** Compare the saved identity with the pending one before resuming an interrupted write. */
async function saveRole(
  name: string,
  expected: Material,
  current: Material | undefined,
  create: CreateSecret,
)
{
  if (current)
  {
    assert(isDeepStrictEqual(current, expected), refused);
    return;
  }
  const data = {
    [issuer]: expected.ca.toString(encoding),
    [certificate]: expected.cert.toString(encoding),
    [privateKey]: expected.key.toString(encoding),
  };
  const secret = immutableSecret(name, data);
  await create(secret);
}

/** Keep the short-lived installation copy private, including when resuming a failed write. */
export async function pendingPair(path: string)
{
  try
  {
    const details = await lstat(path);
    assert(details.isDirectory() && details.uid === process.getuid!(), refused);
    assert((details.mode & permissions) === directoryMode, refused);
    return true;
  }
  catch (error)
  {
    if (!(error instanceof Error && 'code' in error && error.code === missing))
      throw error;
    return false;
  }
}

/** Bind a release to public certificates only. The digest never includes a private key. */
function identity(roles: RolePair, client: Material, endpoint: Material)
{
  const expiresAt = roles.verify(client, endpoint);
  const hash = createHash('sha256');
  hash.update(client.ca);
  hash.update(client.cert);
  hash.update(endpoint.cert);
  const fingerprint = hash.digest('hex');
  return { expiresAt, fingerprint };
}

/** Accept only installer-assigned suffixes before looking up a Secret or local directory. */
function suffixFor(revision?: string)
{
  if (revision === undefined)
    return '';
  assert(typeof revision === 'string' && revisionPattern.test(revision), refused);
  return '-' + revision;
}

/** Match an interrupted renewal to this operator's previous write, never to names alone. */
export async function stagedFingerprint(file: string)
{
  try
  {
    return await readBoundedText(file);
  }
  catch (error)
  {
    if (!(error instanceof Error && 'code' in error && error.code === missing))
      throw error;
    return;
  }
}

/**
 * Stage a new pair only when both roles are missing. Keep it on interruption so the same
 * installation can finish creating both Secrets without replacing an existing identity.
 */
async function provision(
  directory: string,
  read: ReadSecret,
  create: CreateSecret,
  roles: RolePair,
  revision?: string,
)
{
  const suffix = suffixFor(revision);
  const path = join(directory, roles.directory + suffix);
  const client = roles.clientName + suffix;
  const endpoint = roles.endpointName + suffix;
  const currentClient = await readRole(read, client);
  const currentEndpoint = await readRole(read, endpoint);
  const pending = await pendingPair(path);
  const receipt = path + '.fingerprint';
  const receiptRequired = revision !== undefined || roles.requireReceipt;
  const recorded = receiptRequired ? await stagedFingerprint(receipt) : undefined;
  if (currentClient && currentEndpoint && !pending)
  {
    const existing = identity(roles, currentClient, currentEndpoint);
    if (receiptRequired)
      assert(existing.fingerprint === recorded, refused);
    return existing;
  }
  if (!pending)
  {
    assert(!currentClient && !currentEndpoint && recorded === undefined, refused);
    await mkdir(path, { mode: directoryMode });
  }
  const pair = await roles.issue(path);
  const expected = identity(roles, pair.client, pair.endpoint);
  if (receiptRequired && recorded === undefined)
  {
    const options = { mode: 0o600, flag: 'wx' };
    await writeFile(receipt, expected.fingerprint, options);
  }
  if (recorded !== undefined)
    assert(expected.fingerprint === recorded, refused);
  await saveRole(client, pair.client, currentClient, create);
  await saveRole(endpoint, pair.endpoint, currentEndpoint, create);
  const savedClient = await readRole(read, client);
  const savedEndpoint = await readRole(read, endpoint);
  assert(isDeepStrictEqual(savedClient, pair.client), refused);
  assert(isDeepStrictEqual(savedEndpoint, pair.endpoint), refused);
  await rm(path, { recursive: true });
  return expected;
}

/** Install the initial pair or finish a previous attempt, leaving the original names intact. */
export async function ensureKeyCheckSecrets(
  directory: string,
  read: ReadSecret,
  create: CreateSecret,
)
{
  const current = await provision(directory, read, create, submission);
  return { keyCheckFingerprint: current.fingerprint };
}

/** Load a pinned revision without issuing or replacing credentials, including during rollback. */
export async function readPinnedKeyChecks(read: ReadSecret, release: KeyCheckRelease)
{
  return readPinned(read, submission, release.keyCheckFingerprint, release.keyCheckRevision);
}

/** Revalidate the exact public fingerprint and both immutable roles without creating a Secret. */
async function readPinned(
  read: ReadSecret, roles: RolePair, fingerprint?: string, revision?: string,
)
{
  if (fingerprint === undefined && revision === undefined)
    return;
  assert(typeof fingerprint === 'string' && fingerprintPattern.test(fingerprint), refused);
  const suffix = suffixFor(revision);
  const client = await readRole(read, roles.clientName + suffix);
  const endpoint = await readRole(read, roles.endpointName + suffix);
  assert(client && endpoint, refused);
  const current = identity(roles, client, endpoint);
  assert(current.fingerprint === fingerprint, refused);
  return current;
}

/** Keep the same hour for restoring TLS as for restoring the previous scanner approval. */
export function requireRollbackWindow(expiresAt: number)
{
  if (expiresAt <= Date.now() + hourMs)
    throw new Error('The existing key check certificates cannot cover the rollback window');
}

/**
 * Only an approved operator upgrade may renew a working pair. Derive the replacement names
 * from the previous public identity so retries after interruption select the same two roles.
 */
export async function upgradeKeyCheckSecrets(
  directory: string,
  read: ReadSecret,
  create: CreateSecret,
  release: KeyCheckRelease,
): Promise<KeyCheckRelease>
{
  const active = await readPinnedKeyChecks(read, release);
  const current = active ?? await provision(directory, read, create, submission);
  const renewed = await renew(directory, read, create, submission, current);
  if (renewed)
    return { keyCheckFingerprint: renewed.fingerprint, keyCheckRevision: renewed.revision };
  return { keyCheckFingerprint: current.fingerprint, keyCheckRevision: release.keyCheckRevision };
}

/** Stage a replacement without removing either role required by previous revisions. */
async function renew(
  directory: string, read: ReadSecret, create: CreateSecret, roles: RolePair,
  current: ReturnType<typeof identity>,
)
{
  requireRollbackWindow(current.expiresAt);
  if (current.expiresAt > Date.now() + renewalWindowMs)
    return;
  const revision = current.fingerprint.slice(0, revisionLength);
  const next = await provision(directory, read, create, roles, revision);
  assert(next.expiresAt > Date.now() + renewalWindowMs, refused);
  assert(next.fingerprint !== current.fingerprint, refused);
  return { fingerprint: next.fingerprint, revision };
}

/** Give one verified namespace its own approval authority, separate from candidate submission. */
export function personalApprovalSecrets(namespace: string, namespaceUid: string)
{
  // The same slot can install a new namespace with the same name after package removal.
  assert(typeof namespaceUid === 'string' && namespaceUid.length > 0, refused);
  const id = createHash('sha256');
  id.update(namespaceUid);
  const receiptId = id.digest('hex');
  /** Issue only the names that the two approval peers will use. */
  async function issue(path: string)
  {
    const pair = await ensureApprovalCredentials(path, namespace);
    return { client: pair.gateway, endpoint: pair.approver };
  }

  /** Refuse a valid pair from another installation before using either credential. */
  function verify(client: Material, endpoint: Material)
  {
    return verifyApprovalCredentials(namespace, client, endpoint);
  }

  const roles: RolePair = {
    clientName: 'personal-key-approval-agent-gateway',
    endpointName: 'personal-key-approval-approver',
    directory: 'package-personal-key-approval-' + receiptId,
    requireReceipt: true,
    issue,
    verify,
  };

  /** Bind an initial pair to its local public fingerprint before Helm pins the release. */
  async function install(directory: string, read: ReadSecret, create: CreateSecret)
  {
    const current = await provision(directory, read, create, roles);
    return { personalApprovalFingerprint: current.fingerprint };
  }

  /** Verify a release without issuing replacements, including during rollback. */
  function previous(read: ReadSecret, release: KeyCheckRelease)
  {
    const { personalApprovalRevision, personalApprovalFingerprint } = release;
    return readPinned(read, roles, personalApprovalFingerprint, personalApprovalRevision);
  }

  /** Renew only on operator upgrade and retain the revision while the pair remains healthy. */
  async function upgrade(
    directory: string, read: ReadSecret, create: CreateSecret, release: KeyCheckRelease,
  )
  {
    const active = await previous(read, release);
    const current = active ?? await provision(directory, read, create, roles);
    const renewed = await renew(directory, read, create, roles, current);
    const personalApprovalFingerprint = renewed?.fingerprint ?? current.fingerprint;
    const personalApprovalRevision = renewed?.revision ?? release.personalApprovalRevision;
    return { personalApprovalFingerprint, personalApprovalRevision };
  }

  return { install, upgrade, readPinned: previous };
}
