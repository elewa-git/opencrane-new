import { z } from 'zod';
import { recordIdSchema } from '@opencrane/events-fields/ids';

export const assistantGrantSchema = z.discriminatedUnion('resourceType', [
  z.object({ resourceType: z.literal('model'),
    resourceId: z.string().regex(/^[\w.-]{1,200}$/u) }).strict(),
  z.object({ resourceType: z.literal('mcp_server'),
    resourceId: recordIdSchema }).strict(),
]);
