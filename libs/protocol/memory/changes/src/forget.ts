/** @file Check the command that asks Memory to forget a particular revision. */

import { z } from 'zod';
import { memoryRevisionIdentitySchema } from '@opencrane/events-memory-records';
import { recordIdSchema } from '@opencrane/events-fields/ids';

/** Reject extra fields and require the revision the member last saw. */
export const memoryForgetCommandSchema = z.strictObject({
  commandId: recordIdSchema,
  expectedRevision: memoryRevisionIdentitySchema.shape.revision,
});
