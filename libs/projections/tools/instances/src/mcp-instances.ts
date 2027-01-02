/** @file Rebuild the status of each personal tool run from the silo event log. */
import type { z } from 'zod';

import { sha256HexOfJson } from '@opencrane/events-digest';
import {
  McpInstanceEventType,
  McpObservation,
  McpStopReason,
  maximumInstanceStartMs,
  mcpInstanceStartSchema,
  mcpInstanceStopSchema,
  mcpInstanceObservedSchema,
} from '@opencrane/events-tools-instances';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import type { Projection } from '@opencrane/projections/models/projection';

/** Interpret saved worker reports as the current state of a member’s tool server. */
export const McpInstancePhase = {
  /** A start was requested and the wait for the worker continues. */
  Waking: 'waking',
  /** A stop is pending and a replacement run cannot start yet. */
  Stopping: 'stopping',
  /** The worker confirmed that the stopped Pod is gone. */
  Sleeping: 'sleeping',
  /** The worker reported failure or a reader found an expired start. */
  Unavailable: 'unavailable',
  /** The worker could not tell whether the original Pod still exists. */
  Unknown: 'unknown',
} as const;

type Start = ReturnType<typeof mcpInstanceStartSchema.parse>;
const identitySchema = mcpInstanceStartSchema.pick({ siloId: true, userId: true,
  profileId: true, serverId: true, startupAccessGeneration: true });

/** Identify the same tool for a member while their startup access remains unchanged. */
export function mcpInstanceId(raw: z.input<typeof identitySchema>): string
{
  const key = identitySchema.parse(raw);
  const fields = [key.siloId, key.userId, key.profileId, key.serverId, key.startupAccessGeneration];
  return sha256HexOfJson(fields);
}

/** Describe the latest run after replaying its requests and worker reports. */
export interface McpInstanceState
{
  /** Keep the original request to check the run, identity and workload on every update. */
  start: Start;
  /** Require the next write to use the latest recorded position. */
  sequence: number;
  /** Tell the caller whether another stop or a replacement run is possible. */
  phase: typeof McpInstancePhase[keyof typeof McpInstancePhase];
  /** Identify the original Pod once a worker has confirmed it. */
  podUid?: string;
  /** Retain an administrator’s stop even if a later report gives no reason. */
  reason?: ReturnType<typeof mcpInstanceObservedSchema.parse>['reason'] | typeof McpStopReason.Admin;
}

const instanceTypes = Object.values(McpInstanceEventType);
const types = new Set<string>(instanceTypes);

/** Apply only events for this run and refuse reports that belong to another Pod. */
export function applyMcpInstance(current: McpInstanceState | undefined,
  event: EventEnvelope, sequence: number): McpInstanceState | undefined
{
  if (!types.has(event.type))
    return current;
  if (event.type === McpInstanceEventType.StartRequested)
    return applyStart(current, event, sequence);
  if (!current)
    throw new Error('Instance start missing');
  const schema = event.type === McpInstanceEventType.Observed
    ? mcpInstanceObservedSchema : mcpInstanceStopSchema;
  const data = schema.parse(event.data);
  if (event.silo !== current.start.siloId ||
      event.subject !== `mcp-instance-${current.start.instanceId}` ||
      data.instanceId !== current.start.instanceId ||
      data.runGeneration !== current.start.runGeneration ||
      data.startChangeRef !== current.start.changeRef) {
    throw new Error('Instance run mismatch');
  }
  if (event.type === McpInstanceEventType.StopRequested) {
    const stop = mcpInstanceStopSchema.parse(data);
    if ((stop.reason === McpStopReason.Owner && stop.requestedBy !== current.start.userId) ||
        stop.expectedSequence !== current.sequence) {
      throw new Error('Instance stop mismatch');
    }
    const reason = stop.reason === McpStopReason.Admin ? McpStopReason.Admin : undefined;
    return { ...current, sequence, phase: McpInstancePhase.Stopping, reason };
  }
  return applyObservation(current, event, sequence);
}

