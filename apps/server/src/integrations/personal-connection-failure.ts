import type { FastifyRequest } from 'fastify';
import { z } from 'zod';

export type PersonalConnectionReason = 'no_session' | 'wrong_organisation' | 'wrong_origin' |
  'wrong_silo' | 'access_required' | 'invalid_input' | 'identity_unverified' | 'unavailable';

export interface PersonalConnectionRefusal {
  status: 'refused' | 'unavailable' | 'identity_unverified';
  reason: PersonalConnectionReason;
}

export function personalConnectionRefusal(reason: PersonalConnectionReason,
  status: PersonalConnectionRefusal['status'] = 'refused'): PersonalConnectionRefusal {
  return { status, reason };
}

type FailureCause = 'identity_unverified' | 'identity_invalid' | 'invalid_reply' |
  'custody_unavailable' | 'network_refused' | 'connection_required' | 'redirect_refused' |
  'protocol_refused' | 'response_limit' | 'discovery_timeout' | 'unsafe_address' |
  'tls_untrusted' | 'tls_hostname' | 'connection_reset' | 'connection_refused' |
  'dns_unavailable' | 'unclassified' | 'oauth_consent_unavailable' | 'oauth_callback_refused' |
  'oauth_state_mismatch' | 'oauth_completion_unknown' | 'oauth_exchange_unconfirmed' |
  'oauth_handoff_unavailable' | 'oauth_handoff_refused' | 'oauth_cancellation_refused' |
  'oauth_membership_changed' | 'oauth_claim_changed' | 'oauth_start_refused' |
  'oauth_profile_exists' | 'oauth_custody_unavailable' | 'oauth_configuration_changed' |
  'oauth_access_changed' | 'oauth_attempt_expired' | 'oauth_attempt_changed' |
  'oauth_append_unconfirmed' | 'oauth_callback_expired' | 'oauth_claim_unconfirmed' |
  'oauth_exchange_refused' | 'oauth_send_attempted' | 'oauth_result_unavailable' |
  'oauth_attempt_unavailable' | 'oauth_identity_expired' | 'oauth_material_unavailable' |
  'oauth_confirmation_refused' | 'oauth_evidence_unavailable' | 'oauth_identity_unavailable' |
  'oauth_evidence_expired' | 'oauth_generation_unavailable' | 'oauth_confirmation_expired' |
  'oauth_activation_unconfirmed' | 'coordination_unavailable' |
  'selection_conflict' | 'selection_unavailable' | 'selection_access_unavailable' |
  'selection_append_unconfirmed' | 'selection_authority_changed';

const messages = new Map<string, FailureCause>([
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
]);
const transportCodes = new Map<string, FailureCause>([
  ['DEPTH_ZERO_SELF_SIGNED_CERT', 'tls_untrusted'], ['SELF_SIGNED_CERT_IN_CHAIN', 'tls_untrusted'],
  ['UNABLE_TO_VERIFY_LEAF_SIGNATURE', 'tls_untrusted'], ['CERT_HAS_EXPIRED', 'tls_untrusted'],
  ['ERR_TLS_CERT_ALTNAME_INVALID', 'tls_hostname'], ['ECONNRESET', 'connection_reset'],
  ['ECONNREFUSED', 'connection_refused'], ['ENOTFOUND', 'dns_unavailable'],
  ['EAI_AGAIN', 'dns_unavailable'],
]);

function classifyCause(error: Error): FailureCause {
  const code: unknown = Reflect.get(error, 'code');
  if (typeof code === 'string') {
    const transport = transportCodes.get(code);
    if (transport) return transport;
  }
  if (error instanceof z.ZodError) return 'invalid_reply';
  return messages.get(error.message) ?? 'unclassified';
}

export function logPersonalConnectionFailure(request: FastifyRequest, error: unknown,
  operation: 'connection.save' | 'connection.needs' | 'connection.list' | 'connection.oauth' | 'connection.revoke') {
  const causes: FailureCause[] = [];
  const seen = new Set<Error>();
  let current = error;
  // Keep causal order using fixed labels only. Messages and adapter fields can contain keys.
  while (current instanceof Error && !seen.has(current) && causes.length < 8) {
    seen.add(current);
    causes.push(classifyCause(current));
    current = current.cause;
  }
  const diagnostic = { operation, causes };
  request.log.warn(diagnostic, 'Personal connection unavailable');
}
