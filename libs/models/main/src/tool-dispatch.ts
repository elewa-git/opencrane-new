/** @file Record only tool observations that match the checked decision and dispatch start. */
import { constants } from 'node:os';
import { isDeepStrictEqual } from 'node:util';

import { z } from 'zod';

import { envelope, history, type AppendCommand, type StoredEvent } from '@opencrane/event-store';
import { decisionRecordedDataSchema } from '@opencrane/events/decision-recorded';
import { DecisionEventType, DecisionOutcome, DecisionRoute } from '@opencrane/events-decisions';
import type { EventEnvelope } from '@opencrane/events/envelope';
import {
  remoteDispatchAdapter,
  ToolDispatchEvidence,
  ToolDispatchOutcome,
  toolDispatchRecordedDataSchema,
  toolDispatchStartedDataSchema,
} from '@opencrane/events/tool-dispatch';

import type { BudgetActor } from './budgets/actor.ts';

const dispatchFields = toolDispatchRecordedDataSchema.shape;
const unavailable = 'Tool dispatch evidence unavailable';
const appended = 'appended';

/** Accept gateway log evidence only. A remote adapter must supply its own binding. */
export const toolObservationSchema = z.strictObject({
  id: dispatchFields.requestId,
  toolOutcome: dispatchFields.outcome,
  evidence: dispatchFields.evidence.extract([
    ToolDispatchEvidence.ConnectionRefused,
    ToolDispatchEvidence.DispatchRefused,
    ToolDispatchEvidence.ResponseReceived,
    ToolDispatchEvidence.TransportUncertain,
  ]),
  observedAt: dispatchFields.startedAt,
  durationMs: dispatchFields.durationMs,
});

type DispatchContext = {
  decisionEvent: EventEnvelope;
  decision: z.infer<typeof decisionRecordedDataSchema>;
  start: EventEnvelope | undefined;
};
type GatewayObservation = z.infer<typeof toolObservationSchema>;
type RecordedDispatch = z.infer<typeof toolDispatchRecordedDataSchema>;
type AdapterBinding = NonNullable<RecordedDispatch['adapter']>;
type Observation = Omit<GatewayObservation, 'evidence'> & {
  evidence: RecordedDispatch['evidence'];
};

const millisecondsPerUnit: Record<string, number> = {
  ns: 0.000001,
  µs: 0.001,
  ms: 1,
  s: 1000,
};

/** Round a gateway duration up so that a fraction of a millisecond still counts. */
function durationMilliseconds(line: string): number | undefined
{
  const duration = /\bduration=(\d+(?:\.\d+)?)(ns|µs|ms|s)(?=\s|$)/u.exec(line);
  if (!duration)
  {
    return;
  }
  const scale = millisecondsPerUnit[duration[2]!]!;
  const milliseconds = Math.ceil(Number(duration[1]) * scale);
  if (Number.isSafeInteger(milliseconds))
  {
    return milliseconds;
  }
  return undefined;
}

/** Recognise only the pinned gateway's TCP refusal before any HTTP bytes could leave. */
function connectionRefused(line: string): boolean
{
  const refused = constants.errno.ECONNREFUSED;
  const reason = `upstream call failed: Connect: Connection refused (os error ${refused})`;
  return line.includes(`error="${reason}"`);
}

