/** @file Record only tool observations that match the checked decision and dispatch start. */
import { constants } from 'node:os';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import type { AppendCommand, StoredEvent } from '@opencrane/event-store';
import { decisionRecordedDataSchema } from '@opencrane/events/decision-recorded';
import { toolDispatchRecordedDataSchema } from '@opencrane/events/tool-dispatch';
import type { EventEnvelope } from '@opencrane/events/envelope';
import { type BudgetActor } from './budgets/actor.ts';
import { envelope } from '@opencrane/event-store';
import { history } from '@opencrane/event-store';

export const toolObservationSchema = z.object({
  id: z.uuid(), toolOutcome: z.enum(['not_dispatched', 'responded', 'outcome_unknown']),
  evidence: z.enum([
    'connection_refused', 'dispatch_refused', 'response_received', 'transport_uncertain',
  ]),
  observedAt: z.iso.datetime(), durationMs: z.int().nonnegative(),
}).strict();

function durationMilliseconds(line: string) {
  const duration = /\bduration=(\d+(?:\.\d+)?)(ns|µs|ms|s)(?=\s|$)/u.exec(line);
  if (!duration) return undefined;
  const scales: Record<string, number> = { ns: 0.000001, µs: 0.001, ms: 1, s: 1000 };
  const milliseconds = Math.ceil(Number(duration[1]) * scales[duration[2]!]!);
  if (!Number.isSafeInteger(milliseconds)) return undefined;
  return milliseconds;
}

/**
 * Read dispatch evidence from a gateway log entry. A response proves that the server replied but
 * leaves the tool’s business result unverified.
 */
export function toolObservation(line: string) {
  if (!/\broute=default\/mcp-/u.test(line)) return;
  const id = z.uuid().safeParse(/\btoolRequestId="([^"]+)"/u.exec(line)?.[1]);
  const observedAt = z.iso.datetime().safeParse(line.split(/\s/u)[0]);
  const durationMs = durationMilliseconds(line);
  if (!id.success || !observedAt.success || durationMs === undefined) return;
  let toolOutcome: 'not_dispatched' | 'responded' | 'outcome_unknown' = 'outcome_unknown';
  let evidence: 'connection_refused' | 'response_received' | 'transport_uncertain' =
    'transport_uncertain';
  // Accept only the pinned gateway's refused TCP connection, before any HTTP bytes can leave.
  const refused = constants.errno.ECONNREFUSED;
  if (line.includes(`error="upstream call failed: Connect: Connection refused (os error ${refused})"`)) {
    toolOutcome = 'not_dispatched';
    evidence = 'connection_refused';
  } else if (!/\berror=/u.test(line) && /\bhttp.status=\d{3}(?=\s|$)/u.test(line)) {
    toolOutcome = 'responded';
    evidence = 'response_received';
  }
  return { id: id.data, toolOutcome, evidence, observedAt: observedAt.data,
    durationMs };
}

export async function recordToolObservation(actor: BudgetActor,
  observation: z.infer<typeof toolObservationSchema>, deadline = Infinity) {
  await recordObservation(actor, toolObservationSchema.parse(observation), undefined, deadline);
}

type AdapterBinding = NonNullable<z.infer<typeof toolDispatchRecordedDataSchema>['adapter']>;
type Observation = Omit<z.infer<typeof toolObservationSchema>, 'evidence'> & {
  evidence: z.infer<typeof toolDispatchRecordedDataSchema>['evidence'];
};

export async function recordAdapterObservation(actor: BudgetActor,
  binding: AdapterBinding & { silo: string }, observation: Observation, deadline = Infinity) {
  if (binding.silo !== actor.silo) throw new Error('Tool dispatch evidence unavailable');
  const { silo: _silo, ...adapter } = binding;
  await recordObservation(actor, observation, adapter, deadline);
}

