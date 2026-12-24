/** @file Check reports about the start, progress and outcome of an assistant turn. */
import { z } from 'zod';
import { id, reasonCodeSchema } from '@opencrane/events-fields';

/** Record which assistant started work and any limits on this turn. */
export const agentTurnStartedDataSchema = z
  .object({ conversationId: id, turnId: id, assistantId: id, threadId: id.optional(),
    executionMode: z.enum(['restricted', 'memory_free']).optional(),
    sharingClass: z.literal('shared_only').optional() })
  .strict();

/** Mark a gap in the reply so a reader knows why text is missing. */
export const agentOutputLostDataSchema = z.object({ conversationId: id, turnId: id }).strict();

/** Confirm that the private process for this turn has stopped. */
export const agentPrivateExitedDataSchema = z.object({ conversationId: id, turnId: id }).strict();

/** Identify the turn that finished successfully. */
export const agentTurnCompletedDataSchema = z.object({ conversationId: id, turnId: id }).strict();

/** Record the reason for failure without storing the private output. */
export const agentTurnFailedDataSchema = z
  .object({ conversationId: id, turnId: id, reason: reasonCodeSchema,
    nativeTermination: z.literal('turn_completed').optional() })
  .strict();
