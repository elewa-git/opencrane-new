/** @file Read the command data that the desktop uses from each native update. */

import { z } from 'zod';
import { messageJsonSchema } from '@opencrane/protocol-json';

// Native callbacks may omit the final output or explicitly pass it as undefined.
const field = z.optional(messageJsonSchema);

/** Keep command details that affect the displayed label, output and exit result. */
export const commandFields = z.object({
  type: field,
  id: field,
  command: field,
  exitCode: field,
  durationMs: field,
  aggregatedOutput: field,
});

/** Keep streamed text and executor snapshots distinct from command completion. */
export const outputFields = z.object({
  itemId: field,
  output: field,
  complete: field,
  delta: field,
  item: z.nullish(commandFields),
});

/** Read an update even when Codex omits parameters for an unrelated method. */
export const terminalUpdate = z.object({
  method: field,
  params: z.nullish(outputFields),
});
