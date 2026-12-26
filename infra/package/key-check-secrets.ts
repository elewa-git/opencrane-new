/** @file Provision private TLS identities before Helm starts Server and Agent Gateway. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { lstat, mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

import { z } from 'zod';

import { readBoundedText } from '../dev-stack/bounded-input.ts';
import { ensureKeyCheckCredentials, verifyKeyCheckCredentials }
  from '../dev-stack/key-check-certificates.ts';
import { immutableSecret } from './immutable-secret.ts';
import type { KeyCheckRelease } from './key-check-secrets.types.ts';

const clientName = 'gateway-key-check-server';
const endpointName = 'gateway-key-check-agent-gateway';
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
async function pendingPair(path: string)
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
function identity(server: Material, gateway: Material)
{
  const expiresAt = verifyKeyCheckCredentials(server, gateway);
  const hash = createHash('sha256');
  hash.update(server.ca);
  hash.update(server.cert);
  hash.update(gateway.cert);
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
async function stagedFingerprint(file: string)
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
  revision?: string,
)
{
  const suffix = suffixFor(revision);
  const path = join(directory, 'package-key-check' + suffix);
  const client = clientName + suffix;
  const endpoint = endpointName + suffix;
  const server = await readRole(read, client);
  const gateway = await readRole(read, endpoint);
  const pending = await pendingPair(path);
  const receipt = path + '.fingerprint';
  const recorded = revision ? await stagedFingerprint(receipt) : undefined;
  if (server && gateway && !pending)
  {
    const existing = identity(server, gateway);
    if (revision)
      assert(existing.fingerprint === recorded, refused);
    return existing;
  }
  if (!pending)
  {
    assert(!server && !gateway && recorded === undefined, refused);
    await mkdir(path, { mode: directoryMode });
  }
  const pair = await ensureKeyCheckCredentials(path);
  const expected = identity(pair.server, pair.gateway);
  if (revision && recorded === undefined)
  {
    const options = { mode: 0o600, flag: 'wx' };
    await writeFile(receipt, expected.fingerprint, options);
  }
  if (recorded !== undefined)
    assert(expected.fingerprint === recorded, refused);
  await saveRole(client, pair.server, server, create);
  await saveRole(endpoint, pair.gateway, gateway, create);
  const savedClient = await readRole(read, client);
  const savedGateway = await readRole(read, endpoint);
  assert(isDeepStrictEqual(savedClient, pair.server), refused);
  assert(isDeepStrictEqual(savedGateway, pair.gateway), refused);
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
  const current = await provision(directory, read, create);
  return { keyCheckFingerprint: current.fingerprint };
}

/** Load a pinned revision without issuing or replacing credentials, including during rollback. */
export async function readPinnedKeyChecks(read: ReadSecret, release: KeyCheckRelease)
{
  const { keyCheckFingerprint, keyCheckRevision } = release;
  if (keyCheckFingerprint === undefined && keyCheckRevision === undefined)
    return;
  assert(typeof keyCheckFingerprint === 'string' && fingerprintPattern.test(keyCheckFingerprint),
    refused);
  const suffix = suffixFor(keyCheckRevision);
  const server = await readRole(read, clientName + suffix);
  const gateway = await readRole(read, endpointName + suffix);
  assert(server && gateway, refused);
  const current = identity(server, gateway);
  assert(current.fingerprint === keyCheckFingerprint, refused);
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
  const installed = await readPinnedKeyChecks(read, release);
  const current = installed ?? await provision(directory, read, create);
  requireRollbackWindow(current.expiresAt);
  if (current.expiresAt > Date.now() + renewalWindowMs)
    return { keyCheckFingerprint: current.fingerprint, keyCheckRevision: release.keyCheckRevision };

  const revision = current.fingerprint.slice(0, revisionLength);
  const next = await provision(directory, read, create, revision);
  assert(next.expiresAt > Date.now() + renewalWindowMs, refused);
  assert(next.fingerprint !== current.fingerprint, refused);
  return { keyCheckFingerprint: next.fingerprint, keyCheckRevision: revision };
}
