/** @file Read selected payload fields without rechecking the envelope during replay. */
import { z } from 'zod';

import type { EventFields, EventInput } from './envelope.types.ts';

const reservedPrototypeKey = '__proto__';
const recordSchema = z.custom<object>(z.util.isPlainObject);
const fieldNameSchema = z.string();

/** Reject enumerable symbol keys, which have no representation in a saved event. */
function checkKeys(record: object)
{
  const symbols = Object.getOwnPropertySymbols(record);
  for (const key of symbols)
  {
    if (Object.prototype.propertyIsEnumerable.call(record, key))
      fieldNameSchema.parse(key);
  }
}

/** Reject non-object payloads before a caller reads individual event fields. */
export function data<Payload>(event: Pick<EventInput<Payload>, 'data'>): EventFields<Payload>;
/** Copy string fields once, without running a getter on the reserved prototype key. */
export function data<Payload>(event: Pick<EventInput<Payload>, 'data'>): object
{
  const payload = event.data;
  const record = recordSchema.parse(payload);
  checkKeys(record);
  const fields: Partial<Payload> = {};
  for (const key in payload)
  {
    if (key !== reservedPrototypeKey && Object.hasOwn(record, key))
      fields[key] = payload[key];
  }
  return fields;
}

/** Keep invalid records distinct from failures in the fields a reader needs. */
export function readEventFields<Shape extends z.core.$ZodShape, Payload>(
  event: Pick<EventInput<Payload>, 'data'>,
  schema: z.ZodObject<Shape>,
)
{
  return schema.safeParse(data(event));
}
