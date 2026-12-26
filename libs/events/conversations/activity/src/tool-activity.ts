/** @file Check tool progress and refused native consent in a Computer report. */
import { z } from 'zod';

import { isToolCallText } from '@opencrane/events-tools-calls/text';
import { toolCallFields } from '@opencrane/events-tools-calls/dispatch';

/** Identify an unsupported consent request without saving its contents. */
export const agentNativeConsentRefusedDataSchema = z.object({
  conversationId: toolCallFields.conversationId, turnId: toolCallFields.turnId,
  nativeRequestId: z.string().refine(isToolCallText),
  serverName: z.string().refine(isToolCallText), serverId: toolCallFields.serverId.optional(),
  reason: z.literal('unsupported_native_consent'),
}).strict();

/** Record the call and tool identifiers without the arguments. */
export const agentToolCallStartedDataSchema = z.object(toolCallFields).strict();

/** Record how the call ended and omit any response or error text. */
export const agentToolCallFinishedDataSchema = z.object({
  ...toolCallFields,
  status: z.enum(['completed', 'failed']),
  durationMs: z.int().nonnegative().optional(),
}).strict();
