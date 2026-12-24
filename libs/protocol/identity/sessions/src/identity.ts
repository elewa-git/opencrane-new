/** @file Check the session details and first-owner replies Web receives from Server. */
import { z } from 'zod';

/** Check the sign-in flag without requiring personal details. */
export const sessionStatusSchema = z.object({ authenticated: z.boolean() });

/** Require a user field when suggesting a display name to the first owner. */
export const sessionIdentitySchema = z.object({
  authenticated: z.boolean(),
  user: z.object({ name: z.string().optional() }).nullable(),
});

/** Keep the first-owner endpoint and the browser on the same wire values. */
export const SiloClaimStatus = {
  /** Confirm ownership only when this result arrives with HTTP 201. */
  Claimed: 'claimed',
  /** Explain why the server rejected the attempt. */
  Refused: 'refused',
  /** Leave ownership unconfirmed until the server can check again. */
  Unavailable: 'unavailable',
} as const;

/** Explain known refusals without treating a new server reason as a malformed reply. */
export const SiloClaimReason = {
  /** The same sign-in has already claimed the silo. */
  TokenUsed: 'token_used',
  /** Another owner can invite the person who is trying to join. */
  OwnerExists: 'owner_exists',
  /** Existing members prevent first-time setup. */
  MembersExist: 'members_exist',
  /** The installation token has passed its expiry time. */
  TokenExpired: 'token_expired',
  /** The supplied token does not match the installation token. */
  WrongToken: 'wrong_token',
  /** The account belongs to a different organisation. */
  WrongOrganisation: 'wrong_organisation',
  /** Membership changed before the server could record the first owner. */
  ConcurrentClaim: 'concurrent_claim',
  /** The silo has reached its limit for claim attempts this minute. */
  RateLimited: 'rate_limited',
  /** Sign in again before attempting the claim. */
  NoSession: 'no_session',
  /** The request came from a different site. */
  WrongOrigin: 'wrong_origin',
  /** The submitted details failed validation. */
  InvalidRequest: 'invalid_request',
} as const;

/** Reject unknown outcomes but allow a newer server to explain a refusal. */
export const siloClaimReplySchema = z.object({
  status: z.enum(Object.values(SiloClaimStatus)),
  reason: z.string().optional(),
});
