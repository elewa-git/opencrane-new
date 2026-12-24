/** @file Exercise readers that must refuse damaged history before applying any changes. */
import type { EventEnvelope } from '@opencrane/events-envelope/types';

/**
 * Replace a valid record's data after the writer has checked it.
 * Use a fresh test event. Never change a shared example or a record from another test.
 */
export function damageEventData(event: EventEnvelope, replacement: null | number | [])
{
  if (!Reflect.set(event, 'data', replacement))
    throw new Error('The test needs a writable copy of the saved event');
}
