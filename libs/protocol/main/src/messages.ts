// Share these WebSocket message schemas between the server and browser so their types
// cannot drift. Keep them in this package so the browser does not depend on the server's
// Node-only code.
import { chatSubscribeSchema, chatMessageSchema, privateReplySchema, privateOutputClearedSchema } from './chat.ts';
import { z } from 'zod';
import {
  helloMessageSchema,
  helloEchoSchema,
  errorMessageSchema,
  validateEventMessageSchema,
  eventValidationResultSchema,
} from '@opencrane/protocol-connection-checks';
import { chatContextSubscribeSchema, chatContextMessageSchema } from './chat-context.ts';
import { subscribeSchema, realtimeMessageSchema } from '@opencrane/protocol-people-updates';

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
