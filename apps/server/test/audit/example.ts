/** @file Build the saved example used to exercise the Server audit reads. */
import { z } from 'zod';
import type { EventPayload } from '@opencrane/events-definitions/types';
import { getEventDefinition } from '@opencrane/events/event-lookup';
import { envelope } from '@opencrane/event-store';

/** Read a mutable copy of the saved fields before a test alters a valid event. */
export const auditFields = z.record(z.string(), z.json());

/** Apply the fixture fields to a registered example before validating the complete event. */
export function event(type: string, subject: string, data: EventPayload)
{
  const definition = getEventDefinition(type);
  if (!definition)
    throw new Error('No audit example for ' + type);
  const payload = { ...definition.example, ...data };
  return envelope('test', subject, type, payload);
}
