/** @file Describe the destination and approved fields the local MCP receiver needs. */
import type { z } from 'zod';

import type { mcpDispatchAdmittedDataSchema } from '@opencrane/events-tools-calls/dispatch';
import type { mcpDispatchRouteSchema } from '@opencrane/tools-dispatch/route';

/** Supply the installed destination and revision contract to the local HTTP adapter. */
export type LocalRoute = z.infer<typeof mcpDispatchRouteSchema>;

/** Supply only the approved identifiers and optional Memory method to local delivery. */
export type LocalPermit = Pick<z.infer<typeof mcpDispatchAdmittedDataSchema>,
  'requestId' | 'schemaDigest' | 'toolName'> & {
  /** Use this method when forwarding a signed Memory request. */
  readonly memory?: {
    /** Forward the approved method, including operations without a tool name. */
    readonly method: string;
  };
};
