/** @file Check the command sent after an administrator reviews a member's departure. */

import { z } from 'zod';

import { recordIdSchema } from '@opencrane/events-fields/ids';

const membershipPosition = z.int();
const nonNegativePosition = membershipPosition.nonnegative();
const revisionText = z.string();
const revisionPattern = /^[a-f0-9]{64}$/u;

const removalBody = z.object({
  commandId: recordIdSchema,
  expectedSequence: nonNegativePosition.safe(),
  reviewRevision: revisionText.regex(revisionPattern),
});

/** Accept only the command, membership position and revision from the reviewed departure. */
export const memberRemovalCommandSchema = removalBody.strict();
