/** @file Return safe personal connection errors and log only recognised causes. */

import type { FastifyRequest } from 'fastify';
import { z } from 'zod';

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

const messageLabels = [
  ['Selection conflict', 'selection_conflict'],
  ['Selection unavailable', 'selection_unavailable'],
  ['Selection access unavailable', 'selection_access_unavailable'],
  ['Selection append unconfirmed', 'selection_append_unconfirmed'],
  ['Authority changed', 'selection_authority_changed'],
  ['OAuth consent unavailable', 'oauth_consent_unavailable'],
  ['OAuth callback refused', 'oauth_callback_refused'],
  ['OAuth state mismatch', 'oauth_state_mismatch'],
  ['OAuth completion unknown', 'oauth_completion_unknown'],
  ['OAuth exchange unconfirmed', 'oauth_exchange_unconfirmed'],
  ['OAuth handoff unavailable', 'oauth_handoff_unavailable'],
  ['OAuth handoff refused', 'oauth_handoff_refused'],
  ['OAuth cancellation refused', 'oauth_cancellation_refused'],
  ['OAuth membership changed', 'oauth_membership_changed'],
  ['OAuth claim changed', 'oauth_claim_changed'],
  ['OAuth start refused', 'oauth_start_refused'],
  ['OAuth profile already exists', 'oauth_profile_exists'],
  ['OAuth custody unavailable', 'oauth_custody_unavailable'],
  ['OAuth configuration changed', 'oauth_configuration_changed'],
  ['OAuth access changed', 'oauth_access_changed'],
  ['OAuth attempt expired', 'oauth_attempt_expired'],
  ['OAuth attempt changed', 'oauth_attempt_changed'],
  ['OAuth append unconfirmed', 'oauth_append_unconfirmed'],
  ['OAuth callback expired', 'oauth_callback_expired'],
  ['OAuth claim unconfirmed', 'oauth_claim_unconfirmed'],
  ['OAuth exchange refused', 'oauth_exchange_refused'],
  ['OAuth send already attempted', 'oauth_send_attempted'],
  ['OAuth result unavailable', 'oauth_result_unavailable'],
  ['OAuth attempt unavailable', 'oauth_attempt_unavailable'],
  ['OAuth identity expired', 'oauth_identity_expired'],
  ['OAuth material unavailable', 'oauth_material_unavailable'],
  ['OAuth confirmation refused', 'oauth_confirmation_refused'],
  ['OAuth evidence unavailable', 'oauth_evidence_unavailable'],
  ['OAuth identity unavailable', 'oauth_identity_unavailable'],
  ['OAuth evidence expired', 'oauth_evidence_expired'],
  ['OAuth generation unavailable', 'oauth_generation_unavailable'],
  ['OAuth confirmation expired', 'oauth_confirmation_expired'],
  ['OAuth activation unconfirmed', 'oauth_activation_unconfirmed'],
  ['Connection coordination unavailable', 'coordination_unavailable'],

  ['Identity not verified', 'identity_unverified'], ['Identity check unavailable', 'identity_invalid'],
  ['Connection custody unavailable', 'custody_unavailable'], ['network_refused', 'network_refused'],
  ['connection_required', 'connection_required'], ['redirect_refused', 'redirect_refused'],
  ['protocol_refused', 'protocol_refused'], ['response_limit', 'response_limit'],
  ['discovery_timeout', 'discovery_timeout'], ['unsafe_address', 'unsafe_address'],
] as const;
const transportLabels = [
  ['DEPTH_ZERO_SELF_SIGNED_CERT', 'tls_untrusted'], ['SELF_SIGNED_CERT_IN_CHAIN', 'tls_untrusted'],
  ['UNABLE_TO_VERIFY_LEAF_SIGNATURE', 'tls_untrusted'], ['CERT_HAS_EXPIRED', 'tls_untrusted'],
  ['ERR_TLS_CERT_ALTNAME_INVALID', 'tls_hostname'], ['ECONNRESET', 'connection_reset'],
  ['ECONNREFUSED', 'connection_refused'], ['ENOTFOUND', 'dns_unavailable'],
  ['EAI_AGAIN', 'dns_unavailable'],
] as const;

const invalidReply = 'invalid_reply';
const unclassified = 'unclassified';

type FailureCause = typeof messageLabels[number][1] | typeof transportLabels[number][1] |
  typeof invalidReply | typeof unclassified;

const messages = new Map<string, FailureCause>(messageLabels);
const transportCodes = new Map<string, FailureCause>(transportLabels);

/** Translate only recognised network codes, validation errors and service messages. */
function classifyCause(error: Error): FailureCause
{
  if ('code' in error && typeof error.code === 'string')
  {
    const transport = transportCodes.get(error.code);
    if (transport)
      return transport;
  }
  if (error instanceof z.ZodError)
    return invalidReply;
  return messages.get(error.message) ?? unclassified;
}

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
