/** @file Read the saved command fields that a Memory recovery test needs to change. */

import { z } from 'zod';

const numberResult = z.number();
const numberResult2 = z.number();
const intResult = numberResult2.int();
const nonnegativeResult = intResult.nonnegative();
const commandFields = z.object({
  stage: z.string(),
  inputDigest: z.string(),
  appendUntil: numberResult.optional(),
  expectedSequence: nonnegativeResult.optional(),
});

/** Keep the rest of the original record intact when simulating an interrupted append. */
export const journalFields = commandFields.catchall(z.json());
