/** @file Check the fields that identify a request for control and the person behind it. */
import { z } from 'zod';

import { recordIdSchema } from '@opencrane/events-fields/ids';

/** Accept only record IDs in each identifying field. */
const id = recordIdSchema;

/** Refuse a fractional generation before it is compared with the saved one. */
const generation = z.int();

/** Generations count from one, so zero never names a real computer. */
const computerGeneration = generation.positive();

/** Name the message, conversation and computer generation a request applies to. */
const requestFields = z.object({
  commandId: id, conversationId: id, requesterEventId: id, generation: computerGeneration,
});

/** Refuse a request for control with a missing, invalid or unexpected field. */
export const requestSchema = requestFields.strict();

/** Require the exact requester, computer and Pod before desktop input is allowed. */
export const writerIdentitySchema = z.object({ requesterId: id, conversationId: id,
  requesterEventId: id, generation: computerGeneration, assistantId: id,
  computerId: id, podUid: id });

/** Describe one request for control after its fields have been checked. */
export type ControlRequest = z.infer<typeof requestSchema>;

/** Read whose work an open turn is doing and in which conversation. */
export const turnOwnerSchema = z.object({ conversationId: id, requesterId: id });
