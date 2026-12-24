import { chatIdSchema } from '@opencrane/events-conversations/ids';
import { z } from 'zod';

/** Keep a reviewed answer short enough for the parent conversation. */
const answerLength = 32_000;
/** Bound the signed review before attempting to read its contents. */
const receiptLength = 8_000;
const textSchema = z.string().trim().min(1).max(answerLength);
const reviewShape = z.strictObject({
  publicationKind: z.enum(['final', 'interim']),
  resultEventId: chatIdSchema.optional(),
  text: textSchema,
  fileIds: z.array(chatIdSchema).optional(),
});

/** A final answer must name the completed assistant message it came from. */
function hasRequiredResult(value: z.output<typeof reviewShape>)
{
  return value.publicationKind === 'interim' || value.resultEventId !== undefined;
}

export const reviewInput = reviewShape.refine(hasRequiredResult);
export const publishInput = z.strictObject({
  id: chatIdSchema,
  review: z.string().max(receiptLength),
  text: textSchema,
});

const bindingShape = reviewShape.omit({ text: true, fileIds: true }).extend({
  silo: chatIdSchema,
  publishedBy: chatIdSchema,
  parentConversationId: chatIdSchema,
  childConversationId: chatIdSchema,
  resultPosition: z.int().positive().optional(),
  turnId: chatIdSchema.optional(),
  textDigest: z.string(),
  accessPosition: z.int().nonnegative(),
  expiresAt: z.int().positive(),
});

/** Keep the turn, message and sequence together when the review names a source. */
function hasCompleteSource(value: z.output<typeof bindingShape>)
{
  if (value.resultEventId === undefined)
  {
    return value.publicationKind === 'interim' && value.resultPosition === undefined &&
      value.turnId === undefined;
  }
  return value.resultPosition !== undefined && value.turnId !== undefined;
}

export const bindingSchema = bindingShape.refine(hasCompleteSource);
export const messageTurn = z.object({ turnId: chatIdSchema });
export const sharedStart = z.object({
  sharingClass: z.literal('shared_only'),
  executionMode: z.literal('restricted'),
});
