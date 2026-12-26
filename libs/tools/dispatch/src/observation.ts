/** @file Distinguish what the gateway saw from what a remote adapter can confirm. */
import { constants } from 'node:os';

import { z } from 'zod';

import {
  ToolDispatchEvidence,
  ToolDispatchOutcome,
  toolDispatchRecordedDataSchema,
} from '@opencrane/events-tools-calls/dispatch';

const dispatchFields = toolDispatchRecordedDataSchema.shape;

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

type GatewayObservation = z.infer<typeof toolObservationSchema>;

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

// Adapted from OpenCrane 1 commit 10abd0ef6182f36bec13d8f1358e43b15ead7cd5.
/** Match the transport result to the evidence Models saves for this request. */
export function remoteEvidence(
  outcome: typeof ToolDispatchOutcome[keyof typeof ToolDispatchOutcome],
)
{
  if (outcome === ToolDispatchOutcome.NotDispatched)
  {
    return ToolDispatchEvidence.AdapterDispatchRefused;
  }
  if (outcome === ToolDispatchOutcome.Responded)
  {
    return ToolDispatchEvidence.AdapterResponseReceived;
  }
  return ToolDispatchEvidence.AdapterTransportUncertain;
}
