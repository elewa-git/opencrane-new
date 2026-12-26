/** @file Return safe personal connection errors and log only recognised causes. */

import type { FastifyRequest } from 'fastify';

import { classifyCause } from '@opencrane/tools-credentials-personal/diagnostic';

/** Explain why Server cannot change or display a personal tool connection. */
export const PersonalConnectionReason = {
  /** Ask the member to sign in again. */
  NoSession: 'no_session',
  /** Refuse a session from another organisation. */
  WrongOrganisation: 'wrong_organisation',
  /** Refuse a write submitted from another site. */
  WrongOrigin: 'wrong_origin',
  /** Stop if the authorisation service belongs to another silo. */
  WrongSilo: 'wrong_silo',
  /** Require an active member with access to this tool server. */
  AccessRequired: 'access_required',
  /** Reject a malformed command without describing its contents. */
  InvalidInput: 'invalid_input',
  /** Keep the current key when the account check fails. */
  IdentityUnverified: 'identity_unverified',
  /** Tell the caller that the operation could not finish. */
  Unavailable: 'unavailable',
} as const;

/** Identify the operation that failed without including the member's private details. */
export const ConnectionOperation = {
  /** Store a new connection or change permissions. */
  Save: 'connection.save',
  /** Find tools that still need sign-in. */
  Needs: 'connection.needs',
  /** List available connections. */
  List: 'connection.list',
  /** Request or complete a provider sign-in. */
  OAuth: 'connection.oauth',
  /** Disconnect the member's account. */
  Revoke: 'connection.revoke',
} as const;

/** Derive the accepted refusal reasons from the values sent to the browser. */
export type PersonalConnectionReason =
  typeof PersonalConnectionReason[keyof typeof PersonalConnectionReason];

const refused = 'refused';

/** Give the caller a public reason without exposing the private failure. */
interface PersonalConnectionRefusal
{
  /** Distinguish an invalid key and an unavailable service from a refused request. */
  status: typeof refused | typeof PersonalConnectionReason.Unavailable |
    typeof PersonalConnectionReason.IdentityUnverified;
  /** Indicate which check stopped the request. */
  reason: PersonalConnectionReason;
}

/** Return only the reason and status that the browser can act on. */
export function personalConnectionRefusal(reason: PersonalConnectionReason,
  status: PersonalConnectionRefusal['status'] = refused): PersonalConnectionRefusal
{
  if (reason === PersonalConnectionReason.Unavailable ||
      reason === PersonalConnectionReason.IdentityUnverified)
    return { status: reason, reason };
  return { status, reason };
}

type FailureCause = ReturnType<typeof classifyCause>;

const maximumCauses = 8;

interface FailureRequest
{
  /** Keep access to the request limited to its structured warning logger. */
  log: Pick<FastifyRequest['log'], 'warn'>;
}

/** Keep the order of known causes without recording error messages that may contain a key. */
export function logPersonalConnectionFailure(
  request: FailureRequest,
  error: Error | undefined,
  operation: typeof ConnectionOperation[keyof typeof ConnectionOperation])
{
  const causes: FailureCause[] = [];
  const seen = new Set<Error>();
  let current = error;
  while (current && !seen.has(current) && causes.length < maximumCauses)
  {
    seen.add(current);
    causes.push(classifyCause(current));
    current = current.cause instanceof Error ? current.cause : undefined;
  }
  const diagnostic = { operation, causes };
  request.log.warn(diagnostic, 'Personal connection unavailable');
}
