/** @file Tie archive and read positions to a particular membership of a conversation. */
import { z } from 'zod';

import { chatIdSchema, conversationId } from './ids.ts';

const preferenceFields = { conversationId, memberId: chatIdSchema,
  joinEventId: z.string().min(1) };
/** Record whether the member has archived this conversation. */
export const conversationArchiveSetDataSchema = z.strictObject({
  ...preferenceFields, archived: z.boolean(),
});
/** Identify the last event the member has read and its position. */
export const conversationReadAdvancedDataSchema = z.strictObject({
  ...preferenceFields, throughPosition: z.int().positive(), throughEventId: z.string().min(1),
});
