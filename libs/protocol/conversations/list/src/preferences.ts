/** @file Check archive choices and read positions for one period of conversation membership. */
import { z } from 'zod';

import { chatIdSchema } from '@opencrane/events-conversations/ids';

/** Tell Server which part of a member's conversation list to update. */
export const DirectAction = {
  /** Change visibility only for the member who issued this command. */
  Archive: 'archive',
  /** Advance the last read position for the selected membership. */
  Read: 'read',
} as const;

/** Check the submitted command shape before comparing it with the current join and history. */
export const chatStateCommandSchema = z.discriminatedUnion('action', [
  z.strictObject({ id: chatIdSchema, action: z.literal('archive'),
    joinEventId: chatIdSchema, archived: z.boolean(), expectedArchivePosition: z.int().nonnegative() }),
  z.strictObject({ id: chatIdSchema, action: z.literal('read'), joinEventId: chatIdSchema,
    throughPosition: z.int().positive(), throughEventId: chatIdSchema }),
]);
