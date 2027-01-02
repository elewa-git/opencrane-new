/** @file Tell a member whether they can follow a side conversation back to its parent message. */
import { z } from 'zod';

import { chatIdSchema } from '@opencrane/events-conversations/ids';

const position = z.int();
const linked = 'linked';
const restricted = 'restricted';

const visibleOrigin = z.strictObject({
  status: z.literal(linked),
  parentConversationId: chatIdSchema,
  parentTitle: z.string(),
  sourceMessageId: chatIdSchema,
  sourcePosition: position.positive(),
});
const hiddenOrigin = z.strictObject({ status: z.literal(restricted) });

/** Return the original message reference only when the member can open the parent chat. */
export const chatOriginSchema = z.discriminatedUnion('status', [visibleOrigin, hiddenOrigin]);
