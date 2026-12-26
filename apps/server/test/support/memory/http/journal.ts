/** @file Read the saved command fields that a Memory recovery test needs to change. */

import { z } from 'zod';

const commandFields = z.object({
  stage: z.string(),
  inputDigest: z.string(),
  appendUntil: z.number().optional(),
  expectedSequence: z.number().int().nonnegative().optional(),
});

/** Keep the rest of the original record intact when simulating an interrupted append. */
export const journalFields = commandFields.catchall(z.json());