/** Reconcile a lost append reply against the same observation without resending the call. */
async function recordObservation(actor: BudgetActor, observation: Observation,
  adapter: AdapterBinding | undefined, deadline: number) {
  const subject = `decision-${observation.id}`;
  const rows = await history(actor.store, subject, actor.silo, deadline);
  const context = observationContext(rows, observation, adapter);
  if (!context) return;
  const { decisionEvent, decision, start } = context;
  const eventId = `${observation.id}:tool-dispatch`;
  /** Look for the one observation linked to this request. */
  function alreadyRecorded(row: typeof rows[number]) {
    return row.event.id === eventId;
  }
  const recorded = rows.find(alreadyRecorded);
  if (recorded) {
    if (adapter) requireSameAdapter(recorded.event, observation, adapter);
    return;
  }
  const lastEvent = rows.at(-1)?.event;
  const startId = `${observation.id}:tool-dispatch-started`;
  // Close only this saved start, including when its append reply was lost.
  const refused = refusedBeforeSend(observation.evidence);
  if (refused &&
      (lastEvent?.type !== 'tool.dispatch_started' || lastEvent.id !== startId)) {
    return;
  }
  const approvalId = decisionEvent.correlation.approval;
  const dispatchDetails = {
    conversationId: decision.conversationId, turnId: decision.turnId,
    callId: decision.callId, serverId: decision.serverId, toolName: decision.toolName,
    requestId: decision.requestId, logicalRequestId: decision.logicalRequestId,
    ...(approvalId === undefined ? {} : { approvalId }),
    outcome: observation.toolOutcome, evidence: observation.evidence,
    startedAt: adapter ? start!.time : decisionEvent.time, durationMs: observation.durationMs,
    ...(adapter ? { adapter } : {}),
  };
  const data = toolDispatchRecordedDataSchema.parse(dispatchDetails);
  const event = envelope(actor.silo, subject, 'tool.dispatch_recorded', data, eventId);
  event.time = observation.observedAt;
  const command = observationCommand(event, rows.at(-1)!.sequence, deadline);
  try {
    const result = await actor.store.append(command);
    if (result.status === 'appended') return;
  } catch {
    // Read the original record after a lost save reply. Never send the tool again.
  }
  const savedRows = await history(actor.store, subject, actor.silo, deadline);
  const saved = savedRows.find(alreadyRecorded);
  if (!saved || !isDeepStrictEqual(saved.event.data, data)) {
    throw new Error('Tool dispatch evidence unavailable');
  }
}

function observationCommand(event: EventEnvelope, expectedSequence: number, deadline: number) {
  const command: AppendCommand = { event, expectedSequence };
  if (Number.isFinite(deadline)) {
    command.deadline = deadline;
  }
  return command;
}

function observationContext(rows: StoredEvent[], observation: Observation,
  adapter: AdapterBinding | undefined) {
  const decisionEvent = rows[0]?.event;
  if (decisionEvent?.type !== 'decision.recorded') {
    if (adapter) throw new Error('Tool dispatch evidence unavailable');
    return;
  }
  const decision = decisionRecordedDataSchema.parse(decisionEvent.data);
  if (decision.route !== 'mcp' || decision.outcome !== 'allow' || !decision.logicalRequestId) {
    if (adapter) throw new Error('Tool dispatch evidence unavailable');
    return;
  }
  function isStart(row: typeof rows[number]) {
    return row.event.type === 'tool.dispatch_started';
  }
  const start = rows.find(isStart)?.event;
  const startData = z.record(z.string(), z.unknown()).safeParse(start?.data);
  if (!adapter && startData.success && startData.data['adapter'] === 'remote_https') return;
  if (adapter) requireAdapterStart(decisionEvent, start, observation, adapter);
  return { decisionEvent, decision, start };
}

function requireAdapterStart(decision: EventEnvelope, start: EventEnvelope | undefined,
  observation: Observation, adapter: AdapterBinding) {
  const data = decisionRecordedDataSchema.parse(decision.data);
  const expectedStart = { requestId: observation.id, serverId: data.serverId,
    connectionId: adapter.connectionId, generation: adapter.generation,
    recordDigest: adapter.recordDigest, reviewRevision: adapter.reviewRevision,
    adapter: 'remote_https' };
  const startData = z.record(z.string(), z.unknown()).safeParse(start?.data);
  function differs([field, value]: [string, unknown]) {
    return !startData.success || startData.data[field] !== value;
  }
  const fields = Object.entries(expectedStart);
  if (decision.id !== adapter.decisionId || data.requestId !== observation.id ||
      start?.id !== adapter.startId || fields.some(differs)) {
    throw new Error('Tool dispatch evidence unavailable');
  }
}

/** Refuse a repeat callback if the connection, evidence or outcome changed. */
function requireSameAdapter(event: EventEnvelope, observation: Observation,
  adapter: AdapterBinding) {
  const saved = toolDispatchRecordedDataSchema.parse(event.data);
  if (!isDeepStrictEqual(saved.adapter, adapter) ||
      saved.evidence !== observation.evidence || saved.outcome !== observation.toolOutcome) {
    throw new Error('Tool dispatch evidence unavailable');
  }
}

function refusedBeforeSend(evidence: Observation['evidence']) {
  return evidence === 'dispatch_refused' || evidence === 'adapter_dispatch_refused';
}
