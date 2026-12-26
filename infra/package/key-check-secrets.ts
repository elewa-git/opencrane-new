/** @file Provision private TLS identities before Helm starts Server and Agent Gateway. */
import assert from 'node:assert/strict';
import { lstat, mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

import { z } from 'zod';

import { ensureKeyCheckCredentials, verifyKeyCheckCredentials }
  from '../dev-stack/key-check-certificates.ts';
import { immutableSecret } from './immutable-secret.ts';

const clientName = 'gateway-key-check-server';
const endpointName = 'gateway-key-check-agent-gateway';
const issuer = 'ca.crt';
const certificate = 'tls.crt';
const privateKey = 'tls.key';
const encoding = 'base64';
const refused = 'Invalid private key check Secret';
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

/**
 * Reuse the two fixed role Secrets when upgrading, including from another operator host.
 * Stage a new pair only when both are missing. Keep it on interruption so the same
 * installation can finish creating both Secrets without replacing an existing identity.
 */
export async function ensureKeyCheckSecrets(
  directory: string,
  read: ReadSecret,
  create: CreateSecret,
)
{
  const path = join(directory, 'package-key-check');
  const server = await readRole(read, clientName);
  const gateway = await readRole(read, endpointName);
  const pending = await pendingPair(path);
  if (server && gateway)
  {
    verifyKeyCheckCredentials(server, gateway);
    if (!pending)
      return;
  }
  if (!pending)
  {
    assert(!server && !gateway, refused);
    await mkdir(path, { mode: directoryMode });
  }
  const pair = await ensureKeyCheckCredentials(path);
  await saveRole(clientName, pair.server, server, create);
  await saveRole(endpointName, pair.gateway, gateway, create);
  const savedClient = await readRole(read, clientName);
  const savedGateway = await readRole(read, endpointName);
  assert(isDeepStrictEqual(savedClient, pair.server), refused);
  assert(isDeepStrictEqual(savedGateway, pair.gateway), refused);
  await rm(path, { recursive: true });
}
