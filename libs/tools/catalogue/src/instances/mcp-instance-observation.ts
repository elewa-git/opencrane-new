import { serverEvent } from '@opencrane/event-store/server-event';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { z } from 'zod';
import { mcpInstanceStartSchema, mcpInstanceObservedSchema } from '@opencrane/events/mcp-instance';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { readEventAt } from '@opencrane/event-store/read-event-at';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { applyMcpInstance, type McpInstanceState } from '@opencrane/projections/mcp-instances';
import { McpInstanceRefused } from './refusal.ts';
import { readMcpInstance } from './mcp-instance.ts';

const id = recordIdSchema;
const registrationSchema = mcpInstanceStartSchema.pick({ instanceId: true, siloId: true,
  userId: true, profileId: true, serverId: true, startupAccessGeneration: true,
  runGeneration: true, workloadSpecDigest: true }).extend({
  startChangeRef: id, podUid: id, workerId: id, expectedSequence: z.int().nonnegative(),
});
type Registration = z.infer<typeof registrationSchema>;
const observationSchema = z.strictObject({ changeRef: id,
  expectedSequence: z.int().nonnegative(),
  state: z.enum(['starting', 'failed', 'stopping', 'absent', 'unknown']),
  reason: z.enum(['startup_failed', 'not_found', 'transport_unavailable']).optional(),
});

/** Require the registered worker and Pod to match the saved run. */
function checkWorker(silo: string, worker: Registration, state: McpInstanceState) {
  const start = state.start;
  if (silo !== worker.siloId || start.userId !== worker.userId ||
      start.startupAccessGeneration !== worker.startupAccessGeneration ||
      start.runGeneration !== worker.runGeneration || start.changeRef !== worker.startChangeRef ||
      start.workloadSpecDigest !== worker.workloadSpecDigest ||
      (state.podUid !== undefined && state.podUid !== worker.podUid) ||
      state.phase === 'sleeping') {
    throw new McpInstanceRefused('conflict', 'Worker instance mismatch');
  }
}

/** Check a worker against the instance before accepting observations. */
export async function mcpInstanceWorkerRegistration(store: EventStore, silo: string, raw: Registration) {
  const worker = registrationSchema.parse(raw);
  const reference = { instanceId: worker.instanceId, profileId: worker.profileId,
    serverId: worker.serverId };
  const { state } = await readMcpInstance(store, silo, reference);
  checkWorker(silo, worker, state);
  if (state.sequence !== worker.expectedSequence) {
    throw new McpInstanceRefused('conflict', 'Worker revision mismatch');
  }
  return worker;
}

/** Recover an earlier observation only when the full request agrees. */
function checkSavedObservation(saved: StoredEvent, attempted: EventEnvelope) {
  const event = saved.event;
  if (event.silo !== attempted.silo || event.subject !== attempted.subject ||
      event.type !== attempted.type || event.commandId !== attempted.commandId ||
      event.principal?.kind !== 'system' || event.principal.id !== attempted.principal?.id) {
    throw new McpInstanceRefused('conflict', 'Observation payload mismatch');
  }
  const savedData = mcpInstanceObservedSchema.parse(event.data);
  const attemptedData = mcpInstanceObservedSchema.parse(attempted.data);
  if (JSON.stringify(savedData) !== JSON.stringify(attemptedData)) {
    throw new McpInstanceRefused('conflict', 'Observation payload mismatch');
  }
  return { status: 'applied' as const, sequence: saved.sequence,
    runGeneration: savedData.runGeneration };
}

/** Accept status only from the current worker while its permission remains valid. */
export async function mcpInstanceObservation(store: EventStore, silo: string,
  worker: Registration, permission: { expiresAt: number; signal: AbortSignal }, raw: z.input<typeof observationSchema>) {
  const input = observationSchema.parse(raw);
  const observation = { instanceId: worker.instanceId,
    runGeneration: worker.runGeneration, startChangeRef: worker.startChangeRef,
    podUid: worker.podUid, workloadSpecDigest: worker.workloadSpecDigest,
    expectedSequence: input.expectedSequence, state: input.state, reason: input.reason };
  const data = mcpInstanceObservedSchema.parse(observation);
  const reference = { instanceId: worker.instanceId, profileId: worker.profileId,
    serverId: worker.serverId };
  const current = await readMcpInstance(store, silo, reference);
  checkWorker(silo, worker, current.state);
  const event: EventEnvelope = serverEvent({ commandId: input.changeRef, silo,
    subject: `mcp-instance-${worker.instanceId}`, type: 'mcp.instance_observed', data,
    principal: { kind: 'system', id: worker.workerId } });
  /** Find a previous report under this observation reference. */
  function sameChange(row: StoredEvent) {
    return row.event.commandId === input.changeRef;
  }
  const original = current.rows.find(sameChange);
  // Refuse expired or replaced passes after reading saved history.
  if (permission.signal.aborted || Date.now() >= permission.expiresAt) {
    throw new McpInstanceRefused('conflict', 'Worker expired or replaced');
  }
  if (original) return checkSavedObservation(original, event);
  if (input.expectedSequence !== current.state.sequence) {
    throw new McpInstanceRefused('conflict', 'Observation revision mismatch');
  }
  try {
    applyMcpInstance(current.state, event, current.state.sequence + 1);
  } catch {
    throw new McpInstanceRefused('conflict', 'Observation does not match the saved run');
  }
  const remainingLifetime = Math.max(0, permission.expiresAt - Date.now());
  const deadline = performance.now() + remainingLifetime;
  const command = { event, expectedSequence: current.state.sequence,
    historyChecked: true as const, deadline, signal: permission.signal };
  const result = await store.append(command);
  if (result.status === 'conflict') {
    throw new McpInstanceRefused('conflict', 'Observation revision mismatch');
  }
  if (result.status !== 'appended') throw new Error('Observation append unconfirmed');
  const saved = await readEventAt(store, event.subject, result.sequence, performance.now() + 10_000);
  if (!saved) throw new Error('Saved observation unavailable');
  return checkSavedObservation(saved, event);
}
