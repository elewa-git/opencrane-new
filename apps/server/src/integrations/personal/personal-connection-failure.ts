/** @file Return safe personal connection errors and log only recognised causes. */

import type { FastifyRequest } from 'fastify';

import { connectionFailureCauses } from '@opencrane/tools-credentials-personal/diagnostic';

import { IntegrationStatus } from '../integration-status.ts';
import { PersonalConnectionReason } from './personal-connection.types.ts';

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

/** Give the caller a public reason without exposing the private failure. */
interface PersonalConnectionRefusal
{
  /** Distinguish an invalid key and an unavailable service from a refused request. */
  status: typeof IntegrationStatus.Refused | typeof PersonalConnectionReason.Unavailable |
    typeof PersonalConnectionReason.IdentityUnverified;
  /** Indicate which check stopped the request. */
  reason: PersonalConnectionReason;
}

/** Return only the reason and status that the browser can act on. */
export function personalConnectionRefusal(reason: PersonalConnectionReason,
  status: PersonalConnectionRefusal['status'] = IntegrationStatus.Refused): PersonalConnectionRefusal
{
  if (reason === PersonalConnectionReason.Unavailable ||
      reason === PersonalConnectionReason.IdentityUnverified)
    return { status: reason, reason };
  return { status, reason };
}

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
  const causes = connectionFailureCauses(error);
  const diagnostic = { operation, causes };
  request.log.warn(diagnostic, 'Personal connection unavailable');
}
