/** @file Describe the shared metadata and the checked payload supplied by a catalogue entry. */
import type { z } from 'zod';

import type { correlationIdsSchema, eventEnvelopeSchema, principalSchema } from './envelope.ts';

/** Link events for one conversation, turn, permit, reservation or approval. */
export type CorrelationIds = z.infer<typeof correlationIdsSchema>;

/** Describe the cause of a saved change without implying permission to make another. */
export type Principal = z.infer<typeof principalSchema>;

/** Use the event definition’s schema to recover the type of a checked payload. */
export type EventEnvelope<DataSchema extends z.ZodType = z.ZodUnknown> = z.infer<
  ReturnType<typeof eventEnvelopeSchema<DataSchema>>
>;