/** Accept an absence only after a stop of the same Pod. */
function applyObservation(current: McpInstanceState, event: EventEnvelope,
  sequence: number): McpInstanceState
{
  const observed = mcpInstanceObservedSchema.parse(event.data);
  if (observed.expectedSequence !== undefined && observed.expectedSequence !== current.sequence) {
    throw new Error('Instance observation revision mismatch');
  }
  if (observed.workloadSpecDigest !== current.start.workloadSpecDigest ||
      (current.podUid !== undefined && observed.podUid !== current.podUid)) {
    throw new Error('Instance workload mismatch');
  }
  if (observed.state === McpObservation.Absent && (current.phase !== McpInstancePhase.Stopping || !current.podUid)) {
    throw new Error('Instance absence requires the original stopped Pod');
  }
  if (current.phase === McpInstancePhase.Sleeping)
    throw new Error('Instance run already absent');
  let phase: McpInstanceState['phase'] = current.phase;
  if (observed.state === McpObservation.Failed)
    phase = McpInstancePhase.Unavailable;
  if (observed.state === McpObservation.Unknown)
    phase = McpInstancePhase.Unknown;
  if (observed.state === McpObservation.Stopping)
    phase = McpInstancePhase.Stopping;
  if (observed.state === McpObservation.Absent)
    phase = McpInstancePhase.Sleeping;
  const reason = observationReason(current, phase, observed.reason);
  // Keep late starting reports from undoing stop or confirmed absence.
  return { ...current, sequence, phase, podUid: observed.podUid, reason };
}

/** Explain a stop when the worker has no more specific reason. */
function observationReason(current: McpInstanceState, phase: McpInstanceState['phase'],
  reported: McpInstanceState['reason'])
{
  // Keep the admin's stop reason when a late report has no new reason.
  if (phase === McpInstancePhase.Stopping && current.reason === McpStopReason.Admin && !reported) {
    return current.reason;
  }
  return reported;
}

/** Start the next run only after the previous one has ended with the same access. */
function applyStart(current: McpInstanceState | undefined, event: EventEnvelope,
  sequence: number): McpInstanceState
{
  const start = mcpInstanceStartSchema.parse(event.data);
  const identity = { siloId: start.siloId, userId: start.userId, profileId: start.profileId,
    serverId: start.serverId, startupAccessGeneration: start.startupAccessGeneration };
  const duration = Date.parse(start.deadline) - Date.parse(start.requestedAt);
  if (start.instanceId !== mcpInstanceId(identity) || event.silo !== start.siloId ||
      event.subject !== `mcp-instance-${start.instanceId}` || duration <= 0 || duration > maximumInstanceStartMs) {
    throw new Error('Instance identity or deadline mismatch');
  }
  if (current) {
    const previous = current.start;
    if (current.phase !== McpInstancePhase.Sleeping || start.runGeneration !== previous.runGeneration + 1 ||
        start.connectionId !== previous.connectionId || start.imageDigest !== previous.imageDigest ||
        start.installGeneration !== previous.installGeneration ||
        start.upstreamBindingDigest !== previous.upstreamBindingDigest ||
        start.changeRef === previous.changeRef) {
      throw new Error('Instance replacement mismatch');
    }
  } else if (start.runGeneration !== 1) {
    throw new Error('Initial instance run mismatch');
  }
  return { start, sequence, phase: McpInstancePhase.Waking };
}

/** Keep one current run per silo and instance in the rebuildable PostgreSQL table. */
export const mcpInstances: Projection = {
  name: 'mcp instances',
  /** Prepare an empty table for live updates or replay. */
  async create(db)
  {
    await db.query(`CREATE TABLE IF NOT EXISTS mcp_instances (
      silo TEXT NOT NULL, instance_id TEXT NOT NULL, state JSONB NOT NULL,
      PRIMARY KEY (silo, instance_id))`);
  },
  /** Discard the read table without changing the event log. */
  async drop(db)
  {
    await db.query('DROP TABLE IF EXISTS mcp_instances');
  },
  /** Save the result of the same checks used when reading a single stream. */
  async apply(db, event, sequence)
  {
    if (!types.has(event.type))
      return;
    const instanceId = event.subject.slice('mcp-instance-'.length);
    const saved = await db.query<{ state: McpInstanceState }>(
      'SELECT state FROM mcp_instances WHERE silo=$1 AND instance_id=$2', [event.silo, instanceId]);
    const state = applyMcpInstance(saved.rows[0]?.state, event, sequence);
    await db.query(`INSERT INTO mcp_instances VALUES ($1,$2,$3)
      ON CONFLICT (silo, instance_id) DO UPDATE SET state=$3`,
    [event.silo, instanceId, JSON.stringify(state)]);
  },
};
