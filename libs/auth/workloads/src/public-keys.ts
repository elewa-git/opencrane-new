/** @file Keep the token issuer and its readers on the same signature algorithm. */
import { z } from 'zod';

/** Use the same algorithm for issuing and verifying computer and service tokens. */
export const algorithm = 'ES256';

/** Mark public keys used to check signatures on service requests. */
export const signatureUse = 'sig';

const ellipticCurve = 'EC';
const computerCurve = 'P-256';
const signatureAlgorithm = z.literal(algorithm);
const intendedUse = z.literal(signatureUse);
const publicKey = z.strictObject({
  kty: z.literal(ellipticCurve),
  kid: z.string(),
  crv: z.literal(computerCurve),
  alg: signatureAlgorithm.default(algorithm),
  use: intendedUse.default(signatureUse),
  x: z.string(),
  y: z.string(),
});
const keys = z.array(publicKey);

/** Require at least one public key. Reject private fields before starting the listener. */
export const verificationKeys = z.object({ keys: keys.min(1) });
