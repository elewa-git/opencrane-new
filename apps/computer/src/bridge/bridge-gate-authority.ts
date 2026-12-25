/** @file Check that a signed transfer of control applies to the running computer. */

import { createPublicKey, verify } from 'node:crypto';
import { recordIdPattern } from '@opencrane/events-fields/ids';
import { jsonObject, parseJson } from '../json/message.ts';
import type { JsonObject, JsonValue } from '../json/message.types.ts';
import { LifecycleSignature } from '../supervisor/credential-identity.ts';
import type { GateBinding, GateIdentity } from './socket/gate-authority.types.ts';

const gatePurpose = 'takeover-gate';
const invalidGate = 'Invalid bridge gate';
const millisecondsPerSecond = 1000;
const maximumClockSkewSeconds = 5;
const maximumGateLifetimeSeconds = 30;
const maximumAffectedTurns = 64;
const maximumTokenLength = 8192;

/** Reject a malformed gate reference. */
function identifier(value: JsonValue | undefined): string
{
  if (typeof value !== 'string' || !recordIdPattern.test(value)) {
    throw new Error(invalidGate);
  }
  return value;
}

/** Match all signed identity fields to the installed credential. */
function matchesIdentity(claims: JsonObject, identity: GateIdentity)
{
  return claims['typ'] === gatePurpose && claims['aud'] === gatePurpose
    && claims['iss'] === identity.issuer && claims['silo'] === identity.silo
    && claims['computer'] === identity.computer && claims['assistant'] === identity.assistant
    && claims['podUid'] === identity.podUid && claims['generation'] === identity.generation;
}

/** Check the permitted lifetime of the signed command. */
function validTime(claims: JsonObject)
{
  const now = Math.floor(Date.now() / millisecondsPerSecond);
  const issuedAt = claims['iat'];
  const expiresAt = claims['exp'];
  if (typeof issuedAt !== 'number' || typeof expiresAt !== 'number')
    return false;
  return Number.isSafeInteger(issuedAt) && Number.isSafeInteger(expiresAt)
    && issuedAt <= now + maximumClockSkewSeconds && expiresAt > now && expiresAt > issuedAt
    && expiresAt - issuedAt <= maximumGateLifetimeSeconds;
}

/** Read the signed transfer and the affected turn identities. */
function gateClaims(value: JsonValue, identity: GateIdentity): GateBinding
{
  const claims = jsonObject(value);
  if (!matchesIdentity(claims, identity) || !validTime(claims)
    || typeof claims['jti'] !== 'string') {
    throw new Error(invalidGate);
  }
  const takeoverId = identifier(claims['takeoverId']);
  const turns = claims['affectedTurnIds'];
  if (!Array.isArray(turns) || turns.length > maximumAffectedTurns)
    throw new Error(invalidGate);
  const affectedTurnIds = turns.map(identifier);
  affectedTurnIds.sort();
  if (new Set(affectedTurnIds).size !== affectedTurnIds.length) {
    throw new Error(invalidGate);
  }
  return { takeoverId, generation: identity.generation, affectedTurnIds };
}

/** Require a complete signed token before verifying it. */
function tokenParts(gate: JsonValue | undefined)
{
  if (typeof gate !== 'string' || gate.length > maximumTokenLength) {
    throw new Error(invalidGate);
  }
  const parts = gate.split('.');
  if (parts.length !== 3)
    throw new Error(invalidGate);
  for (const part of parts) {
    if (!/^[\w-]+$/u.test(part))
      throw new Error(invalidGate);
  }
  const encodedHeader = parts[0];
  const encodedClaims = parts[1];
  const encodedSignature = parts[2];
  if (!encodedHeader || !encodedClaims || !encodedSignature) {
    throw new Error(invalidGate);
  }
  return { encodedHeader, encodedClaims, encodedSignature };
}

/** Read the installed public key for command verification. */
function publicVerifierKey(value: JsonObject | undefined)
{
  const verifier = jsonObject(value);
  if (verifier['kty'] !== LifecycleSignature.KeyFamily || verifier['crv'] !== LifecycleSignature.Curve
    || typeof verifier['x'] !== 'string' || typeof verifier['y'] !== 'string'
    || 'd' in verifier)
    throw new Error(invalidGate);
  const jwk = { kty: LifecycleSignature.KeyFamily, crv: LifecycleSignature.Curve,
    x: verifier['x'], y: verifier['y'] };
  return createPublicKey({ key: jwk, format: 'jwk' });
}

/** Verify the command and return only the takeover details the bridge may use. */
export function requireBridgeGateAuthority(gate: JsonValue | undefined, identity: GateIdentity | undefined): GateBinding
{
  if (!identity)
    throw new Error(invalidGate);
  const { encodedHeader, encodedClaims, encodedSignature } = tokenParts(gate);
  const headerBytes = Buffer.from(encodedHeader, 'base64url');
  const header = jsonObject(parseJson(headerBytes.toString()));
  if (header['alg'] !== LifecycleSignature.Algorithm || header['kid'] !== LifecycleSignature.KeyId
    || Object.keys(header).length !== 2)
    throw new Error(invalidGate);
  const key = publicVerifierKey(identity.verifier);
  const signed = Buffer.from(`${encodedHeader}.${encodedClaims}`);
  const signature = Buffer.from(encodedSignature, 'base64url');
  const options = { key, dsaEncoding: 'ieee-p1363' as const };
  if (signature.length !== LifecycleSignature.Bytes || !verify('sha256', signed, options, signature)) {
    throw new Error(invalidGate);
  }
  const claimBytes = Buffer.from(encodedClaims, 'base64url');
  const claims = parseJson(claimBytes.toString());
  return gateClaims(claims, identity);
}
