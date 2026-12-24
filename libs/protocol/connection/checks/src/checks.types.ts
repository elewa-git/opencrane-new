/** @file Derive the request and reply types from the socket checks. */

import type { z } from 'zod';
import type {
  helloMessageSchema,
  helloEchoSchema,
  errorMessageSchema,
  validateEventMessageSchema,
  eventValidationResultSchema,
} from './checks.ts';

/** A greeting from a client checking the socket. */
export type HelloMessage = z.infer<typeof helloMessageSchema>;

/** The greeting and timestamp returned by Server. */
export type HelloEcho = z.infer<typeof helloEchoSchema>;

/** A readable reason that the socket could not process a request. */
export type ErrorMessage = z.infer<typeof errorMessageSchema>;

/** A request to check one event without saving it. */
export type ValidateEventMessage = z.infer<typeof validateEventMessageSchema>;

/** The outcome of matching the event against the catalogue. */
export type EventValidationResult = z.infer<typeof eventValidationResultSchema>;
