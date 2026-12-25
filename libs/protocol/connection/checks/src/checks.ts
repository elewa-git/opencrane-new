/** @file Check a socket without sending a chat message or saving an event. */

import { z } from 'zod';
import { messageJsonSchema } from '@opencrane/protocol-json';

/** Identify connection checks separately from subscriptions and live updates. */
export const SocketCheckType = {
  /** Check the connection in both directions with the same greeting. */
  Greeting: 'hello',
  /** Tell the client why a request could not be read. */
  Error: 'error',
  /** Ask the event catalogue to check a proposed event without saving it. */
  ValidateEvent: 'validateEvent',
  /** Report whether the event matched its definition. */
  ValidationResult: 'eventValidationResult',
} as const;

const text = z.string();
const requiredText = text.min(1);

/** Require a greeting with text before replying on the same connection. */
export const helloMessageSchema = z.strictObject({
  type: z.literal(SocketCheckType.Greeting),
  text: requiredText,
});

/** Return the greeting and the time Server received it. */
export const helloEchoSchema = helloMessageSchema.extend({
  echoedAt: z.iso.datetime({ offset: true }),
});

/** Require a message the client can show when a request is unreadable. */
export const errorMessageSchema = z.strictObject({
  type: z.literal(SocketCheckType.Error),
  message: requiredText,
});

/** Keep every JSON field for the event registry to inspect. */
export const validateEventMessageSchema = z.strictObject({
  type: z.literal(SocketCheckType.ValidateEvent),
  event: messageJsonSchema,
});

/** Return the catalogue check result and an optional refusal reason. */
export const eventValidationResultSchema = z.strictObject({
  type: z.literal(SocketCheckType.ValidationResult),
  valid: z.boolean(),
  reason: text.optional(),
});
