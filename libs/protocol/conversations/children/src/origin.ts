/** @file Tell a member whether they can follow a side conversation back to its parent message. */
import { z } from 'zod';

import { chatIdSchema } from '@opencrane/events-conversations/ids';

/** Return the original message reference only when the member can open the parent chat. */
export const chatOriginSchema = z.discriminatedUnion('status', [
  z.strictObject({ status: z.literal('linked'), parentConversationId: chatIdSchema,
    parentTitle: z.string(), sourceMessageId: chatIdSchema, sourcePosition: z.int().positive() }),
  z.strictObject({ status: z.literal('restricted') }),
]);