/** Report a transport response without claiming that the tool succeeded. */
export function toolObservation(line: string): GatewayObservation | undefined
{
  if (!/\broute=default\/mcp-/u.test(line))
  {
    return;
  }
  const request = /\btoolRequestId="([^"]+)"/u.exec(line);
  const id = dispatchFields.requestId.safeParse(request?.[1]);
  const observedAt = toolObservationSchema.shape.observedAt.safeParse(line.split(/\s/u)[0]);
  const durationMs = durationMilliseconds(line);
  if (!id.success || !observedAt.success || durationMs === undefined)
  {
    return;
  }
  let toolOutcome: GatewayObservation['toolOutcome'] = ToolDispatchOutcome.OutcomeUnknown;
  let evidence: GatewayObservation['evidence'] = ToolDispatchEvidence.TransportUncertain;
  if (connectionRefused(line))
  {
    toolOutcome = ToolDispatchOutcome.NotDispatched;
    evidence = ToolDispatchEvidence.ConnectionRefused;
  }
  else if (!/\berror=/u.test(line) && /\bhttp.status=\d{3}(?=\s|$)/u.test(line))
  {
    toolOutcome = ToolDispatchOutcome.Responded;
    evidence = ToolDispatchEvidence.ResponseReceived;
  }
  return { id: id.data, toolOutcome, evidence, observedAt: observedAt.data, durationMs };
}

/** Reject adapter evidence from the gateway log before reading the decision stream. */
export async function recordToolObservation(
  actor: BudgetActor,
  observation: GatewayObservation,
  deadline = Infinity,
): Promise<void>
{
  const checked = toolObservationSchema.parse(observation);
  await recordObservation(actor, checked, undefined, deadline);
}

/** Refuse a callback for a different silo before consulting the local decision. */
export async function recordAdapterObservation(
  actor: BudgetActor,
  binding: AdapterBinding & { silo: string },
  observation: Observation,
  deadline = Infinity,
): Promise<void>
{
  if (binding.silo !== actor.silo)
  {
    throw new Error(unavailable);
  }
  const { silo: _silo, ...adapter } = binding;
  await recordObservation(actor, observation, adapter, deadline);
}

/** Reconcile a lost append reply against the same observation without resending the call. */
async function recordObservation(
  actor: BudgetActor,
  observation: Observation,
  adapter: AdapterBinding | undefined,
  deadline: number,
): Promise<void>
{
  const subject = `decision-${observation.id}`;
  const rows = await history(actor.store, subject, actor.silo, deadline);
  const context = observationContext(rows, observation, adapter);
  if (!context)
  {
    return;
  }
  const eventId = `${observation.id}:tool-dispatch`;

  /** Look for the one observation linked to this request. */
  function alreadyRecorded(row: StoredEvent): boolean
  {
    return row.event.id === eventId;
  }

  const recorded = rows.find(alreadyRecorded);
  if (recorded)
  {
    if (adapter)
    {
      requireSameAdapter(recorded.event, observation, adapter);
    }
    return;
  }

  const last = rows.at(-1)!;
  const startId = `${observation.id}:tool-dispatch-started`;
  // Close only this saved start, including when its append reply was lost.
  if (refusedBeforeSend(observation.evidence) && (!isStart(last) || last.event.id !== startId))
  {
    return;
  }
  const data = observationData(context, observation, adapter);
  const event = envelope(actor.silo, subject, DecisionEventType.ToolDispatchRecorded, data, eventId);
  event.time = observation.observedAt;
  const command = observationCommand(event, last.sequence, deadline);
  let appendFailure: Error | undefined;
  try
  {
    const result = await actor.store.append(command);
    if (result.status === appended)
    {
      return;
    }
  }
  catch (cause)
  {
    appendFailure = new Error(unavailable, { cause });
  }
  const savedRows = await history(actor.store, subject, actor.silo, deadline);
  const saved = savedRows.find(alreadyRecorded);
  if (!saved || !isDeepStrictEqual(saved.event.data, data))
  {
    throw appendFailure ?? new Error(unavailable);
  }
}

/** Preserve the original request and approval when saving the transport outcome. */
function observationData(
  context: DispatchContext,
  observation: Observation,
  adapter: AdapterBinding | undefined,
): RecordedDispatch
{
  const { decisionEvent, decision, start } = context;
  const approvalId = decisionEvent.correlation.approval;
  const dispatchDetails = {
    conversationId: decision.conversationId,
    turnId: decision.turnId,
    callId: decision.callId,
    serverId: decision.serverId,
    toolName: decision.toolName,
    requestId: decision.requestId,
    logicalRequestId: decision.logicalRequestId,
    ...(approvalId === undefined ? {} : { approvalId }),
    outcome: observation.toolOutcome,
    evidence: observation.evidence,
    startedAt: adapter ? start!.time : decisionEvent.time,
    durationMs: observation.durationMs,
    ...(adapter ? { adapter } : {}),
  };
  return toolDispatchRecordedDataSchema.parse(dispatchDetails);
}

