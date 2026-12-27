/** @file Accept a tool worker’s report only for the live permission and original Pod. */
import { z } from 'zod';

import type { StoredEvent } from '@opencrane/event-store/contract';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { readEventAt } from '@opencrane/event-store-reads-positions/at';
import { serverEvent } from '@opencrane/event-store-commands/server-event';
import { AppendStatus } from '@opencrane/event-store-receipts';
import {
  McpInstanceEventType,
  mcpInstanceObservedSchema,
  mcpInstanceStartSchema,
  mcpInstanceStopSchema,
} from '@opencrane/events-tools-instances';
import { PrincipalKind } from '@opencrane/events-envelope';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { recordIdSchema as id } from '@opencrane/events-fields/ids';
import {
  applyMcpInstance, McpInstancePhase, type McpInstanceState,
} from '@opencrane/projections-tools-instances';

import { McpInstanceOutcome } from '@opencrane/tools-instances-results/outcome';
import { readMcpInstance } from './mcp-instance.ts';
import { McpInstanceRefusal, McpInstanceRefused } from '@opencrane/tools-instances-results/refusal';

const observationReadTimeoutMs = 10_000;
const payloadMismatch = 'Observation payload mismatch';
const revisionMismatch = 'Observation revision mismatch';
const reportFields = mcpInstanceObservedSchema.keyof();
const expectedSequence = mcpInstanceStopSchema.shape.expectedSequence;
const runIdentity = mcpInstanceStartSchema.pick({
  instanceId: true, siloId: true, userId: true, profileId: true, serverId: true,
  startupAccessGeneration: true, runGeneration: true, workloadSpecDigest: true,
});
const registrationSchema = runIdentity.extend({
  startChangeRef: id, podUid: id, workerId: id, expectedSequence,
});
type Registration = z.infer<typeof registrationSchema>;
/** End this worker’s right to report at expiry or as soon as it is replaced. */
interface WorkerPermission
{
  /** Use the expiry time in milliseconds from the pass issued by Server. */
  expiresAt: number;
  /** Abort pending writes as soon as a replacement takes over this run. */
  signal: AbortSignal;
}
const observationSchema = z.strictObject({
  changeRef: id,
  expectedSequence,
  state: mcpInstanceObservedSchema.shape.state,
  reason: mcpInstanceObservedSchema.shape.reason,
});

/** Require the registered worker and Pod to match the saved run. */
function checkWorker(silo: string, worker: Registration, state: McpInstanceState)
{
  const start = state.start;
  if (silo !== worker.siloId || start.userId !== worker.userId ||
      start.startupAccessGeneration !== worker.startupAccessGeneration ||
      start.runGeneration !== worker.runGeneration || start.changeRef !== worker.startChangeRef ||
      start.workloadSpecDigest !== worker.workloadSpecDigest ||
      (state.podUid !== undefined && state.podUid !== worker.podUid) ||
      state.phase === McpInstancePhase.Sleeping) {
    throw new McpInstanceRefused(McpInstanceRefusal.Conflict, 'Worker instance mismatch');
  }
}

/** Check a worker against the instance before accepting observations. */
export async function mcpInstanceWorkerRegistration(store: EventStore, silo: string,
  raw: Registration)
{
  const worker = registrationSchema.parse(raw);
  const reference = { instanceId: worker.instanceId, profileId: worker.profileId,
    serverId: worker.serverId };
  const { state } = await readMcpInstance(store, silo, reference);
  checkWorker(silo, worker, state);
  if (state.sequence !== worker.expectedSequence) {
    throw new McpInstanceRefused(McpInstanceRefusal.Conflict, 'Worker revision mismatch');
  }
  return worker;
}

/** Recover an earlier observation only when the full request agrees. */
function checkSavedObservation(saved: StoredEvent, attempted: EventEnvelope)
{
  const event = saved.event;
  if (event.silo !== attempted.silo || event.subject !== attempted.subject ||
      event.type !== attempted.type || event.commandId !== attempted.commandId ||
      event.principal?.kind !== PrincipalKind.System || event.principal.id !== attempted.principal?.id) {
    throw new McpInstanceRefused(McpInstanceRefusal.Conflict, payloadMismatch);
  }
  const savedData = mcpInstanceObservedSchema.parse(event.data);
  const attemptedData = mcpInstanceObservedSchema.parse(attempted.data);
  // A missing reason and an omitted optional field on the wire both read as undefined.
  for (const field of reportFields.options) {
    if (savedData[field] !== attemptedData[field])
      throw new McpInstanceRefused(McpInstanceRefusal.Conflict, payloadMismatch);
  }
  return { status: McpInstanceOutcome.Applied, sequence: saved.sequence,
    runGeneration: savedData.runGeneration };
}

/** Accept status only from the current worker while its permission remains valid. */
export async function mcpInstanceObservation(store: EventStore, silo: string,
  worker: Registration, permission: WorkerPermission,
  raw: z.input<typeof observationSchema>)
{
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
  const fields = { commandId: input.changeRef, silo,
    subject: `mcp-instance-${worker.instanceId}`, type: McpInstanceEventType.Observed, data,
    principal: { kind: PrincipalKind.System, id: worker.workerId } };
  const event: EventEnvelope = serverEvent(fields);
  /** Find a previous report under this observation reference. */
  function sameChange(row: StoredEvent)
  {
    return row.event.commandId === input.changeRef;
  }
  const original = current.rows.find(sameChange);
  // Refuse expired or replaced passes after reading saved history.
  if (permission.signal.aborted || Date.now() >= permission.expiresAt) {
    throw new McpInstanceRefused(McpInstanceRefusal.Conflict, 'Worker expired or replaced');
  }
  if (original)
    return checkSavedObservation(original, event);
  if (input.expectedSequence !== current.state.sequence) {
    throw new McpInstanceRefused(McpInstanceRefusal.Conflict, revisionMismatch);
  }
  try {
    applyMcpInstance(current.state, event, current.state.sequence + 1);
  } catch {
    throw new McpInstanceRefused(McpInstanceRefusal.Conflict, 'Observation does not match the saved run');
  }
  const remainingLifetime = Math.max(0, permission.expiresAt - Date.now());
  const deadline = performance.now() + remainingLifetime;
  const command = { event, expectedSequence: current.state.sequence,
    historyChecked: true as const, deadline, signal: permission.signal };
  const result = await store.append(command);
  if (result.status === AppendStatus.Conflict) {
    throw new McpInstanceRefused(McpInstanceRefusal.Conflict, revisionMismatch);
  }
  if (result.status !== AppendStatus.Appended)
    throw new Error('Observation append unconfirmed');
  const readDeadline = performance.now() + observationReadTimeoutMs;
  const saved = await readEventAt(store, event.subject, result.sequence, readDeadline);
  if (!saved)
    throw new Error('Saved observation unavailable');
  return checkSavedObservation(saved, event);
}
