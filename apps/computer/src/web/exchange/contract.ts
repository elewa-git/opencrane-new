/** @file Check the request a Computer shell can send to the bridge for a Web fetch. */
import { z } from 'zod';

import { recordIdSchema } from '@opencrane/events-fields/ids';

/** Accept only a conversation identifier and a bounded address from the shell. */
export const inputSchema = z.strictObject({
  conversation: recordIdSchema, url: z.string().max(4096),
});
