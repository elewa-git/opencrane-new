/** @file Check reports about the start, progress and outcome of an assistant turn. */
import { z } from 'zod';
import { id, reasonCodeSchema } from '@opencrane/events-fields';
import { turnExecutionModeSchema, turnIdentityFields, turnSharingClassSchema } from './fields.ts';

/** Record which assistant started work and any limits on this turn. */
export const agentTurnStartedDataSchema = z.strictObject({
  ...turnIdentityFields,
  assistantId: id,
  threadId: id.optional(),
  executionMode: turnExecutionModeSchema.optional(),
  sharingClass: turnSharingClassSchema.optional(),
});

/** Mark a gap in the reply so a reader knows why text is missing. */
export const agentOutputLostDataSchema = z.strictObject(turnIdentityFields);

/** Confirm that the private process for this turn has stopped. */
export const agentPrivateExitedDataSchema = z.strictObject(turnIdentityFields);

/** Identify the turn that finished successfully. */
export const agentTurnCompletedDataSchema = z.strictObject(turnIdentityFields);

const nativeTurnCompleted = 'turn_completed';
const nativeTerminationSchema = z.literal(nativeTurnCompleted);

/** Record the reason for failure without storing the private output. */
export const agentTurnFailedDataSchema = z.strictObject({
  ...turnIdentityFields,
  reason: reasonCodeSchema,
  nativeTermination: nativeTerminationSchema.optional(),
});
