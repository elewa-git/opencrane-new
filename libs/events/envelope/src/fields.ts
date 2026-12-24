/** @file Read selected payload fields without rechecking the envelope during replay. */
import { z } from 'zod';

import type { EventInput } from './envelope.types.ts';

// Reuse the record check when replaying a long stream. Never cache a parsed payload.
const eventFieldsSchema = z.record(z.string(), z.unknown());

/** Reject non-object payloads before a caller reads individual event fields. */
export function data<Payload>(event: Pick<EventInput<Payload>, 'data'>): Record<string, unknown>
{
  return eventFieldsSchema.parse(event.data);
}

/** Keep invalid records distinct from failures in the fields a reader needs. */
export function readEventFields<Shape extends z.core.$ZodShape, Payload>(
  event: Pick<EventInput<Payload>, 'data'>,
  schema: z.ZodObject<Shape>,
)
{
  return schema.safeParse(eventFieldsSchema.parse(event.data));
}
