/** @file Share the checked history reply between Direct chat and assistant conversations. */

import type { chatFeedSchema } from '@opencrane/protocol-chat-feed';
import type { z } from 'zod';

/** Use the same visible row sequence that the server returns. */
export type HistoryPage = z.infer<typeof chatFeedSchema>;
