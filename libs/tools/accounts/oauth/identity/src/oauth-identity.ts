/**
 * @file Prove which provider account a sign-in or renewal belongs to.
 * The signed identity is checked offline with the operator's public key. It is refused if its
 * public account name would reveal part of a credential, because that name is saved in events.
 */
import { credentialPatterns, containsCredentialText } from '@opencrane/secrets-redaction';
import { importSPKI, jwtVerify } from 'jose';
import { z } from 'zod';
import type { oauthConfigurationSchema } from '@opencrane/tools-credentials-oauth/configuration';

type Configuration = Pick<z.infer<typeof oauthConfigurationSchema>,
  'issuer' | 'clientId' | 'identityVerification'>;
const attemptSchema = z.object({ nonce: z.string().regex(/^[A-Za-z0-9_-]{43}$/u).optional() });
const replySchema = z.object({ id_token: z.string().min(1).max(8192),
  access_token: z.string().max(4096).optional(),
  refresh_token: z.string().max(4096).optional(), scope: z.string().max(4096).optional() });
const claimsSchema = z.object({
  sub: z.string().regex(/^[\x21-\x7e]{1,255}$/u), nonce: z.string().optional(),
  aud: z.union([z.string(), z.array(z.string()).min(1)]), azp: z.string().optional(),
  iat: z.int().nonnegative(), exp: z.int().positive(),
});

/** Verify only private saved bytes with the operator's public key. Never follow provider URLs. */
export async function verifyOAuthIdentity(configuration: Configuration,
  contents: string, attemptContents?: string) {
  try {
    // Require the consent nonce only for sign-in. Refresh checks the saved account separately.
    let attempt: z.infer<typeof attemptSchema> | undefined;
    if (attemptContents !== undefined) {
      attempt = attemptSchema.parse(JSON.parse(attemptContents));
    }
    const verification = configuration.identityVerification;
    // Keep older attempts readable without treating missing evidence as a verified account.
    if (!verification || (attempt && !attempt.nonce)) {
      return undefined;
    }
    const reply = replySchema.parse(JSON.parse(contents));
    const key = await importSPKI(verification.publicKey, verification.algorithm);
    const now = Date.now();
    const requiredClaims = ['sub', 'iat', 'exp'];
    if (attempt) {
      requiredClaims.push('nonce');
    }
    const options = { algorithms: [verification.algorithm], issuer: configuration.issuer,
      audience: configuration.clientId, requiredClaims,
      currentDate: new Date(now) };
    const verified = await jwtVerify(reply.id_token, key, options);
    const claims = claimsSchema.parse(verified.payload);
    if ((attempt && claims.nonce !== attempt.nonce) || claims.iat > Math.floor(now / 1000) ||
        claims.exp <= claims.iat ||
        !validAuthorisedParty(claims, configuration.clientId)) {
      throw new Error('OAuth identity refused');
    }
    requirePrivateCredentialsHidden(reply, claims.sub);
    const identity = { issuer: configuration.issuer, subject: claims.sub };
    return { identity, expiresAt: claims.exp * 1000 };
  } catch {
    // Discard provider values and dependency errors, including attached causes.
    throw new Error('OAuth identity unavailable');
  }
}

/** Bind the signed identity to the configured application. */
function validAuthorisedParty(claims: z.infer<typeof claimsSchema>, clientId: string) {
  const multipleAudiences = Array.isArray(claims.aud) && claims.aud.length > 1;
  if (multipleAudiences || claims.azp !== undefined) {
    return claims.azp === clientId;
  }
  return true;
}

/** Reject a public identifier that would disclose a credential. */
function requirePrivateCredentialsHidden(reply: z.infer<typeof replySchema>, subject: string) {
  const publicValues = [subject, reply.scope ?? ''];
  const credentials = [reply.access_token, reply.refresh_token, reply.id_token];
  // Keep provider credentials out of account fields that are saved as events.
  for (const material of credentials) {
    const patterns = credentialPatterns(material);
    for (const value of publicValues) {
      if (containsCredentialText(value, patterns)) {
        throw new Error('OAuth identity unavailable');
      }
    }
  }
}
