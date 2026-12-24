/** @file Supply the writer and any missing metadata for a command that Server has authorised. */
import { randomUUID } from 'node:crypto';

import { EventSource } from '@opencrane/events-envelope';
import type { EventEnvelope } from '@opencrane/events-envelope/types';

/** Let a caller preserve command identity and tracing fields across repeated attempts. */
export type ServerEventFields = Pick<EventEnvelope, 'silo' | 'subject' | 'type' | 'data'> &
  Partial<Pick<EventEnvelope, 'principal' | 'commandId' | 'correlation' | 'id' | 'time'>>;

/** Mark this as a Server record. The event store checks the payload before appending it. */
export function serverEvent(fields: ServerEventFields): EventEnvelope
{
  return {
    ...fields,
    id: fields.id ?? randomUUID(),
    source: EventSource.Server,
    time: fields.time ?? new Date().toISOString(),
    correlation: fields.correlation ?? {},
  };
}
