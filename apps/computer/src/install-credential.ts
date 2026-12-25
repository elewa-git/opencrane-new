/** @file Install the short-lived credential that authenticates Server to the running computer. */

import { randomUUID } from 'node:crypto';
import { chmodSync, chownSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { sha256Hex } from '@opencrane/events/digest';
import { jsonObject, parseJson } from './json/message.ts';
import type { JsonObject } from './json/message.types.ts';
import { credentialIdentity, invalidCredential } from './supervisor/credential-identity.ts';

const DIRECTORY = '/run/executor/credentials';
const maximumCredentialBytes = 16_384;
const maximumLifetimeSeconds = 600;
const millisecondsPerSecond = 1000;
const maximumLifetimeMs = maximumLifetimeSeconds * millisecondsPerSecond;
const computerPurpose = 'computer';

/** Reject oversized deliveries or text-mode input before parsing a credential. */
async function readCredential(stream: AsyncIterable<Buffer | string>): Promise<JsonObject>
{
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of stream) {
    if (!Buffer.isBuffer(chunk))
      throw new Error(invalidCredential);
    size += chunk.length;
    if (size > maximumCredentialBytes)
      throw new Error(invalidCredential);
    chunks.push(chunk);
  }
  const bytes = Buffer.concat(chunks);
  return jsonObject(parseJson(bytes.toString()));
}

/** Check the supplied identity before saving its credential digest and expiry. */
async function install()
{
  // Require authenticated Pod exec as root, including for the first delivery.
  if (process.getuid?.() !== 0)
    throw new Error('Root required');
  const input = await readCredential(process.stdin);
  const value = input['value'];
  const expiresAt = input['expiresAt'];
  if (typeof value !== 'string' || value.length < 1 || typeof input['id'] !== 'string'
    || typeof expiresAt !== 'number' || !Number.isSafeInteger(expiresAt)
    || expiresAt <= Date.now() || expiresAt > Date.now() + maximumLifetimeMs) {
    throw new Error(invalidCredential);
  }
  const claims = checkIssuerExpiry(value, input['id'], expiresAt);
  let identity: ReturnType<typeof credentialIdentity> | undefined;
  if (input['verifier'] !== undefined) {
    identity = credentialIdentity(value, input['verifier'], claims);
  }
  // Keep only a verifier on disk. UID 1000 must not obtain a usable bridge pass here.
  const digest = sha256Hex(value);
  const temporary = `${DIRECTORY}/${randomUUID()}.tmp`;
  try {
    const saved = JSON.stringify({ digest, expiresAt, ...identity });
    const options = { mode: 0o600, flag: 'wx' };
    writeFileSync(temporary, saved, options);
    chownSync(temporary, 0, 1000);
    chmodSync(temporary, 0o440);
    renameSync(temporary, `${DIRECTORY}/computer.json`);
  } finally {
    rmSync(temporary, { force: true });
  }
}

/** Require the expiry allowed by the issuing service. */
function checkIssuerExpiry(value: string, id: string, expiresAt: number)
{
  // Trust the authenticated issuer, but never lengthen the expiry it signed.
  const parts = value.split('.');
  if (parts.length !== 3 || !parts[1])
    throw new Error(invalidCredential);
  const payload = Buffer.from(parts[1], 'base64url');
  const decoded = payload.toString();
  const claims = jsonObject(parseJson(decoded));
  const issuedAt = claims['iat'];
  const expires = claims['exp'];
  if (typeof issuedAt !== 'number' || !Number.isSafeInteger(issuedAt)
    || typeof expires !== 'number' || !Number.isSafeInteger(expires)
    || issuedAt * millisecondsPerSecond > Date.now() || expires <= issuedAt || expires - issuedAt > maximumLifetimeSeconds
    || expires * millisecondsPerSecond !== expiresAt || claims['jti'] !== id || claims['typ'] !== computerPurpose) {
    throw new Error(invalidCredential);
  }
  return claims;
}

/** Fail the installation without exposing the supplied credential. */
function refused()
{
  process.stderr.write('Credential delivery refused\n');
  process.exitCode = 1;
}
const installation = install();
void installation.catch(refused);
