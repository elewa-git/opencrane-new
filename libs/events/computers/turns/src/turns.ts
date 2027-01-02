/** @file Check Computer turn records against their task, provider choice and outcome. */
import { z } from 'zod';
import { digestSchema, id } from '@opencrane/events-fields';
import {
  nativeTurnCompleted,
  turnExecutionModeSchema,
  turnSharingClassSchema,
  TurnStatus,
} from '@opencrane/events-conversations-turns/fields';
import { chatTask, optionalProviderTurnBindingSchema }
  from '@opencrane/events-models-providers/turn-binding';
import {
  delegationOutcomeSchema,
  hasDistinctDelegationChild,
  nativeDelegationBindingSchema,
  nativeDelegationTaskSchema,
  repeatedDelegationChild,
} from '@opencrane/events-computers/delegation';

// Server starts and closes the turns that affect Computer suspension.
const incompleteChoice = 'Provider turns require a model';
const computerTurnStartedFieldsSchema = optionalProviderTurnBindingSchema.safeExtend({
  assistantId: id, computerId: id, conversationId: id, turnId: id, threadId: id,
  messageId: id.optional(), rootId: id.optional(),
  requesterId: id, task: z.literal(chatTask), payingGroupId: id.optional(),
  chatGptPlanRef: digestSchema.optional(),
  executionMode: turnExecutionModeSchema.optional(),
  sharingClass: turnSharingClassSchema.optional(),
  model: id.optional(),
});
const chatTurnStarted = computerTurnStartedFieldsSchema
  .refine(hasProviderTurnModel, incompleteChoice);
const nativeTurnFields = optionalProviderTurnBindingSchema.safeExtend({
  ...nativeDelegationBindingSchema.shape, task: nativeDelegationTaskSchema,
  executionMode: turnExecutionModeSchema.optional(), model: id.optional(),
});
const boundNativeTurn = nativeTurnFields.refine(hasProviderTurnModel, incompleteChoice);
const nativeTurnStarted = boundNativeTurn.refine(hasDistinctDelegationChild, repeatedDelegationChild);
/** Check the initial task and provider binding for either kind of Computer turn. */
export const computerTurnStartedDataSchema = z.union([chatTurnStarted, nativeTurnStarted]);

type TurnModel = { providerId?: string | undefined; model?: string | undefined };

/** Reject a partially recorded provider and model pair. */
function hasProviderTurnModel(data: TurnModel)
{
  return (data.providerId === undefined) === (data.model === undefined);
}

const completedNativeTurn = z.literal(nativeTurnCompleted);
const computerTurnClosedFieldsSchema = optionalProviderTurnBindingSchema.safeExtend({
  ...computerTurnStartedFieldsSchema.shape,
  threadId: id.optional(), status: z.enum([TurnStatus.Completed, TurnStatus.Failed]),
  budgetStopId: id.optional(),
  nativeTermination: completedNativeTurn.optional(),
});
const chatTurnClosed = computerTurnClosedFieldsSchema
  .refine(hasProviderTurnModel, incompleteChoice);
const nativeTurnClosed = nativeTurnStarted.safeExtend({
  status: delegationOutcomeSchema,
});
/** Check the final status against the task that ran on the Computer. */
export const computerTurnClosedDataSchema = z.union([chatTurnClosed, nativeTurnClosed]);
