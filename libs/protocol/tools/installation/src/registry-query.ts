/** @file Restrict registry searches to one name before Server sends it to a public registry. */
import { z } from 'zod';

/** Reject duplicate terms, extra parameters and hidden control characters. */
export const query = z.strictObject({
  search: z.string().regex(/^[^\p{Cc}\p{Cf}]+$/u).trim().min(2).max(80),
});
