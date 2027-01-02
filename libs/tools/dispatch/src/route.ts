/** @file Check tool destinations before binding them to an approved request. */
import { z } from 'zod';

import { recordIdSchema } from '@opencrane/events-fields/ids';

/** Carry one permission from the approval response to the private Gateway receiver. */
export const toolPermitHeader = 'x-opencrane-mcp-permit';

/** Tell the receiver which reviewed tool definition must still be installed. */
export const toolRevisionHeader = 'x-opencrane-mcp-revision';

/** Prevent a replacement instance from accepting a call intended for the previous one. */
export const toolGenerationHeader = 'x-opencrane-mcp-generation';

const address = z.string();
const revision = z.literal(toolRevisionHeader);

/** Accept a named connection and its optional revision settings. */
export const mcpDispatchRouteSchema = z.strictObject({
  serverId: recordIdSchema,
  connectionId: recordIdSchema,
  upstream: address.regex(/^[\w.-]+:\d{1,5}$/u),
  generation: recordIdSchema.optional(),
  revisionHeader: revision.optional(),
});
