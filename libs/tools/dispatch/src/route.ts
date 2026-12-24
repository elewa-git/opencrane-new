/** @file Check tool destinations before binding them to an approved request. */
import { z } from 'zod';

import { recordIdSchema } from '@opencrane/events/ids';

const identifier = recordIdSchema;

/** Accept a named connection and its optional revision settings. */
export const mcpDispatchRouteSchema = z.strictObject({
  serverId: identifier, connectionId: identifier,
  upstream: z.string().regex(/^[\w.-]+:\d{1,5}$/u),
  generation: identifier.optional(),
  revisionHeader: z.literal('x-opencrane-mcp-revision').optional(),
});
