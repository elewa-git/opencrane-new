/** @file Check start, stop and worker reports for one member’s tool server. */
import { z } from 'zod';

import { event } from '@opencrane/events-definitions';
import { PrincipalKind } from '@opencrane/events-envelope';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { recordIdSchema as id } from '@opencrane/events-fields/ids';

/** Identify the changes a reader must replay to recover a tool server’s current run. */
export const McpInstanceEventType = {
  /** Bind a new run to the installed connection and the owner’s access. */
  StartRequested: 'mcp.instance_start_requested',
  /** Record what an authorised worker saw for the selected run. */
  Observed: 'mcp.instance_observed',
  /** Ask the worker to stop the run selected by its owner or an administrator. */
  StopRequested: 'mcp.instance_stop_requested',
} as const;

/** Distinguish whose permission the writer must check before it saves a stop. */
export const McpStopReason = {
  /** The person who owns the instance requested the stop. */
  Owner: 'owner_stop',
  /** An administrator requested the stop on another member’s behalf. */
  Admin: 'admin_stop',
} as const;

/** Describe what a worker could confirm about a single Pod. */
export const McpObservation = {
  /** The Pod has started loading its tool. */
  Starting: 'starting',
  /** The Pod could not start its tool. */
  Failed: 'failed',
  /** The worker has begun stopping the Pod. */
  Stopping: 'stopping',
  /** A stop completed for the same Pod and run. */
  Absent: 'absent',
  /** The worker cannot confirm whether the Pod is running. */
  Unknown: 'unknown',
} as const;

/** Explain why the worker could not confirm a successful start or stop. */
export const McpObservationReason = {
  /** The server failed to start. */
  StartupFailed: 'startup_failed',
  /** A lookup missed the Pod, which alone cannot confirm a stop. */
  NotFound: 'not_found',
  /** The worker could not reach the service that reports Pod state. */
  TransportUnavailable: 'transport_unavailable',
} as const;

/** Limit the time a tool may spend waiting for its first successful start. */
export const maximumInstanceStartMs = 20_000;

const stopReasons = Object.values(McpStopReason);
const observations = Object.values(McpObservation);
const observationReasons = Object.values(McpObservationReason);
const hexadecimal = z.string();
const digest = hexadecimal.regex(/^[a-f0-9]{64}$/u);
const instance = z.object({ instanceId: digest });
const integer = z.int();
const generation = integer.positive();
const sequence = integer.nonnegative();
const observationReason = z.enum(observationReasons);
const identitySchema = z.strictObject({ siloId: id, userId: id, profileId: id,
  serverId: id, startupAccessGeneration: generation });

/** Bind the run to its owner, workload and current startup access. */
export const mcpInstanceStartSchema = identitySchema.extend({
  instanceId: digest, connectionId: id, imageDigest: digest,
  installGeneration: generation, upstreamBindingDigest: digest,
  workloadSpecDigest: digest, runGeneration: generation, changeRef: id,
  requestedAt: z.iso.datetime(), deadline: z.iso.datetime(),
});

/** Require the original start and last seen revision before stopping a run. */
export const mcpInstanceStopSchema = z.strictObject({
  instanceId: digest, runGeneration: generation, startChangeRef: id,
  changeRef: id, expectedSequence: sequence, requestedBy: id,
  reason: z.enum(stopReasons),
});
const observation = z.strictObject({
  instanceId: digest, runGeneration: generation, startChangeRef: id,
  podUid: id, workloadSpecDigest: digest, expectedSequence: sequence.optional(),
  state: z.enum(observations),
  reason: observationReason.optional(),
});

/** Keep a missing Pod distinct from a confirmed stop of the correct run. */
function missingIsUnknown(data: z.infer<typeof observation>)
{
  return data.reason !== McpObservationReason.NotFound || data.state === McpObservation.Unknown;
}

/** Check a worker report before replay or before accepting a new observation. */
export const mcpInstanceObservedSchema = observation.refine(missingIsUnknown);

/** Check the instance subject and writer after the event registry has selected the type. */
export function validMcpInstanceEvent(event: EventEnvelope): boolean
{
  const identity = instance.safeParse(event.data);
  if (!identity.success)
    return false;
  if (event.subject !== `mcp-instance-${identity.data.instanceId}`)
    return false;
  if (event.type === McpInstanceEventType.StartRequested) {
    const result = mcpInstanceStartSchema.safeParse(event.data);
    if (!result.success)
      return false;
    const start = result.data;
    const duration = Date.parse(start.deadline) - Date.parse(start.requestedAt);
    return start.siloId === event.silo && duration > 0 && duration <= maximumInstanceStartMs;
  }
  if (event.type === McpInstanceEventType.StopRequested) {
    const result = mcpInstanceStopSchema.safeParse(event.data);
    if (!result.success)
      return false;
    const stop = result.data;
    return event.principal?.kind === PrincipalKind.Human && event.principal.id === stop.requestedBy;
  }
  const observed = mcpInstanceObservedSchema.safeParse(event.data);
  if (!observed.success)
    return false;
  return observed.data.expectedSequence === undefined ||
    (event.principal?.kind === PrincipalKind.System && event.commandId !== undefined);
}

const key = { siloId: 'silo_1', userId: 'member_1', profileId: 'profile_1',
  serverId: 'server_1', startupAccessGeneration: 1 };
const instanceId = 'f881c4329e9b65a9d225a3598a1f5a0f572307d8c8e1e3884528802df17f3523';
const startExample = { ...key, instanceId, connectionId: 'connection_1',
  imageDigest: 'a'.repeat(64), installGeneration: 1, upstreamBindingDigest: 'b'.repeat(64),
  workloadSpecDigest: 'c'.repeat(64), runGeneration: 1, changeRef: 'start_1',
  requestedAt: '2026-10-11T12:00:00Z', deadline: '2026-10-11T12:00:20Z' };
const observedExample = { instanceId, runGeneration: 1, startChangeRef: 'start_1',
  podUid: 'pod_1', workloadSpecDigest: startExample.workloadSpecDigest,
  state: McpObservation.Starting };
const stopExample = { instanceId, runGeneration: 1, startChangeRef: 'start_1',
  changeRef: 'stop_1', expectedSequence: 1, requestedBy: 'member_1',
  reason: McpStopReason.Owner };

/** Register the three saved changes and examples with the event catalogue. */
export const mcpInstanceEvents = [
  event(McpInstanceEventType.StartRequested, 'mcp-instance', 'An instance start was requested.',
    mcpInstanceStartSchema, startExample),
  event(McpInstanceEventType.Observed, 'mcp-instance', 'A worker recorded an exact instance run.',
    mcpInstanceObservedSchema, observedExample),
  event(McpInstanceEventType.StopRequested, 'mcp-instance', 'An owner or admin requested a stop.',
    mcpInstanceStopSchema, stopExample),
];
