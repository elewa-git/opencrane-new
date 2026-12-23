import { z } from 'zod';

/** Confirm that a command was recorded and can be checked at a positive stream position. */
export const appendReceiptSchema = z.object({
  status: z.literal('appended'),
  sequence: z.int().positive(),
});
