/** @file Prepare incomplete or damaged event data for replay tests. */
import { z } from 'zod';

import type { EventEnvelope } from '../src/envelope.types.ts';

/** Read a mutable copy of the saved fields before a test alters a valid event. */
export const savedEventFields = z.record(z.string(), z.json());

/**
 * Replace a valid record's data after the writer has checked it.
 * Use a fresh test event. Never change a shared example or a record from another test.
 */
export function damageEventData(event: EventEnvelope, replacement: null | number | [])
{
  if (!Reflect.set(event, 'data', replacement))
    throw new Error('The test needs a writable copy of the saved event');
}
