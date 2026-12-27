/** @file Check messages in both directions on the shared browser WebSocket. */
import { z } from 'zod';
import {
  chatSubscribeSchema,
  chatMessageSchema,
  privateReplySchema,
  privateOutputClearedSchema,
} from '@opencrane/protocol-chat-feed';
import {
  helloMessageSchema,
  helloEchoSchema,
  errorMessageSchema,
  validateEventMessageSchema,
  eventValidationResultSchema,
} from '@opencrane/protocol-connection-checks';
import { subscribeSchema, realtimeMessageSchema } from '@opencrane/protocol-people-updates';
import { chatContextSubscribeSchema, chatContextMessageSchema } from './chat-context.ts';

/** Validate a reply before giving it to the Web store for its topic. */
export const serverMessageSchema = z.union([
  helloEchoSchema, errorMessageSchema, eventValidationResultSchema,
  realtimeMessageSchema, chatMessageSchema, privateReplySchema,
  privateOutputClearedSchema, chatContextMessageSchema,
]);

/** Allow browser requests for a connection check or subscription. */
export const clientMessageSchema = z.union([
  helloMessageSchema, validateEventMessageSchema, subscribeSchema,
  chatSubscribeSchema, chatContextSubscribeSchema,
]);
