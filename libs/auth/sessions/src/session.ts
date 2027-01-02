/** @file Keep a signed-in session in an encrypted cookie and check it on each request. */
// Copied from OpenCrane 1 (10abd0ef6); sessions keep the ID token for provider logout.
import { z } from 'zod';
import { createEnvelopeCodec, EnvelopeError } from '@opencrane/auth/codec';
import { cookieValues } from '@opencrane/auth-cookies';
import type { AuthConfig } from '@opencrane/auth/config';

/** Check every field of the session cookie, so that a changed or older format is refused. */
export const sessionSchema = z
  .object({
    /** Used only for provider logout; optional for existing and dev-only sessions. */
    idToken: z.string().min(1).optional(),
    // Keep only email claims checked during sign-in, never browser input.
    email: z.string().max(320).optional(),
    emailVerified: z.boolean().optional(),
    stepUpApproval: z.string().regex(/^[a-f0-9]{64}$/u).optional(),
    /** Display only; never used for authorisation. */
    name: z.string().optional(),
    /** Stable subject identifier from the identity provider. */
    sub: z.string().min(1),
    /** The caller's organisation, from the configured org claim. */
    orgId: z.string().min(1),
    /** The caller's roles, from the configured roles claim. */
    roles: z.array(z.string()),
    /** Unix seconds: when the person last actually authenticated. */
    authTime: z.number().int().nonnegative(),
    /** Unix seconds: when this session stops being valid. */
    exp: z.number().int().positive(),
  })
  .strict();

/**
 * Carry the checked identity of a signed-in person. Membership and permissions are checked
 * separately.
 */
export type SessionData = z.infer<typeof sessionSchema>;

/** Pair a session with the cookie it came from. */
export interface SessionCookie {
  /** Give the checked session. */
  session: SessionData;
  /** Keep the original cookie value, so that a repeated sign-in can be tied to this session. */
  cookie: string;
}

/** Thrown when a session cookie is missing, tampered with, or malformed. */
export class SessionInvalidError extends Error {}
/** Thrown when a session cookie is well-formed but past its expiry. */
export class SessionExpiredError extends Error {}

// Include the issuer, client, redirect URI and cookie name in the key. A
// provider or client change must invalidate old sessions even if the secret
// is reused.
/** Tie the encryption key to this provider, client and cookie. */
function codecFor(config: AuthConfig) {
  const purpose = ['session', config.issuerUrl, config.clientId, config.redirectUri, config.cookieName].join('|');
  return createEnvelopeCodec(config.cookieSecret, purpose, sessionSchema);
}

/** Encrypts a session into the value to store in the session cookie. */
export function encodeSession(config: AuthConfig, session: SessionData): string {
  return codecFor(config).encode(session);
}

/**
 * Decrypts and validates a session cookie value.
 *
 * @throws {SessionInvalidError} when the cookie was tampered with, signed
 *   with a different secret, or does not match the expected shape.
 * @throws {SessionExpiredError} when the cookie is genuine but `exp` has
 *   passed.
 */
export function decodeSession(config: AuthConfig, cookieValue: string, now = new Date()): SessionData {
  let session: SessionData;
  try {
    session = codecFor(config).decode(cookieValue);
  } catch (err) {
    if (err instanceof EnvelopeError) {
      throw new SessionInvalidError('session cookie is invalid', { cause: err });
    }
    throw err;
  }
  if (session.exp * 1000 <= now.getTime()) {
    throw new SessionExpiredError('session has expired');
  }
  return session;
}

/**
 * Find a valid session when the browser sends several cookies with the same name. Return nothing
 * when none is usable.
 */
export function readSessionCookie(
  config: AuthConfig, header: string | undefined, now = new Date(),
): SessionCookie | undefined {
  const candidates = cookieValues(header, config.cookieName);
  // Keep the last cookie's priority when it still holds a valid session.
  candidates.reverse();
  for (const cookie of candidates) {
    if (!cookie) {
      // Empty values cannot contain a signed session.
      continue;
    }
    try {
      const session = decodeSession(config, cookie, now);
      return { session, cookie };
    } catch (error) {
      if (error instanceof SessionInvalidError || error instanceof SessionExpiredError) {
        // Ignore unusable duplicates and allow an earlier valid cookie to be selected.
        continue;
      }
      throw error;
    }
  }
  return undefined;
}

/**
 * Checks sign-in freshness for a sensitive action, without checking session expiry.
 */
export function isAuthTimeRecent(session: SessionData, maxAgeSeconds: number, now = new Date()): boolean {
  return now.getTime() / 1000 - session.authTime <= maxAgeSeconds;
}

/**
 * Checks sign-in freshness using the deployment's `stepUpMaxAgeSeconds` setting.
 */
export function hasRecentAuth(config: AuthConfig, session: SessionData, now = new Date()): boolean {
  return isAuthTimeRecent(session, config.stepUpMaxAgeSeconds, now);
}
