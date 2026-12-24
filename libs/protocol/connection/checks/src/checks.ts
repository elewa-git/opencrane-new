/** @file Check a socket without sending a chat message or saving an event. */

import { z } from 'zod';
import { messageJsonSchema } from '@opencrane/protocol-json';

/** Require a greeting with text before replying on the same connection. */
export const helloMessageSchema = z
  .object({
    type: z.literal('hello'),
    text: z.string().min(1),
  })
  .strict();

/** Return the greeting and the time Server received it. */
export const helloEchoSchema = z
  .object({
    type: z.literal('hello'),
    text: z.string().min(1),
    echoedAt: z.iso.datetime({ offset: true }),
  })
  .strict();

/** Require a message the client can show when a request is unreadable. */
export const errorMessageSchema = z
  .object({
    type: z.literal('error'),
    message: z.string().min(1),
  })
  .strict();

/** Keep every JSON field for the event registry to inspect. */
export const validateEventMessageSchema = z
  .object({
    type: z.literal('validateEvent'),
    event: messageJsonSchema,
  })
  .strict();

/** Return the catalogue check result and an optional refusal reason. */
export const eventValidationResultSchema = z
  .object({
    type: z.literal('eventValidationResult'),
    valid: z.boolean(),
    reason: z.string().optional(),
  })
  .strict();
