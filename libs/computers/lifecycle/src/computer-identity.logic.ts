/** @file Tell which generation of a computer and which Pod the saved events refer to. */
import type { StoredEvent } from '@opencrane/event-store/contract';
import { computerClaimed } from '@opencrane/events-computers/lifecycle';

import type { ComputerState } from './models/computer-state.model.ts';

/** Count each saved claim as a separate computer generation. */
export function containsClaim(row: StoredEvent): boolean
{
  return row.event.type === computerClaimed;
}

/** Use the generation from the most recent claim and reject incomplete claims. */
export function generation(events: StoredEvent[]): number
{
  const claim = events.findLast(containsClaim);
  const data = claim?.event.data;
  const value: unknown = typeof data === 'object' && data !== null ? Reflect.get(data, 'generation') : undefined;
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1)
    throw new Error('Missing computer generation');
  return value;
}

/** Use the last saved Pod identity to detect a replacement. */
export function readyPodUid(state: ComputerState): string | undefined
{
  const data = state.ready?.data;
  if (typeof data !== 'object' || data === null || !('podUid' in data))
    return undefined;
  const podUid = data['podUid'];
  if (typeof podUid === 'string')
    return podUid;
  return undefined;
}
