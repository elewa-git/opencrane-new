/** @file Check the command sent after an administrator reviews a member's departure. */

import { z } from 'zod';

import { recordIdSchema } from '@opencrane/events-fields/ids';

/** Accept only the command, membership position and revision from the reviewed departure. */
const removalBody = z.object({
  commandId: recordIdSchema,
  expectedSequence: z.int().nonnegative().safe(),
  reviewRevision: z.string().regex(/^[a-f0-9]{64}$/u),
}).strict();
export { removalBody as memberRemovalCommandSchema };
