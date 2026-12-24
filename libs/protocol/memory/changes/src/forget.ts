/** @file Check the command that asks Memory to forget a particular revision. */

import { recordIdSchema as identifier } from '@opencrane/events-fields/ids';
import { z } from 'zod';

/** Reject extra fields and require the revision the member last saw. */
const forgetInput = z.strictObject({ commandId: identifier, expectedRevision: z.int().positive() });

export { forgetInput };
