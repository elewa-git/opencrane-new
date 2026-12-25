import { sha256HexOfJson } from '@opencrane/events/digest';
import { isDeepStrictEqual } from 'node:util';
import type { EventStore } from '@opencrane/event-store/jetstream';
import { mcpInstanceStopSchema } from '@opencrane/events/mcp-instance';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { registerHandler } from '@opencrane/handlers';
import { envelope } from '@opencrane/event-store/model-event';
import { history } from '@opencrane/event-store/event-history';
import { applyMcpInstance, type McpInstanceState } from '@opencrane/projections/mcp-instances';
import type { McpKubernetes } from '@opencrane/isolation';

/** Check that the saved stop request still belongs to this run. */
async function currentStop(store: EventStore, silo: string, trigger: EventEnvelope) {
  const parsed = mcpInstanceStopSchema.safeParse(trigger.data);
  if (!parsed.success || trigger.silo !== silo || trigger.type !== 'mcp.instance_stop_requested' ||
      trigger.subject !== `mcp-instance-${parsed.data.instanceId}`) return;
  try {
    const rows = await history(store, trigger.subject, silo, performance.now() + 10_000);
    let state: McpInstanceState | undefined;
    let saved = false;
    for (const row of rows) {
      state = applyMcpInstance(state, row.event, row.sequence);
      if (row.event.type === 'mcp.instance_stop_requested') {
        saved = isDeepStrictEqual(row.event, trigger);
      }
    }
    if (!saved || state?.phase !== 'stopping' || !state.podUid ||
        state.start.runGeneration !== parsed.data.runGeneration ||
        state.start.changeRef !== parsed.data.startChangeRef) return;
    return state;
  } catch {
    throw new Error('MCP instance history unavailable');
  }
}
/** Stop the saved run and record its absence only while the request still applies. */
export function stopMcpInstanceHandler(store: EventStore, silo: string, kube: McpKubernetes) {
  /** Recheck the run after Kubernetes responds and after each conflicting write. */
  async function handle(trigger: EventEnvelope) {
    const state = await currentStop(store, silo, trigger);
    if (!state) return;
    await kube.stop(state, trigger.id);
    const id = sha256HexOfJson([silo, trigger.id]);
    for (let attempt = 0; attempt < 3; attempt++) {
      // Recheck the run after Kubernetes waits so a later start can never receive this absence.
      const current = await currentStop(store, silo, trigger);
      if (!current) return;
      const data = { instanceId: current.start.instanceId, runGeneration: current.start.runGeneration,
        startChangeRef: current.start.changeRef, workloadSpecDigest: current.start.workloadSpecDigest,
        podUid: current.podUid, state: 'absent', expectedSequence: current.sequence };
      const event = envelope(silo, trigger.subject, 'mcp.instance_observed', data, id);
      const command = { event, expectedSequence: current.sequence, historyChecked: true as const,
        deadline: performance.now() + 10_000 };
      const result = await store.append(command);
      if (result.status === 'appended') return;
      if (result.status !== 'conflict') throw new Error('MCP absence append unconfirmed');
    }
    throw new Error('MCP absence append conflicted');
  }
  return registerHandler('stop-mcp-instance', handle);
}
