/** @file Check the saved tool instance against the caller’s silo, profile and server. */
import { z } from 'zod';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { applyMcpInstance, type McpInstanceState } from '@opencrane/projections/mcp-instances';
import { history } from '@opencrane/event-store/event-history';

import { McpInstanceRefused } from './refusal.ts';

const id = recordIdSchema;
const referenceSchema = z.strictObject({ instanceId: z.string().regex(/^[a-f0-9]{64}$/u),
  profileId: id, serverId: id });

/** Match the saved instance to the requested profile and server. */
export async function readMcpInstance(store: EventStore, silo: string, raw: z.input<typeof referenceSchema>) {
  const reference = referenceSchema.parse(raw);
  let rows: StoredEvent[];
  try {
    rows = await history(store, `mcp-instance-${reference.instanceId}`, silo,
      performance.now() + 10_000);
  } catch (error) {
    // Hide another silo's stream in the same way as a missing instance.
    if (error instanceof Error && error.message === 'Wrong silo') {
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
