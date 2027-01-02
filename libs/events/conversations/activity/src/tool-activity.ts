/** @file Check tool progress and refused native consent in a Computer report. */
import { z } from 'zod';

import { BridgeFailure } from '@opencrane/events-conversations-reports/failure-reasons';
import { TurnStatus } from '@opencrane/events-conversations-turns/fields';
import { toolCallFields } from '@opencrane/events-tools-calls/dispatch';
import { agentNativeRequestRefusedDataSchema } from './native-request.ts';

const nativeFields = agentNativeRequestRefusedDataSchema.shape;
const integer = z.int();
const elapsedMilliseconds = integer.nonnegative();

/** Identify an unsupported consent request without saving its contents. */
export const agentNativeConsentRefusedDataSchema = z.strictObject({
  conversationId: toolCallFields.conversationId,
  turnId: toolCallFields.turnId,
  nativeRequestId: nativeFields.nativeRequestId,
  serverName: toolCallFields.toolName,
  serverId: toolCallFields.serverId.optional(),
  reason: z.literal(BridgeFailure.Consent),
});

/** Record the call and tool identifiers without the arguments. */
export const agentToolCallStartedDataSchema = z.strictObject(toolCallFields);

/** Record how the call ended and omit any response or error text. */
export const agentToolCallFinishedDataSchema = z.strictObject({
  ...toolCallFields,
  status: z.enum([TurnStatus.Completed, TurnStatus.Failed]),
  durationMs: elapsedMilliseconds.optional(),
});
