/** @file Check the saved tool instance against the caller’s silo, profile and server. */
import type { z } from 'zod';

import { mcpInstanceStartSchema } from '@opencrane/events/mcp-instance';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { applyMcpInstance, type McpInstanceState } from '@opencrane/projections/mcp-instances';
import { history, wrongSilo } from '@opencrane/event-store/event-history';

import { McpInstanceRefused } from './refusal.ts';

const referenceSchema = mcpInstanceStartSchema.pick({
  instanceId: true, profileId: true, serverId: true,
});

/** Match the saved instance to the requested profile and server. */
export async function readMcpInstance(store: EventStore, silo: string,
  raw: z.input<typeof referenceSchema>)
{
  const reference = referenceSchema.parse(raw);
  let rows: StoredEvent[];
  try {
    rows = await history(store, `mcp-instance-${reference.instanceId}`, silo,
      performance.now() + 10_000);
  } catch (error) {
    // Hide another silo's stream in the same way as a missing instance.
    if (error instanceof Error && error.message === wrongSilo) {
      throw new McpInstanceRefused('reference', 'Instance silo mismatch');
    }
    throw error;
  }
  let state: McpInstanceState | undefined;
  for (const row of rows) state = applyMcpInstance(state, row.event, row.sequence);
  if (!state || state.start.siloId !== silo ||
      state.start.profileId !== reference.profileId || state.start.serverId !== reference.serverId) {
    throw new McpInstanceRefused('reference', 'Instance owner or reference mismatch');
  }
  return { rows, state };
}
