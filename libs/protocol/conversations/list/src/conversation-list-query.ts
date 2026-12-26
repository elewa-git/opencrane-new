/** @file Check conversation list filters before Server looks up a member's chats. */
import { z } from 'zod';

/** Check the member’s section, search text and page size before reading a list. */
export const conversationListQuery = z.strictObject({
  section: z.enum(['recent', 'archived']).default('recent'),
  q: z.string().max(100).default(''),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  cursor: z.string().max(2000).optional(),
});
