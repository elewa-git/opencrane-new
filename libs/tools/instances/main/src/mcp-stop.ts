/** @file Finish a saved stop only while the same tool run and Pod are still current. */
import { isDeepStrictEqual } from 'node:util';

import { history } from '@opencrane/event-store/event-history';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { envelope } from '@opencrane/event-store/model-event';
import { AppendStatus } from '@opencrane/event-store-receipts';
import { sha256HexOfJson } from '@opencrane/events-digest';
import {
  McpInstanceEventType, McpObservation, mcpInstanceStopSchema,
} from '@opencrane/events-tools-instances';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { registerHandler } from '@opencrane/handlers/registration';
import type { McpKubernetes } from '@opencrane/isolation-workloads-kubernetes/mcp';
import {
  applyMcpInstance, McpInstancePhase, type McpInstanceState,
} from '@opencrane/projections-tools-instances';

const maximumStopAttempts = 3;
const observationWriteTimeoutMs = 10_000;
const stopHandlerName = 'stop-mcp-instance';

/** Check that the saved stop request still belongs to this run. */
async function currentStop(store: EventStore, silo: string, trigger: EventEnvelope)
{
  const parsed = mcpInstanceStopSchema.safeParse(trigger.data);
  if (!parsed.success || trigger.silo !== silo || trigger.type !== McpInstanceEventType.StopRequested ||
      trigger.subject !== `mcp-instance-${parsed.data.instanceId}`)
    return;
  try {
    const rows = await history(store, trigger.subject, silo, performance.now() + 10_000);
    let state: McpInstanceState | undefined;
    let saved = false;
    for (const row of rows) {
      state = applyMcpInstance(state, row.event, row.sequence);
      if (row.event.type === McpInstanceEventType.StopRequested) {
        saved = isDeepStrictEqual(row.event, trigger);
      }
    }
    if (!saved || state?.phase !== McpInstancePhase.Stopping || !state.podUid ||
        state.start.runGeneration !== parsed.data.runGeneration ||
        state.start.changeRef !== parsed.data.startChangeRef)
      return;
    return state;
  } catch {
    throw new Error('MCP instance history unavailable');
  }
}
/** Stop the saved run and record its absence only while the request still applies. */
export function stopMcpInstanceHandler(store: EventStore, silo: string, kube: McpKubernetes)
{
  /** Recheck the run after Kubernetes responds and after each conflicting write. */
  async function handle(trigger: EventEnvelope)
  {
    const state = await currentStop(store, silo, trigger);
    if (!state)
      return;
    await kube.stop(state, trigger.id);
    const id = sha256HexOfJson([silo, trigger.id]);
    for (let attempt = 0; attempt < maximumStopAttempts; attempt++) {
      // Recheck the run after Kubernetes waits so a later start can never receive this absence.
      const current = await currentStop(store, silo, trigger);
      if (!current)
        return;
      const data = { instanceId: current.start.instanceId, runGeneration: current.start.runGeneration,
        startChangeRef: current.start.changeRef, workloadSpecDigest: current.start.workloadSpecDigest,
        podUid: current.podUid, state: McpObservation.Absent, expectedSequence: current.sequence };
      const event = envelope(silo, trigger.subject, McpInstanceEventType.Observed, data, id);
      const command = { event, expectedSequence: current.sequence, historyChecked: true as const,
        deadline: performance.now() + observationWriteTimeoutMs };
      const result = await store.append(command);
      if (result.status === AppendStatus.Appended)
        return;
      if (result.status !== AppendStatus.Conflict)
        throw new Error('MCP absence append unconfirmed');
    }
    throw new Error('MCP absence append conflicted');
  }
  return registerHandler(stopHandlerName, handle);
}
