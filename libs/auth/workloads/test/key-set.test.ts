/** @file Exercise the public key file that the private launcher reads before accepting calls. */
import { assert, test } from 'vitest';

import { verificationKeys } from '../src/public-keys.ts';

const publicKey = {
  kty: 'EC',
  kid: 'fixture',
  crv: 'P-256',
  x: 'test-x',
  y: 'test-y',
};
const signed = { ...publicKey, alg: 'ES256', use: 'sig' };

/** Support both forms written by earlier issuers without retaining unrelated root fields. */
function appliesDefaults()
{
  const input = { keys: [publicKey, signed], unrelated: true };
  const checked = verificationKeys.parse(input);
  assert.deepEqual(checked, { keys: [signed, signed] });
}

test('defaults missing algorithm and key use while preserving the key order', appliesDefaults);

const rejected = [
  { description: 'an empty set', keys: [] },
  { description: 'a different curve', keys: [{ ...signed, crv: 'P-384' }] },
  { description: 'a different key type', keys: [{ ...signed, kty: 'RSA' }] },
  { description: 'an encryption key', keys: [{ ...signed, use: 'enc' }] },
  { description: 'another signing algorithm', keys: [{ ...signed, alg: 'ES384' }] },
  { description: 'private fields', keys: [{ ...signed, d: 'test-only' }] },
  { description: 'a missing identifier', keys: [{ ...signed, kid: undefined }] },
  { description: 'a missing coordinate', keys: [signed, { ...signed, y: undefined }] },
];

/** Refuse the whole set if even one key cannot be used to check a token. */
function rejectsInvalidKey(example: (typeof rejected)[number])
{
  const input = { keys: example.keys };
  const checked = verificationKeys.safeParse(input);
  assert.isFalse(checked.success);
}

test.each(rejected)('rejects $description', rejectsInvalidKey);
