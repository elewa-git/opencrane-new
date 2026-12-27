/** @file Check messages in both directions on the shared browser WebSocket. */
import { chatSubscribeSchema, chatMessageSchema, privateReplySchema, privateOutputClearedSchema } from '@opencrane/protocol/chat';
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

/** Validate a reply before giving it to the Web store for its topic. */
export const serverMessageSchema = z.union([
  helloEchoSchema, errorMessageSchema, eventValidationResultSchema,
  realtimeMessageSchema, chatMessageSchema, privateReplySchema,
  privateOutputClearedSchema, chatContextMessageSchema,
]);

/** Let Web stores distinguish updates by the topic and type sent by Server. */
export type ServerMessage = z.infer<typeof serverMessageSchema>;

/** Allow browser requests for a connection check or subscription. */
export const clientMessageSchema = z.union([
  helloMessageSchema, validateEventMessageSchema, subscribeSchema,
  chatSubscribeSchema, chatContextSubscribeSchema,
]);

/** Describe the requests that a browser may send over its connection. */
export type ClientMessage = z.infer<typeof clientMessageSchema>;
