/** @file Distinguish a concurrent tool admission from a change to the approved route. */
import { ToolAdmissionEventType } from '@opencrane/events-tools-calls/dispatch';
import type { EventStore } from '@opencrane/event-store/jetstream';

import type { ApprovedPosition } from './mcp-position.types.ts';

const policyChanged = 'MCP policy changed';

/** Allow another call to start without accepting a changed review or policy. */
export async function requireOnlyAdmissions(
  store: EventStore,
  saved: ApprovedPosition,
  toPosition: number,
  deadline: number,
): Promise<void>
{
  const { silo, subject, position: fromPosition } = saved;
  if (toPosition === fromPosition)
    return;
  if (toPosition < fromPosition)
    throw new Error(policyChanged);
  let checkedPosition = fromPosition;
  const changes = store.readStream(subject, fromPosition + 1, deadline);
  for await (const row of changes)
  {
    if (row.sequence > toPosition)
      break;
    if (row.event.silo !== silo || row.event.type !== ToolAdmissionEventType.DispatchAdmitted) {
      throw new Error(policyChanged);
    }
    checkedPosition = row.sequence;
  }
  if (checkedPosition !== toPosition)
    throw new Error('MCP position unavailable');
}

/** Check a saved position while allowing another tool call to start. */
export async function requireTrackedPosition(
  store: EventStore,
  saved: ApprovedPosition,
  serverId: string,
  deadline: number,
): Promise<void>
{
  const currentPosition = await store.head(saved.subject, deadline);
  if (saved.subject === `mcp-${serverId}`)
  {
    await requireOnlyAdmissions(store, saved, currentPosition, deadline);
    return;
  }
  if (currentPosition !== saved.position)
    throw new Error('MCP position changed');
}

/** Recheck every stream used to approve a credential. Stop at the first change to access. */
export async function requireTrackedPositions(
  store: EventStore,
  silo: string,
  positions: ReadonlyMap<string, number>,
  serverId: string,
  deadline: number,
): Promise<void>
{
  for (const [subject, position] of positions)
  {
    const saved = { silo, subject, position };
    await requireTrackedPosition(store, saved, serverId, deadline);
  }
}
