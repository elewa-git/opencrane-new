/** @file Check a Models event against its registered contract before offering it to the log. */
import { randomUUID } from 'node:crypto';

import type { EventPayload } from '@opencrane/events-definitions/types';
import { EventSource, principalSchema } from '@opencrane/events-envelope';
import type { EventEnvelope } from '@opencrane/events-envelope/types';
import { parseEventByType } from '@opencrane/events/parse';

/**
 * Validate the models service’s event before it reaches the log, using the event identifier to
 * recognise a repeated command.
 */
export function envelope(silo: string, subject: string, type: string, payload: EventPayload,
  id: string = randomUUID(), now = new Date()): EventEnvelope
{
  const principal = { kind: principalSchema.shape.kind.enum.system, id: EventSource.Models };
  const record = { id, commandId: id, type, subject, silo, data: payload,
    source: EventSource.Models, time: now.toISOString(), principal };
  const parsed = parseEventByType(record);
  if (!parsed.success)
    throw new Error('Invalid model event');
  return parsed.event;
}
