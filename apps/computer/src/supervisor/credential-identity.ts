/** @file Bind an installed credential to a verified computer and lifecycle identity. */

import { createPublicKey, verify } from 'node:crypto';
import { jsonObject, parseJson } from '../json/message.ts';
import type { JsonObject, JsonValue } from '../json/message.types.ts';

/** Reject an invalid installation without exposing supplied credentials. */
export const invalidCredential = 'Invalid credential';

/** Match the public key and signature installed by the Computer lifecycle service. */
export const LifecycleSignature = {
  /** Expected identifier in an issued token header. */
  KeyId: 'lifecycle',
  /** Algorithm named by the issuer. */
  Algorithm: 'ES256',
  /** Public key family carried by the verifier. */
  KeyFamily: 'EC',
  /** Curve of the installed public key. */
  Curve: 'P-256',
  /** Number of bytes in the issuer's fixed-width signature. */
  Bytes: 64,
} as const;

const algorithmField = 'alg';
const keyField = 'kid';
const signatureUse = 'sig';
const gatewayAudience = 'agentgateway';
const referenceLimit = 200;

/** Require the public verification key supplied by the installer. */
function publicVerifier(value: JsonValue)
{
  const jwk = jsonObject(value);
  const allowed = new Set(['kty', 'crv', 'x', 'y', keyField, algorithmField, 'use']);
  for (const field of Object.keys(jwk)) {
    if (!allowed.has(field))
      throw new Error(invalidCredential);
  }
  if (jwk['kty'] !== LifecycleSignature.KeyFamily || jwk['crv'] !== LifecycleSignature.Curve
    || typeof jwk['x'] !== 'string' || typeof jwk['y'] !== 'string'
    || !/^[\w-]{43}$/u.test(jwk['x']) || !/^[\w-]{43}$/u.test(jwk['y'])
    || (jwk['kid'] !== undefined && jwk['kid'] !== LifecycleSignature.KeyId)
    || (jwk['alg'] !== undefined && jwk['alg'] !== LifecycleSignature.Algorithm)
    || (jwk['use'] !== undefined && jwk['use'] !== signatureUse)) {
    throw new Error(invalidCredential);
  }
  return jwk;
}

/** Read a bounded credential reference or reject the installation. */
function reference(value: JsonValue | undefined): string
{
  if (typeof value !== 'string' || value.length < 1 || value.length > referenceLimit) {
    throw new Error(invalidCredential);
  }
  return value;
}

/** Verify the signed credential and retain the identity needed for later gate checks. */
export function credentialIdentity(value: string, suppliedVerifier: JsonValue,
  claims: JsonObject)
{
  // Trust keys only from root Pod exec. Public keys cannot be used to sign a gate.
  const verifier = publicVerifier(suppliedVerifier);
  const [encodedHeader, payload, signature] = value.split('.');
  if (!encodedHeader || !payload || !signature)
    throw new Error(invalidCredential);
  const headerBytes = Buffer.from(encodedHeader, 'base64url');
  const header = jsonObject(parseJson(headerBytes.toString()));
  for (const field of Object.keys(header)) {
    if (field !== algorithmField && field !== keyField)
      throw new Error(invalidCredential);
  }
  if (header['alg'] !== LifecycleSignature.Algorithm || header['kid'] !== LifecycleSignature.KeyId) {
    throw new Error(invalidCredential);
  }
  const keyOptions = { key: verifier, format: 'jwk' as const };
  const key = createPublicKey(keyOptions);
  const options = { key, dsaEncoding: 'ieee-p1363' as const };
  const signed = Buffer.from(`${encodedHeader}.${payload}`);
  const bytes = Buffer.from(signature, 'base64url');
  if (bytes.length !== LifecycleSignature.Bytes || !verify('sha256', signed, options, bytes)) {
    throw new Error(invalidCredential);
  }
  const generation = claims['generation'];
  if (claims['aud'] !== gatewayAudience || typeof generation !== 'number'
    || !Number.isSafeInteger(generation) || generation < 1) {
    throw new Error(invalidCredential);
  }
  return { verifier, issuer: reference(claims['iss']), silo: reference(claims['silo']),
    computer: reference(claims['computer']), assistant: reference(claims['assistant']),
    generation, podUid: reference(process.env['POD_UID']) };
}
