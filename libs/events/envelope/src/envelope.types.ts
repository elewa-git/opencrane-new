/** @file Describe the shared metadata and the checked payload supplied by a catalogue entry. */
import type { z } from 'zod';

import type { EventPayload } from '@opencrane/events-definitions/types';

import type { correlationIdsSchema, eventEnvelopeSchema, principalSchema } from './envelope.ts';

/** Link events for one conversation, turn, permit, reservation or approval. */
export type CorrelationIds = z.infer<typeof correlationIdsSchema>;

/** Describe the cause of a saved change without implying permission to make another. */
export type Principal = z.infer<typeof principalSchema>;

/** Use the event definition’s schema to recover the type of a checked payload. */
export type EventEnvelope<DataSchema extends z.ZodType = z.ZodType<EventPayload>> = z.infer<
  ReturnType<typeof eventEnvelopeSchema<DataSchema>>
>;

/** Require the saved metadata while a reader checks the supplied data with its own schema. */
export type EventInput<Payload> = Omit<EventEnvelope, 'data'> & {
  /** Preserve even malformed input so that the reader can report the validation failure. */
  readonly data: Payload;
};

/** Include only keys a shallow copy can retain. Non-enumerable fields can be absent. */
export type EventFields<Payload> = Payload extends object
  ? { -readonly [Key in keyof Payload as Key extends symbol ? never : Key]?: Payload[Key] }
  : never;
