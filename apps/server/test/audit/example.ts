/** @file Build the saved example used to exercise the Server audit reads. */
import { z } from 'zod';
import type { EventPayload } from '@opencrane/events-definitions/types';
import { getEventDefinition } from '@opencrane/events/event-lookup';
import { envelope } from '@opencrane/event-store';

/** Apply the fixture fields to a registered example before validating the complete event. */
export function event(type: string, subject: string, data: EventPayload) {
  const definition = getEventDefinition(type)!;
  const dataSchema = z.record(z.string(), z.unknown());
  const example = dataSchema.parse(definition.example);
  const payload = { ...example, ...data };
  return envelope('test', subject, type, payload);
}
