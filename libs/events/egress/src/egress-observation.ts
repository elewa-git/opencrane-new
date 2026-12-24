/** @file Check which outbound connection closed and which request it belongs to. */
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import { z } from 'zod';

import { EventSource, PrincipalKind } from '@opencrane/events-envelope';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { requestReferenceSchema } from '@opencrane/events-fields';

import { egressDestinationDataSchema } from './egress.ts';

/** Explain why the managed connection closed. */
export const EgressCloseReason = {
  /** The caller finished using the connection. */
  Finished: 'finished',
  /** The connection failed before the caller finished. */
  Failed: 'failed',
  /** The relay refused the request. */
  Refused: 'refused',
  /** The permit ran out of time. */
  Expired: 'expired',
  /** Access was withdrawn. */
  Revoked: 'revoked',
  /** The relay could not provide the connection. */
  Unavailable: 'unavailable',
} as const;

/** Identify the source of the outbound request. */
export const EgressChannel = {
  /** A command requested the destination. */
  CommandRequest: 'command',
  /** An interactive desktop requested the destination. */
  Desktop: 'desktop',
} as const;

/** Distinguish a saved error from a result the relay could not establish. */
export const EgressOutcome = {
  /** An earlier format allowed a reported success. */
  Success: 'success',
  /** The request failed. */
  Error: 'error',
  /** The relay cannot confirm what the remote service did. */
  Unconfirmed: 'unknown',
} as const;

const observed = 'egress.observed';
const reasons = Object.values(EgressCloseReason);
const channels = Object.values(EgressChannel);
const previousOutcomes = Object.values(EgressOutcome);
const currentOutcomes = [EgressOutcome.Error, EgressOutcome.Unconfirmed] as const;
const text = z.string();
const permitId = text.regex(/^[\w:.-]{1,300}$/u);
const digest = text.regex(/^[a-f0-9]{64}$/u);
const integer = z.int();
const count = integer.nonnegative();
const address = z.union([z.ipv4(), z.ipv6()]);
const closeFields = z.strictObject({
  permitId,
  host: egressDestinationDataSchema.shape.host,
  port: egressDestinationDataSchema.shape.port,
  address: address.nullable(),
  reason: z.enum(reasons),
  bytesSent: count,
  bytesReceived: count,
  registeredAt: count,
  connectedAt: count.nullable(),
  closedAt: count,
});

/** Check the address, byte counts and times recorded when a connection closes. */
export const egressCloseSchema = closeFields.refine(validTimes);

/** Allow a connection that never opened only when no bytes crossed it. */
function validTimes(record: z.infer<typeof closeFields>)
{
  if (record.closedAt < record.registeredAt) {
    return false;
  }
  if (record.connectedAt === null) {
    return record.bytesSent === 0 && record.bytesReceived === 0;
  }
  return record.address !== null && record.connectedAt >= record.registeredAt &&
    record.connectedAt <= record.closedAt;
}

/** Keep earlier connection results readable even when they lack a relay receipt. */
export const legacyEgressObservationSchema = z.strictObject({
  requestId: requestReferenceSchema,
  permitId,
  channel: z.enum(channels),
  destinationDigest: digest,
  outcome: z.enum(previousOutcomes),
});
const observationFields = legacyEgressObservationSchema.extend({
  observationId: digest,
  outcome: z.enum(currentOutcomes),
  relay: egressCloseSchema,
});

/** Require a current relay receipt to identify the same permit as the event. */
export const egressObservationSchema = observationFields.refine(matchesPermit);

/** Reject evidence from a different permitted connection. */
function matchesPermit(data: z.infer<typeof observationFields>)
{
  return data.permitId === data.relay.permitId;
}

/** Use one stable id for the close of a permitted tunnel in a silo. */
export function egressObservationId(silo: string, permitId: string)
{
  const key = [silo, permitId, 'tunnel-close'];
  const identity = JSON.stringify(key);
  const encoder = new TextEncoder();
  const bytes = encoder.encode(identity);
  const hash = sha256(bytes);
  return bytesToHex(hash);
}

/** Check the writer and request subject for current outbound connection events. */
export function validEgressObservation(event: EventEnvelope)
{
  if (event.type !== observed) {
    return true;
  }
  const modern = egressObservationSchema.safeParse(event.data);
  if (!modern.success) {
    const previous = legacyEgressObservationSchema.safeParse(event.data);
    return previous.success;
  }
  const observationId = egressObservationId(event.silo, modern.data.permitId);
  return event.id === observationId && event.commandId === observationId &&
    event.subject === `egress-${modern.data.requestId}` &&
    modern.data.observationId === observationId && event.source === EventSource.Models &&
    event.principal?.kind === PrincipalKind.System && event.principal.id === EventSource.Models;
}
