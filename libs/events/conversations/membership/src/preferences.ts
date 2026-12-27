/** @file Tie archive and read positions to a particular membership of a conversation. */
import { z } from 'zod';

import { chatIdSchema, conversationId } from '@opencrane/events-conversations/ids';

const text = z.string();
const eventId = text.min(1);
const integer = z.int();
const preferenceFields = {
  conversationId,
  memberId: chatIdSchema,
  joinEventId: eventId,
};

/** Record whether the member has archived this conversation. */
export const conversationArchiveSetDataSchema = z.strictObject({
  ...preferenceFields,
  archived: z.boolean(),
});

/** Identify the last event the member has read and its position. */
export const conversationReadAdvancedDataSchema = z.strictObject({
  ...preferenceFields,
  throughPosition: integer.positive(),
  throughEventId: eventId,
});
