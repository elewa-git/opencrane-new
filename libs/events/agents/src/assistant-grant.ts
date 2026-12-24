/** @file Check each model or tool server named in the initial grants for a shared assistant. */

import { z } from 'zod';
import { recordIdSchema } from '@opencrane/events-fields/ids';

/** Accept model names with dots and keep the stricter record ID rule for tool servers. */
export const assistantGrantSchema = z.discriminatedUnion('resourceType', [
  z.object({ resourceType: z.literal('model'),
    resourceId: z.string().regex(/^[\w.-]{1,200}$/u) }).strict(),
  z.object({ resourceType: z.literal('mcp_server'),
    resourceId: recordIdSchema }).strict(),
]);
