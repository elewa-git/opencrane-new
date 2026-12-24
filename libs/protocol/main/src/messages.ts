// Share these WebSocket message schemas between the server and browser so their types
// cannot drift. Keep them in this package so the browser does not depend on the server's
// Node-only code.
import { chatSubscribeSchema, chatMessageSchema, privateReplySchema, privateOutputClearedSchema } from './chat.ts';
import { z } from 'zod';
import { messageJsonSchema } from '@opencrane/protocol-json';
import { chatContextSubscribeSchema, chatContextMessageSchema } from './chat-context.ts';
import { subscribeSchema, realtimeMessageSchema } from '@opencrane/protocol-people-updates';

export const helloMessageSchema = z
  .object({
    type: z.literal('hello'),
    text: z.string().min(1),
  })
  .strict();

export type HelloMessage = z.infer<typeof helloMessageSchema>;

export const helloEchoSchema = z
  .object({
    type: z.literal('hello'),
    text: z.string().min(1),
    echoedAt: z.iso.datetime({ offset: true }),
  })
  .strict();

export type HelloEcho = z.infer<typeof helloEchoSchema>;

export const errorMessageSchema = z
  .object({
    type: z.literal('error'),
    message: z.string().min(1),
  })
  .strict();

export type ErrorMessage = z.infer<typeof errorMessageSchema>;

// The socket checks JSON here. The registry selects the validator for the saved event type.
export const validateEventMessageSchema = z
  .object({
    type: z.literal('validateEvent'),
    event: messageJsonSchema,
  })
  .strict();

export type ValidateEventMessage = z.infer<typeof validateEventMessageSchema>;

export const eventValidationResultSchema = z
  .object({
    type: z.literal('eventValidationResult'),
    valid: z.boolean(),
    reason: z.string().optional(),
  })
  .strict();

export type EventValidationResult = z.infer<typeof eventValidationResultSchema>;

// Every message the server can send down the socket.
export const serverMessageSchema = z.union([
  helloEchoSchema, errorMessageSchema, eventValidationResultSchema,
  realtimeMessageSchema, chatMessageSchema, privateReplySchema,
  privateOutputClearedSchema, chatContextMessageSchema,
]);

export type ServerMessage = z.infer<typeof serverMessageSchema>;

// Every message the browser can send up the socket.
export const clientMessageSchema = z.union([
  helloMessageSchema, validateEventMessageSchema, subscribeSchema,
  chatSubscribeSchema, chatContextSubscribeSchema,
]);

export type ClientMessage = z.infer<typeof clientMessageSchema>;