/** Preserve the caller's deadline for saving the observation. */
function observationCommand(
  event: EventEnvelope,
  expectedSequence: number,
  deadline: number,
): AppendCommand
{
  const command: AppendCommand = { event, expectedSequence };
  if (Number.isFinite(deadline))
  {
    command.deadline = deadline;
  }
  return command;
}

/** Ignore unrelated gateway lines and refuse an adapter callback without a matching decision. */
function unrelatedObservation(adapter: AdapterBinding | undefined): undefined
{
  if (adapter)
  {
    throw new Error(unavailable);
  }
  return undefined;
}

/** Match the start of a published tool call independently of its eventual outcome. */
function isStart(row: StoredEvent): boolean
{
  return row.event.type === DecisionEventType.ToolDispatchStarted;
}

/** Only a permitted tool call can acquire a dispatch result. */
function observationContext(
  rows: StoredEvent[],
  observation: Observation,
  adapter: AdapterBinding | undefined,
): DispatchContext | undefined
{
  const decisionEvent = rows[0]?.event;
  if (decisionEvent?.type !== DecisionEventType.Recorded)
  {
    return unrelatedObservation(adapter);
  }
  const decision = decisionRecordedDataSchema.parse(decisionEvent.data);
  if (decision.route !== DecisionRoute.Mcp || decision.outcome !== DecisionOutcome.Allow ||
      !decision.logicalRequestId)
  {
    return unrelatedObservation(adapter);
  }
  const start = rows.find(isStart)?.event;
  const context = { decisionEvent, decision, start };
  if (adapter)
  {
    requireAdapterStart(context, observation, adapter);
  }
  else if (start)
  {
    const checked = toolDispatchStartedDataSchema.safeParse(start.data);
    if (!checked.success || checked.data.adapter === remoteDispatchAdapter)
    {
      return;
    }
  }
  return context;
}

/** Require the exact connection and review that the gateway saved before sending. */
function requireAdapterStart(
  context: DispatchContext,
  observation: Observation,
  adapter: AdapterBinding,
): void
{
  const { decisionEvent, decision, start } = context;
  if (decisionEvent.id !== adapter.decisionId || decision.requestId !== observation.id ||
      start?.id !== adapter.startId)
  {
    throw new Error(unavailable);
  }
  const expected = {
    requestId: observation.id,
    serverId: decision.serverId,
    connectionId: adapter.connectionId,
    generation: adapter.generation,
    recordDigest: adapter.recordDigest,
    reviewRevision: adapter.reviewRevision,
    adapter: remoteDispatchAdapter,
  };
  const checked = toolDispatchStartedDataSchema.safeParse(start.data);
  if (!checked.success || !isDeepStrictEqual(checked.data, expected))
  {
    throw new Error(unavailable);
  }
}

/** Refuse a repeat callback if the connection, evidence or outcome changed. */
function requireSameAdapter(
  event: EventEnvelope,
  observation: Observation,
  adapter: AdapterBinding,
): void
{
  const saved = toolDispatchRecordedDataSchema.parse(event.data);
  if (!isDeepStrictEqual(saved.adapter, adapter) ||
      saved.evidence !== observation.evidence || saved.outcome !== observation.toolOutcome)
  {
    throw new Error(unavailable);
  }
}

/** Only explicit refusal before a send can close a start without a network observation. */
function refusedBeforeSend(evidence: Observation['evidence']): boolean
{
  return evidence === ToolDispatchEvidence.DispatchRefused ||
    evidence === ToolDispatchEvidence.AdapterDispatchRefused;
}
