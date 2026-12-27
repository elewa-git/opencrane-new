/** @file Define the events kept as evidence of credential use and outside connections. */
import { z } from 'zod';
import { GatewayRefusalOutcome, GatewayRefusalReason } from '@opencrane/events-effects/values';
import {
  egressObservationSchema, egressObserved, legacyEgressObservationSchema,
} from '@opencrane/events-egress/observations';
import { credentialReleaseSchema, legacyCredentialReleaseSchema }
  from '@opencrane/events-tools-credentials/release';
import { event } from '@opencrane/events-definitions';

/** Add the audit events to the registry, which checks them before saving and when reading. */
export const auditEvents = [
  // Keep these events beside the audit events they describe. The registry examples provide
  // valid fixture data for each event.
  event('credential.released', 'credential', 'Release authorisation was audited; legacy records remain non-authorising evidence.',
    z.union([legacyCredentialReleaseSchema, credentialReleaseSchema]),
    { requestId: 'request', permitId: 'permit', connectionId: 'connection',
      profileId: 'default', leaseId: 'lease', generation: 1 }),
  event(egressObserved, 'egress', 'A relay reported closure; earlier destination observations remain readable.',
    z.union([legacyEgressObservationSchema, egressObservationSchema]),
    { requestId: 'request', permitId: 'permit', channel: 'command', destinationDigest: '0'.repeat(64), outcome: 'success' }),
  event('gateway.observation_recorded', 'gateway', 'Safe gateway evidence retained even when JWT or persistence refused dispatch.',
    z.strictObject({ requestId: z.uuid(), outcome: z.enum(GatewayRefusalOutcome),
      reason: z.enum(GatewayRefusalReason) }),
    { requestId: '00000000-0000-4000-8000-000000000001', 
      outcome: GatewayRefusalOutcome.Error, reason: GatewayRefusalReason.TokenRefused }),
];
