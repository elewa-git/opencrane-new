/** @file Check the parts of each Memory reply used to trigger a race or verify its result. */

import { z } from 'zod';

/** Intercept the selected change without decoding other events on the same stream. */
export const eventTypeSchema = z.object({ type: z.string() });

/** Check the issue and expiry times before moving the gateway clock. */
export const tokenTimeSchema = z.int();

/** Read the actual command outcome even if a saved reply was lost. */
export const changeReplySchema = z.object({
  result: z.object({ structuredContent: z.object({ outcome: z.string() }) }),
});

/** Confirm which scoped fact reached the caller without relying on the rest of the response. */
export const scopedReplySchema = z.object({
  result: z.object({
    structuredContent: z.object({
      returnedCount: z.number(),
      facts: z.array(z.object({ memoryId: z.string(), text: z.string() })),
    }),
  }),
});

/** Link the reviewed tool result to the signed request which made it. */
export const requestIdSchema = z.uuid();
